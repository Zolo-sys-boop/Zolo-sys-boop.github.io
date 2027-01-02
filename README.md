# KARDMARKET — Digital-goods catalog

A static catalog with Telegram sign-in and a protected Supabase product-management panel.

## Included

- Responsive public catalog of legitimate digital gift cards and digital goods.
- Telegram OpenID Connect sign-in through Supabase.
- Customer profile, USD-cent balance ledger, verified crypto top-ups and purchase history.
- Encrypted gift-card stock management and immediate post-purchase delivery.
- Admin panel at `/admin.html` for adding, editing, hiding, featuring and deleting listings.
- Supabase Row Level Security. Only user IDs in `public.admin_users` can write product listings.
- Product enquiry forms saved to Supabase, with customer-side status history and an admin inbox for status updates and replies.

## Important scope

This build is a catalog and product-enquiry site. It does **not** accept cryptocurrency or card payments, hold customer balances, credit deposits, process withdrawals, deliver codes, or automatically fulfil orders. Product enquiry is not a completed purchase.

Only list authentic products you are authorized to distribute. Do not publish demo inventory until it has been verified and you have a real fulfilment process. Before accepting payment, integrate a reputable provider using server-side payment intents/webhooks and confirm the legal, tax, consumer-protection and data-protection requirements for your business.

The former wallet implementation is retired. The old SQL files are intentionally deprecated. For an existing Supabase project, run `supabase/retire_wallet_features.sql` to revoke browser access to legacy wallet RPCs and tables. It retains existing records; export and reconcile those records before any future data cleanup.

## 1. Configure Supabase

1. Create a Supabase project.
2. Open **SQL Editor** and run `supabase/schema.sql`.
3. Run `supabase/product_inquiries.sql` to install the customer enquiry table, policies and submission function.
4. In **Project Settings → API**, copy the project URL and public anon/publishable key.
5. Add them to `assets/js/config.js`:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
6. Set `SUPPORT_TELEGRAM` to the username that receives general support messages (without `@`).

Never put a Supabase service-role/secret key, Telegram client secret, private key or wallet seed phrase in browser code or GitHub.

## 2. Configure Telegram OpenID Connect

1. In @BotFather, configure the Telegram Login / OpenID Connect application and register your website origin and Supabase callback URL.
2. In Supabase, go to **Authentication → Sign In / Providers → Custom OAuth Providers**.
3. Add an OIDC provider with identifier `custom:telegram`, issuer `https://oauth.telegram.org`, scopes `openid profile`, and the Telegram Client ID and Client Secret.
4. Enable optional email if the provider configuration requires it; Telegram's profile scope does not provide an email.
5. In Supabase **Authentication → URL Configuration**, set the site URL and allow-list `/account.html`, `/admin.html`, and the storefront origin.

Use HTTPS for hosted testing. Never expose the Telegram Client Secret.

## 3. Grant administrator access

1. Sign in once at `/admin.html` with the Telegram account that should own the store.
2. In Supabase **Authentication → Users**, copy that user's UUID.
3. In SQL Editor, run:

```sql
insert into public.admin_users (user_id)
values ('PASTE-YOUR-SUPABASE-USER-UUID-HERE')
on conflict (user_id) do nothing;
```

4. Sign out and sign back in at `/admin.html`.

The admin panel checks `public.is_admin()`. Product writes are also protected by RLS, so hiding the admin page in the browser is not the security control.

## 4. Existing Supabase projects

Run `supabase/retire_wallet_features.sql` in the SQL Editor before deploying this catalog-only frontend. This revokes browser execution of legacy wallet RPCs and direct browser access to wallet/order tables, and hides all existing listings once until you review and explicitly republish them. The migration is safe to rerun and preserves historical rows. Keep a secure export for accounting and do not delete records that may be subject to reconciliation or retention requirements.

After the wallet retirement migration, run `supabase/product_inquiries.sql` and `supabase/wallet_and_inventory.sql`. The latter creates a new, ledger-based wallet system and code-stock workflow; it does not restore the old customer-controlled deposit or withdrawal functions.

Do not run the former `crypto_wallet.sql`, `wallet_per_asset.sql`, or `storefront_cart.sql` files; they are deprecated.

## 5. Manage the catalog

Open `/admin.html` and sign in as an approved administrator.

