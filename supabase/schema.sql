-- KARDMARKET digital-goods catalog
-- Run this entire file in Supabase Dashboard > SQL Editor.
-- Only approved user IDs in public.admin_users can change product listings.

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 90),
  brand text not null check (char_length(brand) between 1 and 40),
  description text not null default '' check (char_length(description) <= 450),
  denomination numeric(10,2) not null check (denomination > 0),
  price_usd numeric(10,2) not null check (price_usd >= 0),
  region text not null default 'Global' check (char_length(region) <= 40),
  image_url text,
  badge text not null default 'DIGITAL' check (char_length(badge) <= 24),
  stock_status text not null default 'available' check (stock_status in ('available', 'low', 'out')),
  is_active boolean not null default false,
  is_featured boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.products alter column is_active set default false;

create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.products enable row level security;
alter table public.admin_users enable row level security;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.admin_users where user_id = auth.uid()
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

drop policy if exists "products_read_active_or_admin" on public.products;
drop policy if exists "products_read_authenticated_or_admin" on public.products;
create policy "products_read_authenticated_or_admin"
on public.products for select to authenticated
using (is_active = true or public.is_admin());

drop policy if exists "products_admin_insert" on public.products;
create policy "products_admin_insert"
on public.products for insert to authenticated
with check (public.is_admin());

drop policy if exists "products_admin_update" on public.products;
create policy "products_admin_update"
on public.products for update to authenticated
using (public.is_admin()) with check (public.is_admin());

drop policy if exists "products_admin_delete" on public.products;
create policy "products_admin_delete"
on public.products for delete to authenticated
using (public.is_admin());

revoke all on public.admin_users from anon, authenticated;
revoke all on public.products from anon, authenticated;
grant select, insert, update, delete on public.products to authenticated;

create or replace function public.set_updated_at()
returns trigger language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists products_set_updated_at on public.products;
create trigger products_set_updated_at
before update on public.products
for each row execute function public.set_updated_at();

-- Idempotent hidden demo rows: running this file twice does not duplicate them,
-- and none of the examples are published automatically.
insert into public.products
  (name, brand, description, denomination, price_usd, region, badge, stock_status, is_active, is_featured, sort_order)
select demo.name, demo.brand, demo.description, demo.denomination, demo.price_usd, demo.region, demo.badge, demo.stock_status, false, demo.is_featured, demo.sort_order
from (values
  ('Roblox Gift Card — $10', 'Roblox', 'Demo listing. Verify distribution rights and inventory before publishing.', 10::numeric, 10::numeric, 'United States', 'DIGITAL', 'available', true, 1),
  ('Roblox Gift Card — $25', 'Roblox', 'Demo listing. Verify distribution rights and inventory before publishing.', 25::numeric, 25::numeric, 'United States', 'POPULAR', 'available', true, 2),
  ('Roblox Gift Card — $50', 'Roblox', 'Demo listing. Verify distribution rights and inventory before publishing.', 50::numeric, 50::numeric, 'United States', 'GIFT PICK', 'low', false, 3)
) as demo(name, brand, description, denomination, price_usd, region, badge, stock_status, is_featured, sort_order)
where not exists (
  select 1 from public.products p where p.name = demo.name and p.brand = demo.brand
);

-- After your first successful Telegram sign-in, get your user UUID from
-- Authentication > Users and run separately:
-- insert into public.admin_users (user_id)
-- values ('PASTE-YOUR-SUPABASE-USER-UUID-HERE')
-- on conflict (user_id) do nothing;