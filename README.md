# KARDMARKET — Gift Card Storefront

A clean, static storefront plus a protected product-management panel. It is designed for Cloudflare Pages, GitHub, Supabase and Telegram OpenID Connect.

## Included

- Responsive storefront with product catalog, brand filters, language selector (English, Spanish, Brazilian Portuguese, French and German), and currency display (USD, EUR, GBP, CAD, AUD and BRL).
- Product management page at `/admin.html`.
- Telegram sign-in through Supabase custom OIDC provider (`custom:telegram`). No email address or website password is required for this sign-in flow.
- Full-screen sign-in gate on the storefront: visitors must authorize with Telegram before viewing the shop. First-time authorization creates the account automatically.
- Authenticated-only product catalog reads enforced by Supabase RLS, not only by the visual gate.
- Supabase Row Level Security policies. Only user IDs explicitly placed in `public.admin_users` can add, edit, hide or delete listings.
- Demo Roblox gift-card listings to show the layout. Replace these with inventory you are authorized to distribute before launching.

## Important limitations

This project is a storefront/catalog and admin product editor. It does **not** process payments, deliver gift-card codes, manage customer orders, or verify inventory. The product action opens a Telegram support conversation when you configure your support username. Do not collect payment until you have a compliant payment provider, written inventory/distribution rights, clear refund terms and a tested fulfilment process.

The displayed non-USD currencies use indicative sample rates in `assets/js/storefront.js`; they are not live exchange rates. The database stores prices in USD.

## 1. Create a Supabase project

1. Create a project at <https://supabase.com/dashboard>.
2. Open **SQL Editor** and run the entire file `supabase/schema.sql`.
3. In **Project Settings → API**, copy the Project URL and the public anon/publishable key. Never use a `service_role` or secret key in browser code.
4. Open `assets/js/config.js` and replace:
   - `SUPABASE_URL` with your project URL.
   - `SUPABASE_ANON_KEY` with the public anon/publishable key.
   - `SUPPORT_TELEGRAM` with your support Telegram username, without `@`.

The public anon/publishable key is expected in frontend code; database permissions are enforced by RLS. A Supabase service-role/secret key must never be placed in this repository.

## 2. Configure Telegram sign-in (OIDC)

This project uses Telegram's official OpenID Connect flow through Supabase Auth. It does not ask users for a Telegram password, verification code, email address, or a separate KARDMARKET password. Users must approve the login on Telegram. A Telegram username alone is not used as proof of identity.

### A. Configure the Telegram bot in @BotFather

1. Open the BotFather mini app in Telegram and select the bot you created.
2. Open **Login Widget**. If Telegram offers **Switch to OpenID Connect Login**, select it.
3. In the allowed URL / redirect URI settings, register both:
   - The exact website origin, for example `https://kardmarket.shop`.
   - The Supabase Auth callback URL copied in section B below, for example `https://YOUR_PROJECT_REF.supabase.co/auth/v1/callback`.
4. If you also use `www` or a Cloudflare Pages preview hostname, register each additional origin you actually use.
5. Copy the Telegram **Client ID** and **Client Secret**. Keep the secret private. The Bot API token shown when creating the bot is a different credential and is not used by this website's OIDC flow.

Telegram requires both the website origins and the specific redirect URI to be pre-registered. See <https://core.telegram.org/bots/telegram-login>.

### B. Create the Supabase custom OIDC provider

1. Open your Supabase project and go to **Authentication → Sign In / Providers → Custom OAuth Providers** (the dashboard label can vary slightly).
2. Choose **New Provider → Auto-discovery (OIDC)**.
3. Enter these values:

   | Field | Value |
   |---|---|
   | Identifier | `custom:telegram` |
   | Display name | `Telegram` |
   | Issuer URL | `https://oauth.telegram.org` |
   | Scopes | `openid profile` |
   | Client ID | The Client ID from @BotFather |
   | Client Secret | The Client Secret from @BotFather |
   | Email optional | **Enabled / true** |

4. Save and enable the provider.
5. Copy the **exact Callback URL** Supabase displays and add it as a redirect URI in the Telegram Login Widget settings in @BotFather (see section A). Do not put the callback URL in the website's `redirectTo` field; Supabase handles that callback itself.

