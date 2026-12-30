-- KARDMARKET cart + account-balance checkout
-- Run AFTER supabase/crypto_wallet.sql and supabase/schema.sql.
-- This migration adds server-priced orders and atomic wallet checkout.
-- It does not send gift-card codes or cryptocurrency automatically.

begin;

-- Expand the existing append-only ledger to support explicit purchase refunds.
alter table public.wallet_ledger
  drop constraint if exists wallet_ledger_entry_type_check;
alter table public.wallet_ledger
  drop constraint if exists wallet_ledger_check;
alter table public.wallet_ledger
  drop constraint if exists wallet_ledger_delta_check;

alter table public.wallet_ledger
  add constraint wallet_ledger_entry_type_check
  check (entry_type in (
    'deposit_credit',
    'purchase_debit',
    'purchase_refund',
    'withdrawal_reserve',
    'withdrawal_release',
    'withdrawal_paid'
  ));

alter table public.wallet_ledger
  add constraint wallet_ledger_delta_check
  check (
    (entry_type = 'deposit_credit' and delta_cents = amount_cents) or
    (entry_type = 'purchase_debit' and delta_cents = -amount_cents) or
    (entry_type = 'purchase_refund' and delta_cents = amount_cents) or
    (entry_type = 'withdrawal_reserve' and delta_cents = -amount_cents) or
    (entry_type = 'withdrawal_release' and delta_cents = amount_cents) or
    (entry_type = 'withdrawal_paid' and delta_cents = 0)
  );

create table if not exists public.store_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  status text not null default 'awaiting_fulfillment'
    check (status in ('awaiting_fulfillment', 'processing', 'fulfilled', 'refunded')),
  total_cents bigint not null check (total_cents > 0),
  currency text not null default 'USD' check (currency = 'USD'),
  customer_note text not null default '',
  admin_note text not null default '',
  delivery_message text not null default '',
  checkout_key uuid not null default gen_random_uuid(),
  checkout_fingerprint text not null default '', 
  processed_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  fulfilled_at timestamptz,
  refunded_at timestamptz
);

alter table public.store_orders
  add column if not exists delivery_message text not null default '';
alter table public.store_orders
  add column if not exists checkout_key uuid;
alter table public.store_orders
  add column if not exists checkout_fingerprint text;
update public.store_orders
  set checkout_key = coalesce(checkout_key, gen_random_uuid()),
      checkout_fingerprint = coalesce(nullif(checkout_fingerprint, ''), md5(id::text))
  where checkout_key is null or checkout_fingerprint is null or checkout_fingerprint = '';
alter table public.store_orders alter column checkout_key set default gen_random_uuid();
alter table public.store_orders alter column checkout_key set not null;
alter table public.store_orders alter column checkout_fingerprint set not null;
create unique index if not exists store_orders_user_checkout_key_uq
  on public.store_orders (user_id, checkout_key);

create index if not exists store_orders_user_created_idx
  on public.store_orders (user_id, created_at desc);
create index if not exists store_orders_status_created_idx
  on public.store_orders (status, created_at desc);

create table if not exists public.store_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.store_orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  product_name text not null,
  brand text not null,
  denomination numeric(10,2) not null,
  region text not null,
  quantity integer not null check (quantity between 1 and 10),
  unit_price_cents bigint not null check (unit_price_cents > 0),
  line_total_cents bigint not null check (line_total_cents > 0),
  created_at timestamptz not null default now()
);

create index if not exists store_order_items_order_idx
  on public.store_order_items (order_id);

alter table public.store_orders enable row level security;
alter table public.store_order_items enable row level security;

drop policy if exists store_orders_read_owner_or_admin on public.store_orders;
create policy store_orders_read_owner_or_admin
  on public.store_orders for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists store_order_items_read_owner_or_admin on public.store_order_items;
create policy store_order_items_read_owner_or_admin
  on public.store_order_items for select to authenticated
  using (
    exists (
      select 1
      from public.store_orders o
      where o.id = store_order_items.order_id
        and (o.user_id = auth.uid() or public.is_admin())
    )
  );

revoke all on public.store_orders from public, anon, authenticated;
revoke all on public.store_order_items from public, anon, authenticated;
grant select on public.store_orders to authenticated;
grant select on public.store_order_items to authenticated;

-- Atomic checkout: accepts only product IDs and quantities. Prices are read again
-- from public.products inside the database; browser-supplied prices are ignored.
drop function if exists public.wallet_checkout_cart(jsonb, text);

