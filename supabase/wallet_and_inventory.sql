-- KARDMARKET wallet, crypto top-ups, gift-card inventory and instant delivery.
-- Run after schema.sql, retire_wallet_features.sql, and product_inquiries.sql.
-- Provider secrets and gift-card encryption keys belong in Supabase Edge Function secrets.
begin;

create table if not exists public.wallet_topups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  amount_cents bigint not null check (amount_cents between 1000 and 100000),
  pay_currency text not null check (pay_currency in ('btc', 'ltc', 'xmr')),
  status text not null default 'creating'
    check (status in ('creating','waiting','confirming','confirmed','sending','partially_paid','finished','failed','refunded','expired','provider_error')),
  provider_payment_id text unique,
  pay_address text,
  pay_amount numeric(36,18),
  actual_paid_amount numeric(36,18),
  actual_paid_currency text,
  price_currency text not null default 'usd' check (price_currency = 'usd'),
  expiration_estimate_date timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists wallet_topups_user_created_idx
  on public.wallet_topups(user_id, created_at desc);

create index if not exists wallet_topups_status_created_idx
  on public.wallet_topups(status, created_at desc);

create table if not exists public.account_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  entry_type text not null check (entry_type in ('topup_credit','purchase_debit','refund_credit','admin_adjustment')),
  amount_cents bigint not null check (amount_cents > 0),
  delta_cents bigint not null check (delta_cents <> 0),
  source_type text not null check (source_type in ('topup','store_order','refund','admin')),
  source_id uuid not null,
  description text not null default '',
  created_at timestamptz not null default now(),
  constraint account_ledger_one_source unique(source_type, source_id)
);

create index if not exists account_ledger_user_created_idx
  on public.account_ledger(user_id, created_at desc);

create table if not exists public.digital_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  product_id uuid references public.products(id) on delete set null,
  product_name text not null,
  quantity integer not null check (quantity between 1 and 10),
  unit_price_cents bigint not null check (unit_price_cents > 0),
  total_cents bigint not null check (total_cents > 0),
  status text not null default 'delivered' check (status in ('delivered','cancelled')),
  request_key uuid not null,
  created_at timestamptz not null default now(),
  constraint digital_orders_user_request_unique unique(user_id, request_key)
);

create index if not exists digital_orders_user_created_idx
  on public.digital_orders(user_id, created_at desc);

create table if not exists public.gift_card_inventory (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete restrict,
  code_ciphertext text not null,
  code_iv text not null,
  code_fingerprint text not null,
  uploaded_by uuid references auth.users(id) on delete restrict,
  status text not null default 'available' check (status in ('available','delivered','void')),
  order_id uuid references public.digital_orders(id) on delete restrict,
  delivered_to uuid references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  delivered_at timestamptz,
  constraint gift_card_inventory_product_fingerprint_unique unique(product_id, code_fingerprint),
  constraint gift_card_inventory_delivery_fields check (
    (status = 'delivered' and order_id is not null and delivered_to is not null and delivered_at is not null)
    or
    (status <> 'delivered' and order_id is null and delivered_to is null and delivered_at is null)
  )
);

alter table public.gift_card_inventory add column if not exists uploaded_by uuid references auth.users(id) on delete restrict;

create index if not exists gift_card_inventory_available_idx
  on public.gift_card_inventory(product_id, created_at, id)
  where status = 'available';

create index if not exists gift_card_inventory_order_idx
  on public.gift_card_inventory(order_id)
  where status = 'delivered';

alter table public.wallet_topups enable row level security;
alter table public.account_ledger enable row level security;
alter table public.digital_orders enable row level security;
alter table public.gift_card_inventory enable row level security;

drop policy if exists wallet_topups_read_own_or_admin on public.wallet_topups;
create policy wallet_topups_read_own_or_admin
  on public.wallet_topups for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists account_ledger_read_own_or_admin on public.account_ledger;
create policy account_ledger_read_own_or_admin
  on public.account_ledger for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists digital_orders_read_own_or_admin on public.digital_orders;
create policy digital_orders_read_own_or_admin
  on public.digital_orders for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- The browser can read customer-safe records only. All balance, payment and
-- inventory writes are performed by database functions or Edge Functions.
revoke all privileges on public.wallet_topups from public, anon, authenticated;
revoke all privileges on public.account_ledger from public, anon, authenticated;
revoke all privileges on public.digital_orders from public, anon, authenticated;
revoke all privileges on public.gift_card_inventory from public, anon, authenticated;
grant select on public.wallet_topups to authenticated;
grant select on public.account_ledger to authenticated;
grant select on public.digital_orders to authenticated;
grant all privileges on public.wallet_topups to service_role;
grant all privileges on public.account_ledger to service_role;
grant all privileges on public.digital_orders to service_role;
grant all privileges on public.gift_card_inventory to service_role;

