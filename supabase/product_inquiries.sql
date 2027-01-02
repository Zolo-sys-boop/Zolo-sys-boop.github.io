-- KARDMARKET product enquiry workflow
-- Run in Supabase SQL Editor after supabase/schema.sql.
-- Customers can submit a product enquiry; only admins can update its status/reply.
begin;

create table if not exists public.product_inquiries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  product_name text not null,
  product_region text not null default 'Global',
  product_price_cents bigint not null check (product_price_cents >= 0),
  customer_username text not null default '',
  customer_message text not null check (char_length(customer_message) between 10 and 800),
  status text not null default 'new' check (status in ('new', 'in_review', 'responded', 'closed')),
  admin_reply text not null default '' check (char_length(admin_reply) <= 600),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists product_inquiries_user_created_idx
  on public.product_inquiries (user_id, created_at desc);

create index if not exists product_inquiries_status_created_idx
  on public.product_inquiries (status, created_at desc);

alter table public.product_inquiries enable row level security;

drop policy if exists product_inquiries_read_own_or_admin on public.product_inquiries;
create policy product_inquiries_read_own_or_admin
  on public.product_inquiries
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists product_inquiries_admin_update on public.product_inquiries;
create policy product_inquiries_admin_update
  on public.product_inquiries
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

revoke all privileges on public.product_inquiries from public, anon, authenticated;
grant select on public.product_inquiries to authenticated;
grant update (status, admin_reply) on public.product_inquiries to authenticated;

create or replace function public.set_product_inquiry_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

revoke all on function public.set_product_inquiry_updated_at() from public, anon, authenticated;

drop trigger if exists product_inquiries_set_updated_at on public.product_inquiries;
create trigger product_inquiries_set_updated_at
  before update on public.product_inquiries
  for each row execute function public.set_product_inquiry_updated_at();

create or replace function public.submit_product_inquiry(
  p_product_id uuid,
  p_message text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_product public.products%rowtype;
  v_recent_count integer;
  v_username text;
  v_inquiry_id uuid;
begin
  if v_user_id is null then
    raise exception 'Sign in before sending an enquiry';
  end if;

  if p_product_id is null then
    raise exception 'Choose a valid product';
  end if;

  if p_message is null or pg_catalog.char_length(pg_catalog.btrim(p_message)) < 10
     or pg_catalog.char_length(p_message) > 800 then
    raise exception 'Your message must be between 10 and 800 characters';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user_id::text, 0));

  select count(*)::integer
    into v_recent_count
  from public.product_inquiries
  where user_id = v_user_id
    and created_at > now() - interval '10 minutes';

  if v_recent_count >= 5 then
    raise exception 'You have sent several enquiries recently. Please try again in a few minutes';
  end if;

  select *
    into v_product
  from public.products
  where id = p_product_id
    and is_active = true
    and stock_status <> 'out'
  for share;

  if not found then
    raise exception 'This product is no longer available for enquiries';
  end if;

  v_username := pg_catalog.left(
    pg_catalog.coalesce(
      auth.jwt() -> 'user_metadata' ->> 'preferred_username',
      auth.jwt() -> 'user_metadata' ->> 'username',
      auth.jwt() -> 'user_metadata' ->> 'name',
      ''
    ),
    40
  );

  insert into public.product_inquiries (
    user_id,
    product_id,
    product_name,
    product_region,
    product_price_cents,
    customer_username,
    customer_message
  )
  values (
    v_user_id,
    v_product.id,
    v_product.name,
    v_product.region,
    pg_catalog.round(v_product.price_usd * 100)::bigint,
    v_username,
    pg_catalog.btrim(p_message)
  )
  returning id into v_inquiry_id;

  return v_inquiry_id;
end;
$$;

revoke all on function public.submit_product_inquiry(uuid, text) from public, anon;
grant execute on function public.submit_product_inquiry(uuid, text) to authenticated;

commit;