-- KARDMARKET wallet, per-asset balances and asset rates
-- Run in Supabase SQL Editor AFTER supabase/crypto_wallet.sql.
-- Safe to re-run. Does not touch wallet_deposit_addresses.
--
-- Behaviour change: wallet_submit_deposit() credits instantly at the rates in
-- wallet_asset_rates (BTC/LTC/XMR). Set real rates below, or see the note at the
-- bottom to go back to manual approval.

begin;

-- 0. Prerequisites ------------------------------------------------------------
create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

do $$
begin
  if to_regclass('public.wallet_ledger') is null
     or to_regclass('public.wallet_deposit_requests') is null
     or to_regclass('public.wallet_withdrawal_requests') is null
     or to_regclass('public.wallet_deposit_addresses') is null
     or to_regclass('public.wallet_pin_credentials') is null then
    raise exception 'Wallet tables are missing. Run supabase/crypto_wallet.sql first, then re-run this file.';
  end if;
  if to_regprocedure('private.verify_wallet_pin(uuid,text)') is null then
    raise exception 'private.verify_wallet_pin() is missing. Run supabase/crypto_wallet.sql first, then re-run this file.';
  end if;
end $$;

-- 1. Rates --------------------------------------------------------------------
create table if not exists public.wallet_asset_rates (
  asset text primary key check (asset in ('BTC', 'LTC', 'XMR')),
  usd_per_unit numeric(20,2) not null check (usd_per_unit > 0),
  updated_at timestamptz not null default now()
);

-- Placeholder rates: UPDATE THESE to real prices before accepting deposits.
insert into public.wallet_asset_rates (asset, usd_per_unit) values
  ('BTC', 90000), ('LTC', 110), ('XMR', 320)
on conflict (asset) do nothing;

alter table public.wallet_asset_rates enable row level security;

drop policy if exists wallet_rates_read on public.wallet_asset_rates;
create policy wallet_rates_read on public.wallet_asset_rates
  for select to authenticated using (true);

drop policy if exists wallet_rates_admin on public.wallet_asset_rates;
create policy wallet_rates_admin on public.wallet_asset_rates
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

grant select on public.wallet_asset_rates to authenticated;
grant insert, update, delete on public.wallet_asset_rates to authenticated;