create or replace function public.wallet_checkout_cart(
  p_items jsonb,
  p_pin text,
  p_checkout_key uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_item jsonb;
  v_product public.products%rowtype;
  v_product_id uuid;
  v_quantity integer;
  v_unit_cents bigint;
  v_line_cents bigint;
  v_total_cents bigint := 0;
  v_balance_cents bigint := 0;
  v_order_id uuid;
  v_existing_fingerprint text;
  v_fingerprint text;
  v_seen_ids uuid[] := array[]::uuid[];
  v_snapshot jsonb := '[]'::jsonb;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;
  if p_checkout_key is null then
    raise exception 'Checkout request key is required';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 15 then
    raise exception 'Cart must contain between 1 and 15 different products';
  end if;

  v_fingerprint := md5(p_items::text);

  -- Serialize this customer's purchases, deposits and withdrawals.
  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text, 0));

  -- A retried browser request with the same key returns the existing order,
  -- preventing an accidental second debit after a network timeout.
  select id, checkout_fingerprint
    into v_order_id, v_existing_fingerprint
  from public.store_orders
  where user_id = v_user_id and checkout_key = p_checkout_key;
  if found then
    if v_existing_fingerprint <> v_fingerprint then
      raise exception 'This checkout request key was already used for a different cart';
    end if;
    return v_order_id;
  end if;

  if not private.verify_wallet_pin(v_user_id, p_pin) then
    raise exception 'Transaction PIN incorrect or temporarily locked';
  end if;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Invalid cart item';
    end if;
    begin
      v_product_id := (v_item ->> 'product_id')::uuid;
      v_quantity := (v_item ->> 'quantity')::integer;
    exception when others then
      raise exception 'Each cart item needs a valid product_id and quantity';
    end;
    if v_quantity < 1 or v_quantity > 10 then
      raise exception 'Each product quantity must be between 1 and 10';
    end if;
    if v_product_id = any(v_seen_ids) then
      raise exception 'Duplicate product IDs are not accepted; combine quantities';
    end if;
    v_seen_ids := array_append(v_seen_ids, v_product_id);

    select * into v_product
    from public.products
    where id = v_product_id
      and is_active = true
      and stock_status in ('available', 'low')
    for update;

    if not found then
      raise exception 'A product in your cart is no longer available';
    end if;

    v_unit_cents := round(v_product.price_usd * 100)::bigint;
    if v_unit_cents <= 0 then
      raise exception 'A product has an invalid checkout price';
    end if;
    v_line_cents := v_unit_cents * v_quantity;
    v_total_cents := v_total_cents + v_line_cents;
    if v_total_cents > 10000000 then
      raise exception 'Cart total exceeds the checkout limit';
    end if;

    v_snapshot := v_snapshot || jsonb_build_array(jsonb_build_object(
      'product_id', v_product.id,
      'product_name', v_product.name,
      'brand', v_product.brand,
      'denomination', v_product.denomination,
      'region', v_product.region,
      'quantity', v_quantity,
      'unit_price_cents', v_unit_cents,
      'line_total_cents', v_line_cents
    ));
  end loop;

  select coalesce(sum(delta_cents), 0)::bigint
    into v_balance_cents
  from public.wallet_ledger
  where user_id = v_user_id;

  if v_balance_cents < v_total_cents then
    raise exception 'Insufficient available account balance';
  end if;

  insert into public.store_orders (
    user_id, total_cents, status, checkout_key, checkout_fingerprint
  )
  values (
    v_user_id, v_total_cents, 'awaiting_fulfillment', p_checkout_key, v_fingerprint
  )
  returning id into v_order_id;

  insert into public.store_order_items (
    order_id, product_id, product_name, brand, denomination, region,
    quantity, unit_price_cents, line_total_cents
  )
  select
    v_order_id,
    (item ->> 'product_id')::uuid,
    item ->> 'product_name',
    item ->> 'brand',
    (item ->> 'denomination')::numeric,
    item ->> 'region',
    (item ->> 'quantity')::integer,
    (item ->> 'unit_price_cents')::bigint,
    (item ->> 'line_total_cents')::bigint
  from jsonb_array_elements(v_snapshot) as item;

  insert into public.wallet_ledger (
    user_id, entry_type, amount_cents, delta_cents, asset, source_id, description
  ) values (
    v_user_id, 'purchase_debit', v_total_cents, -v_total_cents,
    null, v_order_id, 'Gift-card order ' || v_order_id::text
  );

  return v_order_id;
end;
$$;