create or replace function public.reject_account_ledger_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'The account ledger is immutable';
end;
$$;

revoke all on function public.reject_account_ledger_mutation() from public, anon, authenticated;

drop trigger if exists account_ledger_immutable on public.account_ledger;
create trigger account_ledger_immutable
  before update or delete on public.account_ledger
  for each row execute function public.reject_account_ledger_mutation();

create or replace function public.wallet_my_balance_cents()
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(delta_cents), 0)::bigint
  from public.account_ledger
  where user_id = auth.uid();
$$;

revoke all on function public.wallet_my_balance_cents() from public, anon;
grant execute on function public.wallet_my_balance_cents() to authenticated;

create or replace function public.get_public_product_stock_counts(p_product_ids uuid[])
returns table(product_id uuid, available_count bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, count(i.id)::bigint
  from public.products p
  left join public.gift_card_inventory i
    on i.product_id = p.id and i.status = 'available'
  where p.id = any(coalesce(p_product_ids, array[]::uuid[]))
    and p.is_active = true
    and p.stock_status <> 'out'
  group by p.id;
$$;

revoke all on function public.get_public_product_stock_counts(uuid[]) from public, anon;
grant execute on function public.get_public_product_stock_counts(uuid[]) to authenticated;

create or replace function public.create_wallet_topup_intent(
  p_amount_cents bigint,
  p_pay_currency text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_currency text := lower(btrim(coalesce(p_pay_currency, '')));
  v_recent_count integer;
  v_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;
  if p_amount_cents is null or p_amount_cents < 1000 or p_amount_cents > 100000 then
    raise exception 'Top-ups must be between $10.00 and $1,000.00';
  end if;
  if v_currency not in ('btc','ltc','xmr') then
    raise exception 'Choose BTC, LTC or XMR';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user_id::text, 0));

  select count(*)::integer into v_recent_count
  from public.wallet_topups
  where user_id = v_user_id
    and created_at > now() - interval '15 minutes'
    and status in ('creating','waiting','confirming','confirmed','sending','partially_paid');

  if v_recent_count >= 4 then
    raise exception 'You have several recent top-up requests. Please wait before creating another';
  end if;

  insert into public.wallet_topups(user_id, amount_cents, pay_currency)
  values (v_user_id, p_amount_cents, v_currency)
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.create_wallet_topup_intent(bigint, text) from public, anon;
grant execute on function public.create_wallet_topup_intent(bigint, text) to authenticated;

create or replace function public.credit_verified_wallet_topup(
  p_topup_id uuid,
  p_payment_id text,
  p_payment_status text,
  p_price_amount numeric,
  p_price_currency text,
  p_pay_currency text,
  p_outcome_amount numeric,
  p_outcome_currency text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_topup public.wallet_topups%rowtype;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role required';
  end if;

  select * into v_topup
  from public.wallet_topups
  where id = p_topup_id
  for update;

  if not found then
    raise exception 'Top-up not found';
  end if;

  if v_topup.provider_payment_id is null
     or v_topup.provider_payment_id <> p_payment_id then
    raise exception 'Payment ID does not match this top-up';
  end if;

  if lower(coalesce(p_payment_status, '')) <> 'finished' then
    raise exception 'Payment is not finished';
  end if;

  if p_price_amount is null
     or p_price_amount <= 0
     or lower(coalesce(p_price_currency, '')) <> 'usd'
     or pg_catalog.round(p_price_amount * 100)::bigint <> v_topup.amount_cents then
    raise exception 'Verified payment amount does not match the requested amount';
  end if;

  if lower(coalesce(p_pay_currency, '')) <> v_topup.pay_currency then
    raise exception 'Payment currency does not match the requested currency';
  end if;

  if v_topup.status = 'finished' then
    return true;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_topup.user_id::text, 0));

  insert into public.account_ledger(
    user_id, entry_type, amount_cents, delta_cents, source_type, source_id, description
  )
  values (
    v_topup.user_id, 'topup_credit', v_topup.amount_cents, v_topup.amount_cents,
    'topup', v_topup.id, 'Verified cryptocurrency top-up'
  )
  on conflict (source_type, source_id) do nothing;

  update public.wallet_topups
  set status = 'finished',
      actual_paid_amount = p_outcome_amount,
      actual_paid_currency = lower(coalesce(p_outcome_currency, v_topup.pay_currency)),
      updated_at = now()
  where id = v_topup.id;

  return true;
end;
$$;