-- 2. Ledger entry types -------------------------------------------------------
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.wallet_ledger'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%deposit_credit%'
  loop
    execute format('alter table public.wallet_ledger drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.wallet_ledger add constraint wallet_ledger_entry_type_check
  check (entry_type in ('deposit_credit','purchase_debit','withdrawal_reserve',
                        'withdrawal_release','withdrawal_paid','admin_adjust','deposit_reversal'));

alter table public.wallet_ledger add constraint wallet_ledger_delta_check
  check (
    (entry_type = 'deposit_credit'   and delta_cents =  amount_cents)
    or (entry_type = 'deposit_reversal' and delta_cents = -amount_cents)
    or (entry_type = 'purchase_debit'   and delta_cents = -amount_cents)
    or (entry_type = 'withdrawal_reserve' and delta_cents = -amount_cents)
    or (entry_type = 'withdrawal_release' and delta_cents =  amount_cents)
    or (entry_type = 'withdrawal_paid'    and delta_cents = 0)
    or (entry_type = 'admin_adjust'       and delta_cents <> 0)
  );

-- 3. Customer functions -------------------------------------------------------
create or replace function public.wallet_submit_deposit(
  p_asset text,
  p_amount_crypto numeric,
  p_txid text,
  p_expected_credit_cents bigint default null,
  p_customer_note text default ''
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_asset text := upper(trim(coalesce(p_asset, '')));
  v_rate numeric;
  v_cents bigint;
  v_id uuid;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if v_asset not in ('BTC', 'LTC', 'XMR') then raise exception 'Unsupported cryptocurrency'; end if;
  if p_amount_crypto is null or p_amount_crypto <= 0 then raise exception 'Enter a valid crypto amount'; end if;
  if p_txid is null or char_length(trim(p_txid)) < 32 or char_length(trim(p_txid)) > 200 then
    raise exception 'Enter the transaction hash/ID';
  end if;
  if not exists (select 1 from public.wallet_deposit_addresses where asset = v_asset and is_active = true) then
    raise exception 'Deposits for this asset are not configured yet';
  end if;
  if exists (
    select 1 from public.wallet_deposit_requests
    where asset = v_asset and lower(txid) = lower(trim(p_txid))
  ) then
    raise exception 'That transaction ID has already been submitted';
  end if;

  select usd_per_unit into v_rate from public.wallet_asset_rates where asset = v_asset;
  if v_rate is null then raise exception 'No USD rate configured for %', v_asset; end if;

  v_cents := greatest(1, round(p_amount_crypto * v_rate * 100));

  insert into public.wallet_deposit_requests
    (user_id, asset, amount_crypto, txid, expected_credit_cents, status,
     verified_credit_cents, review_note, reviewed_by, reviewed_at, customer_note)
  values
    (v_user_id, v_asset, p_amount_crypto, trim(p_txid), v_cents, 'approved',
     v_cents, 'Auto-credited on submission at configured rate', v_user_id, now(),
     left(coalesce(p_customer_note, ''), 500))
  returning id into v_id;

  insert into public.wallet_ledger
    (user_id, entry_type, amount_cents, delta_cents, asset, source_id, description)
  values
    (v_user_id, 'deposit_credit', v_cents, v_cents, v_asset, v_id, 'Crypto deposit credited instantly');

  return v_id;
end;
$$;

create or replace function public.wallet_request_withdrawal(
  p_asset text,
  p_amount_cents bigint,
  p_destination_address text,
  p_pin text,
  p_customer_note text default ''
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_asset text := upper(trim(coalesce(p_asset, '')));
  v_balance bigint;
  v_id uuid;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if v_asset not in ('BTC', 'LTC', 'XMR') then raise exception 'Unsupported cryptocurrency'; end if;
  if p_amount_cents is null or p_amount_cents <= 0 then raise exception 'Enter a positive withdrawal amount'; end if;
  if p_destination_address is null or char_length(trim(p_destination_address)) < 20 or char_length(trim(p_destination_address)) > 200 then
    raise exception 'Enter a valid destination address';
  end if;
  if not private.verify_wallet_pin(v_user_id, p_pin) then return null; end if;

  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text, 0));
  select coalesce(sum(delta_cents), 0)::bigint into v_balance
    from public.wallet_ledger where user_id = v_user_id and asset = v_asset;
  if v_balance < p_amount_cents then
    raise exception 'Insufficient % balance. % available', v_asset, round(v_balance / 100.0, 2);
  end if;

  insert into public.wallet_withdrawal_requests
    (user_id, asset, amount_cents, destination_address, customer_note)
  values
    (v_user_id, v_asset, p_amount_cents, trim(p_destination_address), left(coalesce(p_customer_note, ''), 500))
  returning id into v_id;

  insert into public.wallet_ledger
    (user_id, entry_type, amount_cents, delta_cents, asset, source_id, description)
  values
    (v_user_id, 'withdrawal_reserve', p_amount_cents, -p_amount_cents, v_asset, v_id, 'Withdrawal request reserved');

  return v_id;
end;
$$;

-- 4. Balance readers (these are the ones the wallet page calls) ----------------
create or replace function public.wallet_my_balances()
returns table (asset text, balance_cents bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select a.asset, coalesce((
    select sum(l.delta_cents) from public.wallet_ledger l
    where l.user_id = auth.uid() and l.asset = a.asset
  ), 0)::bigint
  from (values ('BTC'), ('LTC'), ('XMR')) as a(asset);
$$;

create or replace function public.wallet_my_total_cents()
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(delta_cents), 0)::bigint
  from public.wallet_ledger where user_id = auth.uid();
$$;

-- 5. Admin functions ----------------------------------------------------------
create or replace function public.wallet_admin_adjust_balance(
  p_user_id uuid,
  p_asset text,
  p_delta_cents bigint,
  p_note text default ''
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_asset text := upper(trim(coalesce(p_asset, '')));
begin
  if not public.is_admin() then raise exception 'Administrator access required'; end if;
  if v_asset not in ('BTC', 'LTC', 'XMR') then raise exception 'Unsupported asset'; end if;
  if p_delta_cents is null or p_delta_cents = 0 then raise exception 'Delta cannot be zero'; end if;

  insert into public.wallet_ledger
    (user_id, entry_type, amount_cents, delta_cents, asset, description)
  values
    (p_user_id, 'admin_adjust', abs(p_delta_cents), p_delta_cents, v_asset,
     left(coalesce(nullif(p_note, ''), 'Manual balance correction'), 500));
end;
$$;

create or replace function public.wallet_admin_reverse_deposit(
  p_deposit_id uuid,
  p_note text default ''
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req public.wallet_deposit_requests%rowtype;
begin
  if not public.is_admin() then raise exception 'Administrator access required'; end if;
  select * into v_req from public.wallet_deposit_requests where id = p_deposit_id for update;
  if not found then raise exception 'Deposit request not found'; end if;
  if v_req.status <> 'approved' then raise exception 'Only an approved deposit can be reversed'; end if;
  if v_req.verified_credit_cents is null then raise exception 'This deposit has no recorded credit'; end if;

  update public.wallet_deposit_requests
    set status = 'rejected',
        review_note = left(coalesce(nullif(p_note, ''), 'Reversed by administrator'), 500),
        reviewed_by = auth.uid(),
        reviewed_at = now()
    where id = p_deposit_id;

  insert into public.wallet_ledger
    (user_id, entry_type, amount_cents, delta_cents, asset, source_id, description)
  values
    (v_req.user_id, 'deposit_reversal', v_req.verified_credit_cents,
     -v_req.verified_credit_cents, v_req.asset, p_deposit_id, 'Deposit reversed by administrator');
end;
$$;

-- 6. Privileges ---------------------------------------------------------------
revoke all on function public.wallet_submit_deposit(text, numeric, text, bigint, text) from public, anon;
revoke all on function public.wallet_request_withdrawal(text, bigint, text, text, text) from public, anon;
revoke all on function public.wallet_my_balances()     from public, anon;
revoke all on function public.wallet_my_total_cents()  from public, anon;
revoke all on function public.wallet_admin_adjust_balance(uuid, text, bigint, text) from public, anon;
revoke all on function public.wallet_admin_reverse_deposit(uuid, text) from public, anon;

grant execute on function public.wallet_submit_deposit(text, numeric, text, bigint, text) to authenticated;
grant execute on function public.wallet_request_withdrawal(text, bigint, text, text, text) to authenticated;
grant execute on function public.wallet_my_balances()    to authenticated;
grant execute on function public.wallet_my_total_cents() to authenticated;
grant execute on function public.wallet_admin_adjust_balance(uuid, text, bigint, text) to authenticated;
grant execute on function public.wallet_admin_reverse_deposit(uuid, text) to authenticated;

commit;

-- Reload PostgREST so the new functions are visible immediately.
notify pgrst, 'reload schema';