- Add/edit legitimate product names, brands/categories, denominations, USD listing prices, regions and descriptions.
- Add an optional HTTPS image URL.
- Mark listings available, low stock or out of stock.
- Hide a listing until inventory and distribution rights are confirmed.
- Feature, reorder or delete listings.

The sample Roblox rows in `schema.sql` are inserted as hidden examples and are not automatically published. Remove or replace them with verified inventory.

## 6. Deploy

The site is static. GitHub Pages, Cloudflare Pages or another static host can serve the HTML/CSS/JavaScript. Supabase handles identity and catalog data. A custom domain and HTTPS are recommended.

For local preview:

```bash
python3 -m http.server 8000
```

Open `http://localhost:8000`. Configure the local origin in the Supabase and Telegram redirect allow-lists only if testing OAuth locally.

## 7. Payment integration later

This repository intentionally has no payment implementation. To accept payment in a future version, use a legitimate payment provider and a server-side integration. The browser must never be allowed to choose a credited amount or mark an invoice paid. A provider webhook must be authenticated and idempotent, and the server must confirm currency, amount, destination/merchant account, transaction status and order reference before updating an order. Do not restore the old customer balance or withdrawal endpoints as a shortcut.

## References

- Telegram Login: https://core.telegram.org/bots/telegram-login
- Supabase custom OAuth/OIDC: https://supabase.com/docs/guides/auth/custom-oauth-providers
- Supabase Row Level Security: https://supabase.com/docs/guides/database/postgres/row-level-security


## 8. Wallet and gift-card delivery

### NOWPayments setup

Create an approved NOWPayments merchant account and create an API key and IPN Secret in its dashboard. Confirm NOWPayments has approved the business model and the gift-card products you intend to sell.

Configure these Supabase Edge Function secrets. Do not put them in frontend JavaScript, GitHub, or chat:

- \`NOWPAYMENTS_API_KEY\`
- \`NOWPAYMENTS_IPN_SECRET\`
- \`GIFT_CARD_ENCRYPTION_KEY\` — base64-encoded 32 random bytes
- \`GIFT_CARD_FINGERPRINT_KEY\` — base64-encoded 32 different random bytes

Generate the two gift-card keys locally using:
\`\`\`bash
openssl rand -base64 32
openssl rand -base64 32
\`\`\`

In Supabase Dashboard → Edge Functions → Secrets, save each value. Supabase provides the project URL, anon key and service role key to Edge Functions; the service role key must never appear in browser code.

Set the NOWPayments IPN callback URL to:
\`https://YOUR_PROJECT_REF.supabase.co/functions/v1/nowpayments-ipn\`

Deploy the Edge Functions from the repository root with Supabase CLI:
\`\`\`bash
supabase functions deploy create-topup
supabase functions deploy nowpayments-ipn --no-verify-jwt
supabase functions deploy admin-inventory
supabase functions deploy reveal-order-codes
\`\`

The IPN endpoint is public by design because NOWPayments calls it. It verifies the \`x-nowpayments-sig\` HMAC-SHA-512 signature, then re-queries NOWPayments and credits only a matching \`finished\` payment. Pending, partial, expired and failed payments do not credit a balance.

### Add gift-card inventory

1. Open \`/admin.html\` as an approved administrator.
2. Add a product listing.
3. In **Gift-card code stock**, select that product.
4. Paste one authorized code per line (up to 100 per batch) and click **Encrypt and add stock**.
5. The browser sends the codes only to the admin Edge Function. They are encrypted with AES-GCM before being stored. The admin panel displays counts, not the plaintext codes.

### Customer purchase

1. Customers top up their USD balance from Account using BTC, LTC or XMR.
2. The provider callback is signature-checked and the payment is re-queried before the ledger is credited.
3. Customers click **Buy with balance** on an in-stock listing.
4. A database transaction verifies the product price, balance and available inventory, debits the ledger and allocates the gift-card code atomically.
5. The purchased code appears immediately. The buyer can retrieve it again from Account → Your digital orders.

Gift-card codes are sensitive bearer credentials. Do not paste stolen, already redeemed, or unauthorized codes into stock. Do not share a buyer's order or code with another customer. Keep encryption secrets backed up securely; losing the encryption key makes stored codes unrecoverable.

There are no customer withdrawals in this release. Admins cannot directly edit ledger rows, and the ledger is immutable. Refunds and manual adjustments need separate audited server-side workflows before use.
