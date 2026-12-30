-- KARDMARKET customer-wallet foundation (manual verification workflow)
-- Run this in Supabase SQL Editor AFTER the existing KARDMARKET schema.sql.
--
-- IMPORTANT:
-- 1) This script does NOT contain wallet addresses or private keys.
-- 2) Customers can submit deposit claims, but claims do NOT credit balances.
-- 3) An administrator must independently verify the on-chain payment and approve
--    the USD credit through wallet_admin_review_deposit().
-- 4) Withdrawals reserve the customer's USD balance immediately. An administrator
--    records the outgoing transaction or rejects the request (which releases funds).
-- 5) This is an accounting foundation, not a payment processor or compliance solution.

begin;

create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- Public receiving addresses only. Never place wallet private keys or seed phrases here.
create table if not exists public.wallet_deposit_addresses (
  asset text primary key check (asset in ('BTC', 'LTC', 'XMR')),
  network_label text not null,
  address text not null,
  instructions text not null default '',
  is_active boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);

-- Customer-submitted deposit notices. Requested/estimated USD value is not trusted.
create table if not exists public.wallet_deposit_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  asset text not null check (asset in ('BTC', 'LTC', 'XMR')),
  amount_crypto numeric(36,18) not null check (amount_crypto > 0),
  txid text not null check (char_length(txid) between 32 and 200),
  expected_credit_cents bigint check (expected_credit_cents is null or expected_credit_cents > 0),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  verified_credit_cents bigint check (verified_credit_cents is null or verified_credit_cents > 0),
  customer_note text not null default '',
  review_note text not null default '',
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists wallet_deposit_requests_asset_txid_uq
  on public.wallet_deposit_requests (asset, lower(txid));
create index if not exists wallet_deposit_requests_user_created_idx
  on public.wallet_deposit_requests (user_id, created_at desc);
create index if not exists wallet_deposit_requests_status_created_idx
  on public.wallet_deposit_requests (status, created_at);

-- Customer withdrawal requests. The USD amount is reserved when the request is made.
create table if not exists public.wallet_withdrawal_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  asset text not null check (asset in ('BTC', 'LTC', 'XMR')),
  amount_cents bigint not null check (amount_cents > 0),
  destination_address text not null check (char_length(destination_address) between 20 and 200),
  status text not null default 'pending' check (status in ('pending', 'paid', 'rejected')),
  payout_amount_crypto numeric(36,18),
  payout_txid text,
  customer_note text not null default '',
  review_note text not null default '',
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  check (payout_amount_crypto is null or payout_amount_crypto > 0)
);

create unique index if not exists wallet_withdrawal_requests_asset_payout_txid_uq
  on public.wallet_withdrawal_requests (asset, lower(payout_txid))
  where payout_txid is not null and payout_txid <> '';
create index if not exists wallet_withdrawal_requests_user_created_idx
  on public.wallet_withdrawal_requests (user_id, created_at desc);
create index if not exists wallet_withdrawal_requests_status_created_idx
  on public.wallet_withdrawal_requests (status, created_at);

-- Append-only financial ledger. Amounts are integer US cents; delta_cents changes
-- the available balance. No browser/client role is allowed to insert/update/delete.
create table if not exists public.wallet_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  entry_type text not null check (entry_type in (
    'deposit_credit',
    'purchase_debit',
    'withdrawal_reserve',
    'withdrawal_release',
    'withdrawal_paid'
  )),
  amount_cents bigint not null check (amount_cents > 0),
  delta_cents bigint not null,
  asset text check (asset is null or asset in ('BTC', 'LTC', 'XMR')),
  source_id uuid,
  description text not null default '',
  created_at timestamptz not null default now(),
  check (
    (entry_type = 'deposit_credit' and delta_cents = amount_cents) or
    (entry_type = 'purchase_debit' and delta_cents = -amount_cents) or
    (entry_type = 'withdrawal_reserve' and delta_cents = -amount_cents) or
    (entry_type = 'withdrawal_release' and delta_cents = amount_cents) or
    (entry_type = 'withdrawal_paid' and delta_cents = 0)
  )
);

