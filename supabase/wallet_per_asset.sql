-- KARDMARKET per-asset balances + instant credit (demo mode)
-- Run AFTER supabase/crypto_wallet.sql

begin;

-- 1. USD rates. Edit these whenever you like; they only affect NEW deposits.
create table if not exists public.wallet_asset_rates (
  asset text primary key check (asset in ('BTC', 'LTC', 'XMR')),
  usd_per_unit numeric(20,2) not null check (usd_per_unit > 0),
  updated_at timestamptz not null default now()
);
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

-- 2. Allow manual corrections and deposit reversals in the ledger.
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
    (entry_type in ('deposit_credit','deposit_reversal') and delta_cents = -abs(amount_cents) * -1)
    or (entry_type = 'purchase_debit' and delta_cents = -amount_cents)
    or (entry_type = 'withdrawal_reserve' and delta_cents = -amount_cents)
    or (entry_type = 'withdrawal_release' and delta_cents = amount_cents)
    or (entry_type = 'withdrawal_paid' and delta_cents = 0)
    or (entry_type = 'admin_adjust' and delta_cents <> 0)
  );
