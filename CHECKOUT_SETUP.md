# Checkout and payment status

The stored-balance checkout described in older versions of this project has been retired.

The current KARDMARKET build is a legitimate digital-goods catalog with Telegram authentication and admin product management. It does not:
- take payment,
- maintain customer balances,
- accept cryptocurrency deposits,
- process cryptocurrency withdrawals,
- debit a wallet,
- deliver gift-card codes automatically.

The product "Enquire" link contacts the configured support account. It is not a payment or order confirmation.

## Existing Supabase projects

Before deploying this version, run \`supabase/retire_wallet_features.sql\` in the Supabase SQL Editor. It revokes browser access to old wallet and order functions/tables and hides every existing product until it has been reviewed. Existing wallet/order rows are preserved and should be retained for accounting and reconciliation.

Do not run the old wallet/cart setup scripts. They are marked deprecated.

## Adding payment in a future release

Choose a payment provider that supports your business and jurisdictions. Payment must be created and verified server-side. A customer-entered amount, transaction hash, screenshot or browser response is never proof of payment. A signed provider webhook should be authenticated, idempotent and checked against the expected order, amount, currency and final payment state before an order is marked paid. Keep private keys and provider secrets on the server, never in frontend code.

A stored customer balance, custody, conversion or payout feature requires a separate security and compliance review and must not be reintroduced by restoring the old SQL functions.