-- Admin-only order workflow. A refund is possible only before fulfilment and
-- creates one explicit compensating ledger entry.
drop function if exists public.wallet_admin_update_order(uuid, text, text);

create or replace function public.wallet_admin_update_order(
  p_order_id uuid,
  p_action text,
  p_admin_note text default '',
  p_delivery_message text default ''
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.store_orders%rowtype;
  v_action text := lower(trim(coalesce(p_action, '')));
begin
  if not public.is_admin() then
    raise exception 'Administrator access required';
  end if;

  select * into v_order
  from public.store_orders
  where id = p_order_id
  for update;
  if not found then
    raise exception 'Order not found';
  end if;

  if v_action = 'processing' then
    if v_order.status <> 'awaiting_fulfillment' then
      raise exception 'Only orders awaiting fulfilment can be moved to processing';
    end if;
    update public.store_orders
    set status = 'processing', admin_note = left(coalesce(p_admin_note, ''), 500),
        processed_by = auth.uid(), updated_at = now()
    where id = p_order_id;

  elsif v_action = 'fulfilled' then
    if v_order.status not in ('awaiting_fulfillment', 'processing') then
      raise exception 'Only open orders can be marked fulfilled';
    end if;
    update public.store_orders
    set status = 'fulfilled', admin_note = left(coalesce(p_admin_note, ''), 500),
        delivery_message = left(coalesce(p_delivery_message, ''), 4000),
        processed_by = auth.uid(), fulfilled_at = now(), updated_at = now()
    where id = p_order_id;

  elsif v_action = 'refund' then
    if v_order.status not in ('awaiting_fulfillment', 'processing') then
      raise exception 'Only unfulfilled orders can be refunded';
    end if;
    update public.store_orders
    set status = 'refunded', admin_note = left(coalesce(p_admin_note, ''), 500),
        processed_by = auth.uid(), refunded_at = now(), updated_at = now()
    where id = p_order_id;

    insert into public.wallet_ledger (
      user_id, entry_type, amount_cents, delta_cents, asset, source_id, description
    ) values (
      v_order.user_id, 'purchase_refund', v_order.total_cents, v_order.total_cents,
      null, p_order_id, 'Refund for gift-card order ' || p_order_id::text
    );
  else
    raise exception 'Action must be processing, fulfilled or refund';
  end if;
end;
$$;

-- Recalculate lifetime spend as purchases less any refunds.
create or replace function public.wallet_my_summary()
returns table (
  available_balance_cents bigint,
  total_deposited_cents bigint,
  total_spent_cents bigint,
  total_withdrawn_cents bigint,
  pending_withdrawal_cents bigint,
  pending_deposit_count bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce((select sum(l.delta_cents) from public.wallet_ledger l where l.user_id = auth.uid()), 0)::bigint,
    coalesce((select sum(l.amount_cents) from public.wallet_ledger l where l.user_id = auth.uid() and l.entry_type = 'deposit_credit'), 0)::bigint,
    (coalesce((select sum(l.amount_cents) from public.wallet_ledger l where l.user_id = auth.uid() and l.entry_type = 'purchase_debit'), 0)
     - coalesce((select sum(l.amount_cents) from public.wallet_ledger l where l.user_id = auth.uid() and l.entry_type = 'purchase_refund'), 0))::bigint,
    coalesce((select sum(l.amount_cents) from public.wallet_ledger l where l.user_id = auth.uid() and l.entry_type = 'withdrawal_paid'), 0)::bigint,
    coalesce((select sum(w.amount_cents) from public.wallet_withdrawal_requests w where w.user_id = auth.uid() and w.status = 'pending'), 0)::bigint,
    (select count(*) from public.wallet_deposit_requests d where d.user_id = auth.uid() and d.status = 'pending')::bigint;
$$;

revoke all on function public.wallet_checkout_cart(jsonb, text, uuid) from public, anon;
revoke all on function public.wallet_admin_update_order(uuid, text, text, text) from public, anon;
revoke all on function public.wallet_my_summary() from public, anon;
grant execute on function public.wallet_checkout_cart(jsonb, text, uuid) to authenticated;
grant execute on function public.wallet_admin_update_order(uuid, text, text, text) to authenticated;
grant execute on function public.wallet_my_summary() to authenticated;

commit;

NOTIFY pgrst, 'reload schema';

-- Checkout uses the live price in public.products, not the price displayed in the browser.
-- Orders remain awaiting_fulfillment until an administrator fulfils or refunds them.
-- Do not enable real stored-value features until all licensing/compliance prerequisites
-- for holding and returning customer funds are confirmed.