create unique index if not exists wallet_ledger_source_event_uq
  on public.wallet_ledger (entry_type, source_id)
  where source_id is not null;
create index if not exists wallet_ledger_user_created_idx
  on public.wallet_ledger (user_id, created_at desc);

-- PIN/recovery material is deliberately inaccessible through PostgREST table access.
create table if not exists public.wallet_pin_credentials (
  user_id uuid primary key references auth.users(id) on delete cascade,
  pin_hash text not null,
  recovery_hash text not null,
  failed_pin_attempts integer not null default 0,
  pin_locked_until timestamptz,
  failed_recovery_attempts integer not null default 0,
  recovery_locked_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- RLS: customers can read only their own requests/ledger; admins can review all.
alter table public.wallet_deposit_addresses enable row level security;
alter table public.wallet_deposit_requests enable row level security;
alter table public.wallet_withdrawal_requests enable row level security;
alter table public.wallet_ledger enable row level security;
alter table public.wallet_pin_credentials enable row level security;

drop policy if exists wallet_addresses_read_active on public.wallet_deposit_addresses;
create policy wallet_addresses_read_active
  on public.wallet_deposit_addresses for select to authenticated
  using (is_active = true or public.is_admin());

drop policy if exists wallet_addresses_admin_manage on public.wallet_deposit_addresses;
create policy wallet_addresses_admin_manage
  on public.wallet_deposit_addresses for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists wallet_deposits_read_own_or_admin on public.wallet_deposit_requests;
create policy wallet_deposits_read_own_or_admin
  on public.wallet_deposit_requests for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists wallet_withdrawals_read_own_or_admin on public.wallet_withdrawal_requests;
create policy wallet_withdrawals_read_own_or_admin
  on public.wallet_withdrawal_requests for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists wallet_ledger_read_own_or_admin on public.wallet_ledger;
create policy wallet_ledger_read_own_or_admin
  on public.wallet_ledger for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- No direct access to PIN hashes or direct writes to financial tables.
revoke all on public.wallet_pin_credentials from public, anon, authenticated;
revoke all on public.wallet_ledger from public, anon, authenticated;
revoke all on public.wallet_deposit_requests from public, anon, authenticated;
revoke all on public.wallet_withdrawal_requests from public, anon, authenticated;
revoke all on public.wallet_deposit_addresses from public, anon, authenticated;
grant select on public.wallet_ledger to authenticated;
grant select on public.wallet_deposit_requests to authenticated;
grant select on public.wallet_withdrawal_requests to authenticated;
grant select on public.wallet_deposit_addresses to authenticated;
grant insert, update, delete on public.wallet_deposit_addresses to authenticated;

-- Private PIN verifier. Failed attempts persist because public caller functions return
-- normally (NULL/FALSE) for an invalid PIN rather than raising an exception.
create or replace function private.verify_wallet_pin(p_user_id uuid, p_pin text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.wallet_pin_credentials%rowtype;
  v_next_attempts integer;
begin
  select * into v_row
  from public.wallet_pin_credentials
  where user_id = p_user_id
  for update;

  if not found then
    return false;
  end if;

  if v_row.pin_locked_until is not null and v_row.pin_locked_until > now() then
    return false;
  end if;

  if p_pin is not null and extensions.crypt(p_pin, v_row.pin_hash) = v_row.pin_hash then
    update public.wallet_pin_credentials
      set failed_pin_attempts = 0, pin_locked_until = null, updated_at = now()
      where user_id = p_user_id;
    return true;
  end if;

  v_next_attempts := v_row.failed_pin_attempts + 1;
  update public.wallet_pin_credentials
    set failed_pin_attempts = case when v_next_attempts >= 5 then 0 else v_next_attempts end,
        pin_locked_until = case when v_next_attempts >= 5 then now() + interval '15 minutes' else null end,
        updated_at = now()
    where user_id = p_user_id;
  return false;
end;
$$;
revoke all on function private.verify_wallet_pin(uuid, text) from public, anon, authenticated;

-- Safe status check: reveals only whether the signed-in user has a PIN, never its hash.
create or replace function public.wallet_has_pin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.wallet_pin_credentials where user_id = auth.uid()
  );
$$;

-- Set a 6-8 digit transaction PIN once. The returned recovery code is shown only once.
create or replace function public.wallet_set_pin(p_new_pin text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_recovery text;
  v_rows integer;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_new_pin is null or p_new_pin !~ '^[0-9]{6,8}$' then
    raise exception 'PIN must contain 6 to 8 digits';
  end if;

  v_recovery := upper(encode(extensions.gen_random_bytes(20), 'hex'));
  insert into public.wallet_pin_credentials (user_id, pin_hash, recovery_hash)
  values (
    v_user_id,
    extensions.crypt(p_new_pin, extensions.gen_salt('bf', 12)),
    extensions.crypt(v_recovery, extensions.gen_salt('bf', 12))
  )
  on conflict (user_id) do nothing;

  get diagnostics v_rows = row_count;
  if v_rows = 0 then raise exception 'A transaction PIN already exists; use the change-PIN function'; end if;
  return v_recovery;
end;
$$;

create or replace function public.wallet_change_pin(p_current_pin text, p_new_pin text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_new_pin is null or p_new_pin !~ '^[0-9]{6,8}$' then
    raise exception 'New PIN must contain 6 to 8 digits';
  end if;
  if not private.verify_wallet_pin(v_user_id, p_current_pin) then return false; end if;

  update public.wallet_pin_credentials
    set pin_hash = extensions.crypt(p_new_pin, extensions.gen_salt('bf', 12)), updated_at = now()
    where user_id = v_user_id;
  return true;
end;
$$;

-- Reset the PIN while signed in through Telegram. The recovery code is rotated and
-- a replacement is returned once. NULL means the recovery code was invalid/locked.
create or replace function public.wallet_reset_pin_with_recovery(p_recovery_code text, p_new_pin text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_row public.wallet_pin_credentials%rowtype;
  v_recovery text;
  v_next_attempts integer;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if p_new_pin is null or p_new_pin !~ '^[0-9]{6,8}$' then
    raise exception 'New PIN must contain 6 to 8 digits';
  end if;

  select * into v_row from public.wallet_pin_credentials where user_id = v_user_id for update;
  if not found then return null; end if;
  if v_row.recovery_locked_until is not null and v_row.recovery_locked_until > now() then return null; end if;

  if p_recovery_code is null or extensions.crypt(upper(trim(p_recovery_code)), v_row.recovery_hash) is distinct from v_row.recovery_hash then
    v_next_attempts := v_row.failed_recovery_attempts + 1;
    update public.wallet_pin_credentials
      set failed_recovery_attempts = case when v_next_attempts >= 5 then 0 else v_next_attempts end,
          recovery_locked_until = case when v_next_attempts >= 5 then now() + interval '30 minutes' else null end,
          updated_at = now()
      where user_id = v_user_id;
    return null;
  end if;

  v_recovery := upper(encode(extensions.gen_random_bytes(20), 'hex'));
  update public.wallet_pin_credentials
    set pin_hash = extensions.crypt(p_new_pin, extensions.gen_salt('bf', 12)),
        recovery_hash = extensions.crypt(v_recovery, extensions.gen_salt('bf', 12)),
        failed_pin_attempts = 0,
        pin_locked_until = null,
        failed_recovery_attempts = 0,
        recovery_locked_until = null,
        updated_at = now()
    where user_id = v_user_id;
  return v_recovery;
end;
$$;

-- Create a pending deposit notice. This NEVER credits the balance.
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
  v_id uuid;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if v_asset not in ('BTC', 'LTC', 'XMR') then raise exception 'Unsupported cryptocurrency'; end if;
  if p_amount_crypto is null or p_amount_crypto <= 0 then raise exception 'Enter a valid crypto amount'; end if;
  if p_txid is null or char_length(trim(p_txid)) < 32 or char_length(trim(p_txid)) > 200 then
    raise exception 'Enter the transaction hash/ID';
  end if;
  if p_expected_credit_cents is not null and p_expected_credit_cents <= 0 then
    raise exception 'Expected credit must be positive';
  end if;
  if not exists (
    select 1 from public.wallet_deposit_addresses
    where asset = v_asset and is_active = true
  ) then raise exception 'Deposits for this asset are not configured yet'; end if;

  insert into public.wallet_deposit_requests
    (user_id, asset, amount_crypto, txid, expected_credit_cents, customer_note)
  values
    (v_user_id, v_asset, p_amount_crypto, trim(p_txid), p_expected_credit_cents, left(coalesce(p_customer_note, ''), 500))
  returning id into v_id;
  return v_id;
end;
$$;

-- Reserve USD cents for a withdrawal. NULL means PIN missing/incorrect/temporarily locked.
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
    from public.wallet_ledger where user_id = v_user_id;
  if v_balance < p_amount_cents then raise exception 'Insufficient available balance'; end if;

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

-- Customer-facing summary. All values are USD cents; UI converts cents to dollars.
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
    coalesce((select sum(l.amount_cents) from public.wallet_ledger l where l.user_id = auth.uid() and l.entry_type = 'purchase_debit'), 0)::bigint,
    coalesce((select sum(l.amount_cents) from public.wallet_ledger l where l.user_id = auth.uid() and l.entry_type = 'withdrawal_paid'), 0)::bigint,
    coalesce((select sum(w.amount_cents) from public.wallet_withdrawal_requests w where w.user_id = auth.uid() and w.status = 'pending'), 0)::bigint,
    (select count(*) from public.wallet_deposit_requests d where d.user_id = auth.uid() and d.status = 'pending')::bigint;
$$;

-- Admin approval is the only path that credits a deposit.
create or replace function public.wallet_admin_review_deposit(
  p_deposit_id uuid,
  p_approve boolean,
  p_credit_cents bigint default null,
  p_admin_note text default ''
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
  if v_req.status <> 'pending' then raise exception 'This deposit request has already been reviewed'; end if;

  if p_approve then
    if p_credit_cents is null or p_credit_cents <= 0 then raise exception 'Enter the verified USD credit in cents'; end if;
    update public.wallet_deposit_requests
      set status = 'approved', verified_credit_cents = p_credit_cents,
          review_note = left(coalesce(p_admin_note, ''), 500), reviewed_by = auth.uid(), reviewed_at = now()
      where id = p_deposit_id;
    insert into public.wallet_ledger
      (user_id, entry_type, amount_cents, delta_cents, asset, source_id, description)
    values
      (v_req.user_id, 'deposit_credit', p_credit_cents, p_credit_cents, v_req.asset, p_deposit_id, 'Manually verified crypto deposit');
  else
    update public.wallet_deposit_requests
      set status = 'rejected', review_note = left(coalesce(p_admin_note, ''), 500),
          reviewed_by = auth.uid(), reviewed_at = now()
      where id = p_deposit_id;
  end if;
end;
$$;

-- Mark a reserved withdrawal as paid (provide the outgoing txid), or reject it and
-- release the reserved USD balance back to the customer.
create or replace function public.wallet_admin_process_withdrawal(
  p_withdrawal_id uuid,
  p_action text,
  p_payout_amount_crypto numeric default null,
  p_payout_txid text default null,
  p_admin_note text default ''
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req public.wallet_withdrawal_requests%rowtype;
  v_action text := lower(trim(coalesce(p_action, '')));
begin
  if not public.is_admin() then raise exception 'Administrator access required'; end if;
  select * into v_req from public.wallet_withdrawal_requests where id = p_withdrawal_id for update;
  if not found then raise exception 'Withdrawal request not found'; end if;
  if v_req.status <> 'pending' then raise exception 'This withdrawal request has already been processed'; end if;

  if v_action = 'paid' then
    if p_payout_amount_crypto is null or p_payout_amount_crypto <= 0 then raise exception 'Enter the actual crypto amount sent'; end if;
    if p_payout_txid is null or char_length(trim(p_payout_txid)) < 32 or char_length(trim(p_payout_txid)) > 200 then
      raise exception 'Enter the outgoing transaction hash/ID';
    end if;
    update public.wallet_withdrawal_requests
      set status = 'paid', payout_amount_crypto = p_payout_amount_crypto, payout_txid = trim(p_payout_txid),
          review_note = left(coalesce(p_admin_note, ''), 500), reviewed_by = auth.uid(), reviewed_at = now()
      where id = p_withdrawal_id;
    insert into public.wallet_ledger
      (user_id, entry_type, amount_cents, delta_cents, asset, source_id, description)
    values
      (v_req.user_id, 'withdrawal_paid', v_req.amount_cents, 0, v_req.asset, p_withdrawal_id, 'Withdrawal paid; funds were reserved at request time');
  elsif v_action = 'reject' then
    update public.wallet_withdrawal_requests
      set status = 'rejected', review_note = left(coalesce(p_admin_note, ''), 500),
          reviewed_by = auth.uid(), reviewed_at = now()
      where id = p_withdrawal_id;
    insert into public.wallet_ledger
      (user_id, entry_type, amount_cents, delta_cents, asset, source_id, description)
    values
      (v_req.user_id, 'withdrawal_release', v_req.amount_cents, v_req.amount_cents, v_req.asset, p_withdrawal_id, 'Rejected withdrawal; reserved balance released');
  else
    raise exception 'Action must be paid or reject';
  end if;
end;
$$;

-- Privileges: RPCs may be called by signed-in users; admin RPCs check is_admin internally.
revoke all on function public.wallet_has_pin() from public, anon;
revoke all on function public.wallet_set_pin(text) from public, anon;
revoke all on function public.wallet_change_pin(text, text) from public, anon;
revoke all on function public.wallet_reset_pin_with_recovery(text, text) from public, anon;
revoke all on function public.wallet_submit_deposit(text, numeric, text, bigint, text) from public, anon;
revoke all on function public.wallet_request_withdrawal(text, bigint, text, text, text) from public, anon;
revoke all on function public.wallet_my_summary() from public, anon;
revoke all on function public.wallet_admin_review_deposit(uuid, boolean, bigint, text) from public, anon;
revoke all on function public.wallet_admin_process_withdrawal(uuid, text, numeric, text, text) from public, anon;

grant execute on function public.wallet_has_pin() to authenticated;
grant execute on function public.wallet_set_pin(text) to authenticated;
grant execute on function public.wallet_change_pin(text, text) to authenticated;
grant execute on function public.wallet_reset_pin_with_recovery(text, text) to authenticated;
grant execute on function public.wallet_submit_deposit(text, numeric, text, bigint, text) to authenticated;
grant execute on function public.wallet_request_withdrawal(text, bigint, text, text, text) to authenticated;
grant execute on function public.wallet_my_summary() to authenticated;
grant execute on function public.wallet_admin_review_deposit(uuid, boolean, bigint, text) to authenticated;
grant execute on function public.wallet_admin_process_withdrawal(uuid, text, numeric, text, text) to authenticated;

commit;

-- AFTER RUNNING:
-- 1) Add only your public receiving addresses to wallet_deposit_addresses.
--    Example (replace placeholders; do not add private keys or seed phrases):
--    insert into public.wallet_deposit_addresses (asset, network_label, address, instructions)
--    values
--      ('BTC', 'Bitcoin mainnet', 'YOUR_PUBLIC_BTC_ADDRESS', 'Send BTC only.'),
--      ('LTC', 'Litecoin mainnet', 'YOUR_PUBLIC_LTC_ADDRESS', 'Send LTC only.'),
--      ('XMR', 'Monero mainnet', 'YOUR_PUBLIC_XMR_ADDRESS', 'Send XMR only.')
--    on conflict (asset) do update set
--      network_label = excluded.network_label,
--      address = excluded.address,
--      instructions = excluded.instructions,
--      is_active = true,
--      updated_at = now(),
--      updated_by = auth.uid();
-- 2) The matching account/admin front-end files are account.html, assets/js/account.js,
--    admin.html, assets/js/admin.js, and assets/css/wallet.css.
-- 3) Deposit approval is manual. Verify the transaction independently before entering
--    a verified USD credit. This SQL does not automatically monitor blockchains.
