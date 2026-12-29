create extension if not exists citext;
create extension if not exists pgcrypto;

alter table public.profiles
  add column if not exists balance_cents integer not null default 0,
  add column if not exists pin_hash text,
  add column if not exists recovery_hash text;

alter table public.profiles drop constraint if exists profiles_balance_check;
alter table public.profiles add constraint profiles_balance_check check (balance_cents >= 0);

create table if not exists public.deposits (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount_cents integer not null check (amount_cents > 0),
  asset text not null check (asset in ('BTC','LTC','XMR')),
  txid text not null check (char_length(txid) between 8 and 120),
  status text not null default 'pending' check (status in ('pending','confirmed','rejected')),
  created_at timestamptz not null default now()
);

create table if not exists public.withdrawals (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount_cents integer not null check (amount_cents > 0),
  asset text not null check (asset in ('BTC','LTC','XMR')),
  address text not null check (char_length(address) between 20 and 120),
  status text not null default 'pending' check (status in ('pending','paid','rejected')),
  created_at timestamptz not null default now()
);

alter table public.deposits    enable row level security;
alter table public.withdrawals enable row level security;

drop policy if exists "own deposits" on public.deposits;
create policy "own deposits" on public.deposits
  for select using (auth.uid() = user_id);

drop policy if exists "own withdrawals" on public.withdrawals;
create policy "own withdrawals" on public.withdrawals
  for select using (auth.uid() = user_id);

create or replace function public.set_pin(p_pin text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if p_pin !~ '^[0-9]{4,6}$' then raise exception 'pin must be 4-6 digits'; end if;
  update public.profiles set pin_hash = crypt(p_pin, gen_salt('bf')) where id = auth.uid();
end $$;

create or replace function public.set_recovery_key(p_key text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if p_key !~ '^[a-z0-9]{20}$' then raise exception 'bad key'; end if;
  update public.profiles set recovery_hash = crypt(p_key, gen_salt('bf')) where id = auth.uid();
end $$;

create or replace function public.request_deposit(
  p_amount_cents int, p_asset text, p_txid text, p_pin text
) returns bigint
language plpgsql security definer set search_path = public, extensions as $$
declare v_hash text; v_id bigint;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select pin_hash into v_hash from public.profiles where id = auth.uid();
  if v_hash is null then raise exception 'set a pin first'; end if;
  if crypt(p_pin, v_hash) <> v_hash then raise exception 'wrong pin'; end if;
  if p_amount_cents <= 0 then raise exception 'amount must be positive'; end if;
  insert into public.deposits (user_id, amount_cents, asset, txid)
  values (auth.uid(), p_amount_cents, p_asset, trim(p_txid))
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.request_withdrawal(
  p_amount_cents int, p_asset text, p_address text, p_pin text
) returns bigint
language plpgsql security definer set search_path = public, extensions as $$
declare v_hash text; v_bal int; v_id bigint;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select pin_hash into v_hash from public.profiles where id = auth.uid();
  if v_hash is null then raise exception 'set a pin first'; end if;
  if crypt(p_pin, v_hash) <> v_hash then raise exception 'wrong pin'; end if;
  if p_amount_cents <= 0 then raise exception 'amount must be positive'; end if;
  select balance_cents into v_bal from public.profiles where id = auth.uid() for update;
  if v_bal < p_amount_cents then raise exception 'insufficient balance'; end if;
  update public.profiles set balance_cents = balance_cents - p_amount_cents where id = auth.uid();
  insert into public.withdrawals (user_id, amount_cents, asset, address)
  values (auth.uid(), p_amount_cents, p_asset, trim(p_address))
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.recover_password(
  p_name text, p_key text, p_new_password text
) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare v_id uuid; v_hash text; v_key text; v_new text;
begin
  if char_length(p_new_password) < 8 then raise exception 'password too short'; end if;
  select id, recovery_hash into v_id, v_hash from public.profiles where display_name = p_name;
  if v_id is null then raise exception 'no such account'; end if;
  if v_hash is null then raise exception 'no recovery key on this account'; end if;
  v_key := lower(regexp_replace(p_key, '[^a-z0-9]', '', 'gi'));
  if crypt(v_key, v_hash) <> v_hash then raise exception 'wrong recovery key'; end if;
  update auth.users
     set encrypted_password = crypt(p_new_password, gen_salt('bf')), updated_at = now()
   where id = v_id;
  v_new := encode(gen_random_bytes(10), 'hex');
  update public.profiles set recovery_hash = crypt(v_new, gen_salt('bf')) where id = v_id;
  return v_new;
end $$;