revoke all on function public.credit_verified_wallet_topup(uuid, text, text, numeric, text, text, numeric, text) from public, anon, authenticated;
grant execute on function public.credit_verified_wallet_topup(uuid, text, text, numeric, text, text, numeric, text) to service_role;

create or replace function public.wallet_purchase_product(
  p_product_id uuid,
  p_quantity integer,
  p_request_key uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_product public.products%rowtype;
  v_quantity integer := coalesce(p_quantity, 0);
  v_price_cents bigint;
  v_total_cents bigint;
  v_balance_cents bigint;
  v_stock_ids uuid[];
  v_order_id uuid;
  v_stock_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;
  if p_request_key is null then
    raise exception 'A purchase request key is required';
  end if;
  if v_quantity < 1 or v_quantity > 10 then
    raise exception 'You can purchase between 1 and 10 units at a time';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user_id::text, 0));

  select id into v_order_id
  from public.digital_orders
  where user_id = v_user_id and request_key = p_request_key;

  if found then
    return v_order_id;
  end if;

  select * into v_product
  from public.products
  where id = p_product_id
    and is_active = true
    and stock_status <> 'out'
  for share;

  if not found then
    raise exception 'This product is not available';
  end if;

  v_price_cents := pg_catalog.round(v_product.price_usd * 100)::bigint;
  if v_price_cents <= 0 then
    raise exception 'This product cannot be purchased at a zero price';
  end if;
  v_total_cents := v_price_cents * v_quantity;

  select coalesce(sum(delta_cents), 0)::bigint into v_balance_cents
  from public.account_ledger
  where user_id = v_user_id;

  if v_balance_cents < v_total_cents then
    raise exception 'Insufficient balance. Add funds to your account before purchasing';
  end if;

  select pg_catalog.array_agg(q.id order by q.created_at, q.id)
  into v_stock_ids
  from (
    select id, created_at
    from public.gift_card_inventory
    where product_id = p_product_id and status = 'available'
    order by created_at, id
    for update skip locked
    limit v_quantity
  ) q;

  if coalesce(pg_catalog.array_length(v_stock_ids, 1), 0) <> v_quantity then
    raise exception 'Not enough gift-card codes are in stock';
  end if;

  insert into public.digital_orders(
    user_id, product_id, product_name, quantity, unit_price_cents, total_cents, request_key
  )
  values (
    v_user_id, v_product.id, v_product.name, v_quantity, v_price_cents, v_total_cents, p_request_key
  )
  returning id into v_order_id;

  insert into public.account_ledger(
    user_id, entry_type, amount_cents, delta_cents, source_type, source_id, description
  )
  values (
    v_user_id, 'purchase_debit', v_total_cents, -v_total_cents,
    'store_order', v_order_id, 'Gift-card purchase: ' || v_product.name
  );

  foreach v_stock_id in array v_stock_ids loop
    update public.gift_card_inventory
    set status = 'delivered',
        order_id = v_order_id,
        delivered_to = v_user_id,
        delivered_at = now()
    where id = v_stock_id and status = 'available';

    if not found then
      raise exception 'Inventory changed while processing this purchase. Please retry';
    end if;
  end loop;

  return v_order_id;
end;
$$;

revoke all on function public.wallet_purchase_product(uuid, integer, uuid) from public, anon;
grant execute on function public.wallet_purchase_product(uuid, integer, uuid) to authenticated;

create or replace function public.admin_gift_card_stock_counts()
returns table(product_id uuid, product_name text, available_count bigint, delivered_count bigint)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role required';
  end if;

  return query
  select p.id, p.name,
    count(i.id) filter (where i.status = 'available')::bigint,
    count(i.id) filter (where i.status = 'delivered')::bigint
  from public.products p
  left join public.gift_card_inventory i on i.product_id = p.id
  group by p.id, p.name
  order by p.name;
end;
$$;

revoke all on function public.admin_gift_card_stock_counts() from public, anon, authenticated;
grant execute on function public.admin_gift_card_stock_counts() to service_role;

create or replace function public.admin_wallet_balances()
returns table(user_id uuid, balance_cents bigint, entry_count bigint, last_activity timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $
begin
  if not public.is_admin() then
    raise exception 'Administrator access required';
  end if;

  return query
  select l.user_id,
    coalesce(sum(l.delta_cents), 0)::bigint,
    count(*)::bigint,
    max(l.created_at)
  from public.account_ledger l
  group by l.user_id
  order by sum(l.delta_cents) desc;
end;
$;

revoke all on function public.admin_wallet_balances() from public, anon;
grant execute on function public.admin_wallet_balances() to authenticated;

commit;