**Email optional must be enabled.** Telegram does not provide an email address in its standard `openid profile` scopes. If the provider requires email, new users cannot be created. Supabase documents this setting as `email_optional: true` for custom providers: <https://supabase.com/docs/guides/auth/custom-oauth-providers>.

### C. Set Supabase website redirect URLs

1. In Supabase, open **Authentication → URL Configuration**.
2. Set **Site URL** to your production website, such as `https://kardmarket.shop`.
3. Add these exact URLs to the redirect allow list:
   - `https://kardmarket.shop/account.html`
   - `https://kardmarket.shop/admin.html`
4. If using `www` or a `*.pages.dev` preview site, add the exact account/admin URLs for those hosts too.

The Site URL / redirect allow list is where Supabase sends the browser after it finishes the Telegram callback. These URLs are distinct from the Supabase Auth callback URI registered with Telegram.

### D. Configure the public Supabase client in the website

Open `assets/js/config.js` and replace only:

- `SUPABASE_URL` with the Supabase Project URL.
- `SUPABASE_ANON_KEY` with the public anon key or publishable key from **Project Settings → API**.
- `SUPPORT_TELEGRAM` with your support Telegram username, without `@`.

The `SUPABASE_ANON_KEY` value is public by design. Never put the Telegram Client Secret, Supabase service-role key, or Supabase secret key in this file or in GitHub.

### E. Test first-time sign-up and later sign-in

1. Deploy the site over HTTPS; do not test OAuth by opening the HTML file with `file://`.
2. Open `https://YOUR-DOMAIN/account.html`.
3. Click **Continue with Telegram** and approve the request on Telegram.
4. Telegram returns to Supabase's callback, then Supabase sends the browser back to `/account.html`.
5. On first successful authorization, Supabase creates the user automatically. On later authorizations, the stable Telegram OIDC subject (`sub`) resolves to the same Supabase user.
6. Check **Supabase → Authentication → Users** to confirm the account exists. The account's Supabase UUID is the value used for admin authorization; Telegram's username can change and is only display information.

The front end calls `signInWithOAuth({ provider: 'custom:telegram' })` and uses PKCE. Supabase handles the OIDC token validation and callback exchange. See <https://supabase.com/docs/guides/auth/custom-oauth-providers> and <https://core.telegram.org/bots/telegram-login>.

### Troubleshooting

| Error / symptom | What to check |
|---|---|
| `provider_disabled` or provider not found | The Supabase custom provider identifier must be exactly `custom:telegram`, and it must be enabled. |
| Email is required / no email returned | Set **Email optional** / `email_optional` to `true` on the custom provider. Do not request an `email` scope. |
| `redirect_uri` mismatch / URL not allowed | Add the exact Supabase callback URL to the Telegram Login Widget's redirect URI list. Copy it from the Supabase provider form. |
| Supabase says redirect URL is not allowed | Add the exact website page (`/account.html` or `/admin.html`) to Supabase **Authentication → URL Configuration**. |
| Invalid client / unauthorized | Re-check the Telegram Client ID and Client Secret in Supabase, and make sure the issuer is `https://oauth.telegram.org`. |
| Setup needed on the page | Check that `assets/js/config.js` contains the correct Supabase Project URL and public anon/publishable key, then redeploy. |
| Login works but admin panel denies access | Add the signed-in user's Supabase UUID to `public.admin_users` using the SQL instructions in section 3. |

If sign-in still fails, capture the exact on-screen error and the browser console error. Redact Client Secrets, access tokens, authorization codes, and API keys before sharing screenshots or logs.

## 3. Make your Telegram account an admin

1. Deploy the site and open `https://YOUR-DOMAIN/admin.html`.
2. Click **Continue with Telegram** and authorize with the Telegram account you will use as the store owner.
3. In Supabase, open **Authentication → Users** and find the user created by that sign-in.
4. Copy that user's UUID.
5. Return to **SQL Editor** and run this query, replacing the placeholder with your UUID:

```sql
insert into public.admin_users (user_id)
values ('PASTE-YOUR-SUPABASE-USER-UUID-HERE')
on conflict (user_id) do nothing;
```

6. Return to `/admin.html` and sign in again. The catalog editor should now appear.

