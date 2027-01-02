-- KARDMARKET financial feature retirement
-- Run this in Supabase SQL Editor before deploying the catalog-only frontend.
-- This disables legacy wallet RPCs and direct access while preserving existing
-- wallet/order tables and records for audit/reconciliation. It does not erase balances.
begin;

do $$
declare
  item record;
begin
  for item in
    select p.oid::regprocedure as signature
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'wallet_has_pin',
        'wallet_set_pin',
        'wallet_change_pin',
        'wallet_reset_pin_with_recovery',
        'wallet_submit_deposit',
        'wallet_request_withdrawal',
        'wallet_my_summary',
        'wallet_my_balances',
        'wallet_my_total_cents',
        'wallet_admin_review_deposit',
        'wallet_admin_process_withdrawal',
        'wallet_admin_adjust_balance',
        'wallet_admin_reverse_deposit',
        'wallet_purchase'
      )
  loop
    execute format('revoke all privileges on function %s from public, anon, authenticated', item.signature);
  end loop;
end;
$$;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'wallet_deposit_addresses',
    'wallet_deposit_requests',
    'wallet_withdrawal_requests',
    'wallet_ledger',
    'wallet_pin_credentials',
    'wallet_asset_rates',
    'orders',
    'order_items'
  ]
  loop
    if to_regclass('public.' || table_name) is not null then
      execute format('revoke all privileges on table public.%I from public, anon, authenticated', table_name);
    end if;
  end loop;
end;
$$;

-- A private migration marker makes the one-time catalog hiding step safe to rerun.
create table if not exists public.kardmarket_migrations (
  migration_key text primary key,
  applied_at timestamptz not null default now()
);
revoke all privileges on table public.kardmarket_migrations from public, anon, authenticated;

do $$
begin
  if not exists (
    select 1 from public.kardmarket_migrations
    where migration_key = 'retire_wallet_features_v1'
  ) then
    -- Hide all old listings once, so previous unreviewed stock cannot remain public.
    update public.products set is_active = false;
    insert into public.kardmarket_migrations (migration_key)
    values ('retire_wallet_features_v1');
  end if;
end;
$$;

commit;

-- Existing wallet/order records are retained for accounting/audit. Keep a secure export.
-- Do not restore the old wallet RPCs until a reviewed payment provider
-- integration has replaced them.