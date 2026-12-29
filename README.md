# KARDMARKET — Gift Card Storefront

A clean, static storefront plus a protected product-management panel. It is designed for Cloudflare Pages, GitHub, Supabase and Telegram OpenID Connect.

## Included

- Responsive storefront with product catalog, brand filters, language selector (English, Spanish, Brazilian Portuguese, French and German), and currency display (USD, EUR, GBP, CAD, AUD and BRL).
- Product management page at `/admin.html`.
- Telegram sign-in through Supabase custom OIDC provider (`custom:telegram`). No email address or website password is required for this sign-in flow.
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

## 2. Configure Telegram sign-in

Telegram Login uses OpenID Connect. A Telegram username by itself is not authentication; users must authorize the login with Telegram.

1. Open Telegram and create/select a bot with **@BotFather**.
2. In BotFather, open the bot's **Login Widget** settings and register your site origins, for example:
   - `https://kardmarket.shop`
   - `https://www.kardmarket.shop` (only if you use it)
   - Your Cloudflare Pages preview/production hostname, such as `https://YOUR-PROJECT.pages.dev`
3. Copy the Telegram **Client ID** and **Client Secret** from BotFather. Treat the secret as private.
4. In Supabase, open **Authentication → Sign In / Providers → Custom OAuth Providers** (the exact menu label may differ slightly by dashboard version) and add a provider:
   - Configuration: **OIDC / auto-discovery**
   - Identifier: `custom:telegram`
   - Display name: `Telegram`
   - Issuer URL: `https://oauth.telegram.org`
   - Client ID: the value from BotFather
   - Client Secret: the value from BotFather
   - Scopes: `openid profile`
   - Enable **Email optional** (Telegram profile sign-in does not require an email address)
5. Save the provider. Supabase displays a callback URL for the new provider. Copy that exact callback URL and add it to the allowed URLs / redirect URIs for the Telegram Login app in BotFather. Do not guess or manually construct this callback URL.
6. In Supabase **Authentication → URL Configuration**, set your Site URL to your primary production URL and add the exact production and Pages preview URLs to the redirect allow list. For example:
   - `https://kardmarket.shop/**`
   - `https://YOUR-PROJECT.pages.dev/**`

The frontend signs in with provider ID `custom:telegram` using Supabase's PKCE flow.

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

The customer account page is available at `/account.html`. The home-page navigation includes an Account link. It uses the same Supabase custom OIDC provider configured above:

- Provider identifier: `custom:telegram`
- Scopes: `openid profile`
- Redirect destination: `https://YOUR-DOMAIN/account.html`

Add the exact account page URL pattern to Supabase **Authentication → URL Configuration → Redirect URLs**, for example `https://kardmarket.shop/**` and your Pages preview URL pattern. The Supabase OAuth callback URL must also be registered in Telegram's Login settings, as described in section 2.

The account page displays the Telegram profile claims returned by Supabase and provides sign-out. It does not ask users for their Telegram password or verification code. Telegram's stable account identifier is used by the OIDC identity flow; a Telegram username by itself is not proof of account ownership.

## 8. Customer balances and crypto custody are not enabled

This project intentionally does not hold customer funds, create crypto deposit addresses, issue withdrawable balances, or send cryptocurrency payouts. A database balance column or browser-side PIN would not make such a system secure. A service that controls hosted wallets or accepts and transmits customer cryptocurrency may have money-transmission, AML/KYC, licensing, safeguarding and reporting obligations depending on its exact business model and locations.

Before considering balances, deposits or withdrawals, choose an appropriately authorized custody/payment provider and obtain qualified compliance advice. Keep assets and private keys under the provider's custody; your site should only display provider-confirmed account information and transaction states through authenticated server-side integrations. Use transaction-specific checkout rather than stored balances if you only need to accept payment for gift cards.

Do not use a permanent recovery string as an everyday login. If account recovery is later added, use a high-entropy, single-use recovery code stored only as a secure hash, revoke existing sessions after recovery, and notify the account owner. A transaction PIN should only be an additional confirmation step, verified server-side with strong rate limits and lockouts; it must never replace Telegram authentication.

## Official setup references

- Telegram Login / OIDC: <https://core.telegram.org/bots/telegram-login>
- Supabase custom OAuth/OIDC providers: <https://supabase.com/docs/guides/auth/custom-oauth-providers>
- Supabase Row Level Security: <https://supabase.com/docs/guides/database/postgres/row-level-security>
- Cloudflare Pages Git integration: <https://developers.cloudflare.com/pages/configuration/git-integration/>
