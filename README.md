# KARDMARKET — Digital-goods store

A Telegram-authenticated digital-goods storefront with Supabase product management, a verified crypto top-up flow, a USD-cent account ledger, encrypted gift-card inventory and immediate digital delivery.

## Included

- Responsive catalog of legitimate digital gift cards and digital goods.
- Telegram OpenID Connect sign-in through Supabase.
- Customer account with available USD balance, top-up history, purchase history and product enquiry history.
- BTC, LTC and XMR top-ups through NOWPayments.
- Signed IPN verification and independent payment-status lookup before a top-up is credited.
- Immutable account ledger; browser clients cannot directly add or edit balances.
- Atomic checkout: database verifies product price, balance and stock, debits the ledger and allocates inventory in one transaction.
- Encrypted gift-card code storage and buyer-only code reveal after checkout.
- Admin panel for product listings, incoming enquiries, encrypted code stock, and read-only customer balance/top-up/order activity.
- Row Level Security. Only explicitly approved administrators can change product listings or review customer-wide information.

## Important scope

Only list authentic products and gift-card codes that the store is authorized to distribute. The site does not support customer withdrawals in this release. The admin panel does not offer manual balance edits. The new wallet starts with a zero balance; old wallet ledger balances are **not** automatically transferred. Reconcile historical payments and liabilities separately before deciding whether any customer should receive a credit in the new ledger.

Payment processing depends on an active NOWPayments merchant account, valid API/IPN credentials and provider approval for the products and stored-balance model. Confirm the legal, tax, consumer-protection and data-protection requirements that apply to the business.

## 1. Supabase database setup

Run these files in the Supabase Dashboard → SQL Editor, in this order:

1. supabase/schema.sql
2. supabase/product_inquiries.sql
3. supabase/wallet_and_inventory.sql

For an existing project that previously used the retired wallet schema, first export financial/order history for reconciliation, then run:

1. supabase/retire_wallet_features.sql
2. supabase/product_inquiries.sql
3. supabase/wallet_and_inventory.sql

The retirement migration revokes browser access to the old wallet functions/tables and hides existing listings once. It preserves historical records. The new wallet uses separate tables (account_ledger, wallet_topups, digital_orders) and does not trust, reuse or import the legacy customer-entered deposit claims.

Do not run the old crypto_wallet.sql, wallet_per_asset.sql or storefront_cart.sql setup scripts; they are deprecated.

## 2. Configure the storefront

1. In Supabase Project Settings → API, copy the project URL and publishable key.
2. Add them to assets/js/config.js as SUPABASE_URL and SUPABASE_ANON_KEY.
3. Set SUPPORT_TELEGRAM to the username that receives general customer enquiries, without the @.

Never put a Supabase secret/service-role key, Telegram client secret, payment API key, IPN secret or gift-card encryption key in browser code, HTML or GitHub.

## 3. Configure Telegram OpenID Connect

1. In @BotFather, configure Telegram Login / OpenID Connect and register the website origin and Supabase callback URL.
2. In Supabase Authentication → Sign In / Providers → Custom OAuth Providers, add an OIDC provider with identifier custom:telegram, issuer https://oauth.telegram.org, scopes openid profile, and the Telegram Client ID and Client Secret.
3. Enable optional email if the provider configuration requires it; Telegram's openid profile scope does not provide an email address.
4. In Supabase Authentication → URL Configuration, set the Site URL and allow-list the storefront origin, /account.html and /admin.html.

Use HTTPS for hosted testing. Never put the Telegram Client Secret in frontend files.

## 4. Grant administrator access

1. Sign in once at /admin.html with the Telegram account that should manage the store.
2. In Supabase Authentication → Users, copy that user's UUID.
3. Run in SQL Editor:

    insert into public.admin_users (user_id)
    values ('PASTE-YOUR-SUPABASE-USER-UUID-HERE')
    on conflict (user_id) do nothing;

4. Sign out and sign back in at /admin.html.

The admin page checks public.is_admin(), and database Row Level Security separately protects product writes. Hiding the admin page in the browser is not the security control.

## 5. Configure NOWPayments

Use a NOWPayments merchant account that has been approved for the store's products and operating model. In its dashboard:

1. Add and confirm the merchant receiving wallet.
2. Create an API key.
3. Create an IPN Secret key and keep it private.
4. Set USD as the store's base currency.
5. Check the provider's currency availability and minimum amount settings for BTC, LTC and XMR.

Configure these Supabase Edge Function secrets in Dashboard → Edge Functions → Secrets:

- NOWPAYMENTS_API_KEY
- NOWPAYMENTS_IPN_SECRET
- GIFT_CARD_ENCRYPTION_KEY
- GIFT_CARD_FINGERPRINT_KEY

Generate two separate 32-byte gift-card keys locally:

    openssl rand -base64 32
    openssl rand -base64 32

