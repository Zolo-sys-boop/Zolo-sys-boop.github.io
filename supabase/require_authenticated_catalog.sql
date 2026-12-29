-- KARDMARKET migration: require a signed-in Telegram/Supabase session to read the catalog.
-- Run in Supabase Dashboard > SQL Editor after deploying the gated storefront.
-- This migration does not modify or delete product rows.

drop policy if exists "products_read_active_or_admin" on public.products;
drop policy if exists "products_read_authenticated_or_admin" on public.products;

create policy "products_read_authenticated_or_admin"
on public.products
for select
to authenticated
using (is_active = true or public.is_admin());

revoke select on public.products from anon;
grant select on public.products to authenticated;
