begin;

insert into public.wallet_deposit_addresses (asset, network_label, address, instructions)
values
  ('BTC', 'Bitcoin mainnet', 'bc1qtpchaywmlxcgfljakazgf3k0883tkj8tvuj284', 'Send BTC on Bitcoin mainnet only.'),
  ('LTC', 'Litecoin mainnet', 'ltc1qt0vaw4annv3v4dye8vpqzzhzqlumz7cnldvwck', 'Send LTC on Litecoin mainnet only.'),
  ('XMR', 'Monero mainnet', '89riy9vriw14CrbZdRsfwYdbJTogXob4id2SfVgJvqpSiRFjcru7hyL5y4LgvpDVUHhDhnRhBGUeZYysne9XjSNKUE14sLX', 'Send XMR on Monero mainnet only.')
on conflict (asset) do update set
  network_label = excluded.network_label,
  address = excluded.address,
  instructions = excluded.instructions,
  is_active = true,
  updated_at = now();

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  asset text not null check (asset in ('BTC', 'LTC', 'XMR')),
  total_cents bigint not null default 0 check (total_cents >= 0),
  status text not null default 'paid' check (status in ('paid', 'delivered', 'refunded')),
  note text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists orders_user_created_idx on public.orders (user_id, created_at desc);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  name text not null,
  denomination numeric(10,2) not null default 0,
  unit_price_cents bigint not null check (unit_price_cents >= 0),
  qty integer not null default 1 check (qty between 1 and 99)
);

create index if not exists order_items_order_idx on public.order_items (order_id);

alter table public.orders enable row level security;
alter table public.order_items enable row level security;

drop policy if exists orders_read_own_or_admin on public.orders;
create policy orders_read_own_or_admin on public.orders
  for select to authenticated using (user_id = auth.uid() or public.is_admin());

drop policy if exists order_items_read_own_or_admin on public.order_items;
create policy order_items_read_own_or_admin on public.order_items
  for select to authenticated using (
    exists (
      select 1 from public.orders o
      where o.id = order_items.order_id
        and (o.user_id = auth.uid() or public.is_admin())
    )
  );

revoke all on public.orders from public, anon, authenticated;
revoke all on public.order_items from public, anon, authenticated;
grant select on public.orders to authenticated;
grant select on public.order_items to authenticated;

create or replace function public.wallet_purchase(
  p_asset text,
  p_items jsonb,
  p_note text default ''
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_asset text := upper(trim(coalesce(p_asset, '')));
  v_total bigint := 0;
  v_balance bigint;
  v_order uuid;
  v_item jsonb;
  v_product public.products%rowtype;
  v_qty integer;
  v_unit bigint;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if v_asset not in ('BTC', 'LTC', 'XMR') then raise exception 'Unsupported asset'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Your cart is empty';
  end if;

  insert into public.orders (user_id, asset, total_cents, note)
  values (v_user_id, v_asset, 0, left(coalesce(p_note, ''), 500))
  returning id into v_order;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := greatest(1, least(99, coalesce((v_item->>'qty')::integer, 1)));

    select * into v_product
    from public.products
    where id = (v_item->>'product_id')::uuid and is_active = true;

    if not found then raise exception 'A product in your cart is no longer available'; end if;
    if v_product.stock_status = 'out' then raise exception '% is out of stock', v_product.name; end if;

    v_unit := round(v_product.price_usd * 100);

    insert into public.order_items (order_id, product_id, name, denomination, unit_price_cents, qty)
    values (v_order, v_product.id, v_product.name, v_product.denomination, v_unit, v_qty);

    v_total := v_total + v_unit * v_qty;
  end loop;

  if v_total <= 0 then raise exception 'Order total is zero'; end if;

  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text, 0));

  select coalesce(sum(delta_cents), 0)::bigint into v_balance
  from public.wallet_ledger
  where user_id = v_user_id and asset = v_asset;

  if v_balance < v_total then
    raise exception 'Insufficient % balance. Order total is % and you hold %.',
      v_asset, round(v_total / 100.0, 2), round(v_balance / 100.0, 2);
  end if;

  update public.orders set total_cents = v_total where id = v_order;

  insert into public.wallet_ledger
    (user_id, entry_type, amount_cents, delta_cents, asset, source_id, description)
  values
    (v_user_id, 'purchase_debit', v_total, -v_total, v_asset, v_order, 'Order paid from balance');

  return v_order;
end;
$$;

revoke all on function public.wallet_purchase(text, jsonb, text) from public, anon;
grant execute on function public.wallet_purchase(text, jsonb, text) to authenticated;

commit;