Paste the first output as GIFT_CARD_ENCRYPTION_KEY and the second as GIFT_CARD_FINGERPRINT_KEY. Do not reuse either key for another purpose. Back them up securely. Losing the encryption key means previously stored gift-card codes cannot be decrypted.

Supabase provides SUPABASE_URL, SUPABASE_PUBLISHABLE_KEYS and SUPABASE_SECRET_KEYS to Edge Functions. The functions support the legacy SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY variables as a fallback. A secret/service-role key must never be used in browser code.

The IPN callback endpoint is:

    https://YOUR_PROJECT_REF.supabase.co/functions/v1/nowpayments-ipn

Deploy the Edge Functions from the repository root using Supabase CLI:

    supabase functions deploy create-topup
    supabase functions deploy nowpayments-ipn --no-verify-jwt
    supabase functions deploy admin-inventory
    supabase functions deploy reveal-order-codes

nowpayments-ipn is public because the provider must be able to call it. It verifies the x-nowpayments-sig HMAC-SHA-512 signature, retrieves the payment again using the private API key, and only credits a matching finished payment with the expected order ID, USD amount and cryptocurrency. Pending, partially paid, failed and expired payments do not credit a balance. Repeated notifications cannot credit the same top-up twice.

The current top-up limits are $10 minimum and $1,000 maximum, with at most four active top-up requests in 15 minutes per account. Change the database function and create-topup Edge Function together if those limits need to change.

## 6. Add gift-card codes to stock

1. Open /admin.html and sign in as an approved administrator.
2. Add the product listing in Product Inventory.
3. Open Gift-card code stock.
4. Select the matching product.
5. Paste one authorized, unused code per line (up to 100 per batch).
6. Click Encrypt and add stock.

The admin Edge Function verifies the administrator, encrypts each code with AES-GCM before storing it, and records which administrator uploaded it. The stock list shows counts only, not plaintext codes. Duplicate codes for the same product are skipped.

Do not upload stolen, already redeemed, expired or unauthorized codes. Gift-card codes are bearer credentials and should be treated like passwords.

## 7. Customer checkout and delivery

1. A customer signs in with Telegram and opens Account.
2. They choose a USD top-up amount and BTC, LTC or XMR.
3. The site creates a unique NOWPayments payment. It shows the exact crypto amount and address and lets the customer reopen pending payment details from top-up history.
4. After a signed provider notification and independent payment lookup confirm finished, the backend appends one credit to the immutable ledger.
5. The customer buys an in-stock product using their account balance.
6. A single database transaction checks the current product price, sufficient balance and available code inventory, writes a debit, allocates the exact number of codes and records the order.
7. The codes are shown immediately after purchase. The customer can reveal them again from Account → Your digital orders. Only the account that owns the delivered order can reveal its codes.

A purchase is not marked as successfully delivered unless the transaction allocates the required inventory codes. If the code reveal endpoint is temporarily unavailable after checkout, the order remains available in the customer's account for a retry.

## 8. Deploy the website

The frontend is static and can be served by GitHub Pages, Cloudflare Pages or another static host. Supabase provides authentication, the database and Edge Functions. Use a custom domain and HTTPS for production.

For local preview:

    python3 -m http.server 8000

Open http://localhost:8000. Add the local origin to the Supabase and Telegram redirect allow-lists only when you need to test OAuth locally.

## 9. Testing checklist before live sales

- Use the provider's test/sandbox environment where available and verify one payment for each enabled cryptocurrency.
- Confirm invalid signatures, mismatched amounts, mismatched currencies, partial payments and expired payments do not credit balances.
- Send the same valid IPN more than once and confirm the ledger receives only one credit.
- Attempt to call admin inventory functions as a normal customer and confirm they are rejected.
- Attempt to reveal another account's order ID and confirm it is rejected.
- Buy a product with two concurrent browser sessions when only one code remains; only one order should succeed.
- Confirm an insufficient-balance purchase does not allocate inventory or create a debit.
- Confirm all production inventory is authentic, unused and assigned to the correct product.

There are no customer withdrawals or general-purpose admin balance adjustments in this release. Refunds, chargebacks, provider reversals and manual ledger corrections require a separate audited workflow before those operations are offered.

## References

- Telegram Login: https://core.telegram.org/bots/telegram-login
- Supabase custom OAuth/OIDC: https://supabase.com/docs/guides/auth/custom-oauth-providers
- Supabase Row Level Security: https://supabase.com/docs/guides/database/postgres/row-level-security
- Supabase Edge Function secrets: https://supabase.com/docs/guides/functions/secrets
- NOWPayments API: https://nowpayments.io/api
- NOWPayments IPN setup: https://nowpayments.zendesk.com/hc/en-us/articles/21395546303389-IPN-and-how-to-setup