Do not create an admin-management button in the public site. Admin membership is granted only through the Supabase SQL Editor or a trusted server-side process.

## 4. Deploy on Cloudflare Pages using GitHub

1. Create a new, empty GitHub repository for this clean project.
2. Upload the **contents** of this folder to the repository root (so `index.html` is at the root, not nested inside another folder).
3. In Cloudflare Dashboard, open **Workers & Pages → Create → Pages → Connect to Git**.
4. Choose the GitHub repository.
5. Use these build settings:
   - Framework preset: **None**
   - Build command: leave blank
   - Build output directory: `.`
   - Root directory: `/` or leave the default
6. Deploy. Cloudflare gives you a `pages.dev` URL.
7. Add your custom domain in the Pages project's **Custom domains** tab and follow the DNS prompts.
8. Add that final domain to Telegram's allowed URLs and Supabase's redirect allow list as described above.

## 5. Manage products

Open `/admin.html` and sign in with the Telegram account granted admin status. You can:

- Add a gift card listing.
- Edit name, brand/category, denomination, USD listing price, region and description.
- Set an optional HTTPS image URL and badge.
- Mark an item available, low stock or out of stock.
- Show/hide a listing and mark it featured.
- Change its display order or delete it.

The public storefront only displays active listings. Admins can see active and hidden listings.

## 6. Edit the site

Edit the HTML, CSS or JavaScript files in your GitHub repository. Every commit to the production branch triggers a Cloudflare Pages deployment. Product listings themselves are changed in the admin panel and stored in Supabase, so you do not need to edit HTML to change inventory.

## Local preview

For a quick local preview, open `index.html` in a browser. For module imports, OAuth redirects and Supabase testing, use a local static server instead of `file://`, for example:

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>. Add this origin to Supabase redirect URLs and Telegram allowed URLs only if you intend to test Telegram login locally.

## Security notes

- Never commit Telegram Client Secrets, Supabase service-role/secret keys, wallet private keys or payment credentials.
- The Supabase anon/publishable key is public by design. RLS is what protects the database.
- The admin table is not readable or writable by browser users. An `is_admin()` security-definer function is used only for policy checks.
- Review every product listing and local legal requirements before accepting orders.
- This template is not affiliated with Roblox, Microsoft, Sony, Valve, Nintendo or other card brands. Trademarks belong to their owners.


## 7. Customer Telegram accounts

The customer account page is `/account.html`. It uses the same `custom:telegram` OIDC provider described in section 2. The storefront homepage is gated until the user has a valid Supabase session. Existing projects must run `supabase/require_authenticated_catalog.sql` to disallow anonymous product reads; this migration preserves all products. It displays the Telegram profile claims returned by Supabase and provides sign-out. The Telegram `sub` claim is the stable account identifier; the public username is display information and may change.

## 8. Customer balances and crypto custody are not enabled

This project intentionally does not hold customer funds, create crypto deposit addresses, issue withdrawable balances, or send cryptocurrency payouts. A database balance column or browser-side PIN would not make such a system secure. A service that controls hosted wallets or accepts and transmits customer cryptocurrency may have money-transmission, AML/KYC, licensing, safeguarding and reporting obligations depending on its exact business model and locations.

Before considering balances, deposits or withdrawals, choose an appropriately authorized custody/payment provider and obtain qualified compliance advice. Keep assets and private keys under the provider's custody; your site should only display provider-confirmed account information and transaction states through authenticated server-side integrations. Use transaction-specific checkout rather than stored balances if you only need to accept payment for gift cards.

Do not use a permanent recovery string as an everyday login. If account recovery is later added, use a high-entropy, single-use recovery code stored only as a secure hash, revoke existing sessions after recovery, and notify the account owner. A transaction PIN should only be an additional confirmation step, verified server-side with strong rate limits and lockouts; it must never replace Telegram authentication.

## Official setup references

- Telegram Login / OIDC: <https://core.telegram.org/bots/telegram-login>
- Supabase custom OAuth/OIDC providers: <https://supabase.com/docs/guides/auth/custom-oauth-providers>
- Supabase Row Level Security: <https://supabase.com/docs/guides/database/postgres/row-level-security>
- Cloudflare Pages Git integration: <https://developers.cloudflare.com/pages/configuration/git-integration/>
