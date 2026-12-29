# KARDMARKET Telegram login — quick setup and test

This project uses Telegram's official OpenID Connect flow through Supabase Auth. It does not use Telegram username-only authentication and never asks for Telegram passwords or verification codes.

## Required Supabase provider values

Create **Authentication → Sign In / Providers → Custom OAuth Providers → New Provider → Auto-discovery (OIDC)**:

- Identifier: `custom:telegram`
- Display name: `Telegram`
- Issuer: `https://oauth.telegram.org`
- Scopes: `openid profile`
- Client ID / Client Secret: from the bot's Login Widget in @BotFather
- **Email optional: enabled (`true`)**

Email optional is required because Telegram does not return an email address with `openid profile`.

## Telegram allowed URLs

In @BotFather → select the bot → Login Widget, register:

1. Your website origin, such as `https://kardmarket.shop`.
2. The exact Supabase callback URI displayed in the Supabase custom provider form, such as `https://PROJECT_REF.supabase.co/auth/v1/callback`.
3. Any additional production or preview origins that you actually use.

Do not invent the callback address. Copy it from Supabase.

## Supabase URL configuration

In Authentication → URL Configuration:

- Site URL: `https://kardmarket.shop`
- Redirect allow list: `https://kardmarket.shop/`, `https://kardmarket.shop/index.html`, `https://kardmarket.shop/account.html`, and `https://kardmarket.shop/admin.html`.
- Add matching URLs for `www` or Pages preview hosts only when used. The storefront sign-in gate returns users to the exact homepage URL where they started.

## Frontend configuration

In `assets/js/config.js`, set the Supabase Project URL and the public anon/publishable key. Never add the Telegram Client Secret or a Supabase service-role/secret key to frontend files or GitHub.

## Storefront sign-in requirement

The homepage (`/` or `/index.html`) is covered by a full-screen Telegram sign-in gate. Visitors must authenticate before the storefront is revealed. New visitors are automatically registered by Supabase on their first successful Telegram authorization; returning visitors are signed into the same Supabase user. `/account.html` remains publicly reachable as the sign-in/account page, and `/admin.html` separately checks the admin allow-list.

The gate is a user-interface requirement, not a substitute for database access control. The catalog's RLS policy must also be changed so anonymous users cannot query product rows. For an existing Supabase project, run `supabase/require_authenticated_catalog.sql` in the SQL Editor. The main `supabase/schema.sql` contains the same policy for a new installation. This migration does not delete or rewrite products.

## Test

Deploy over HTTPS, open `/` in a private/incognito window, and confirm that the storefront is hidden behind **Continue with Telegram**. Authorize with Telegram. Supabase should return the browser to the homepage and reveal the shop. Check Supabase → Authentication → Users for the newly created user. Open the same site in another private window to confirm it is gated again. Sign out from `/account.html` and confirm the storefront locks again when revisited.

The user record should have an empty email field; that is expected for Telegram login. The Telegram `sub` claim is the stable external identity. The username is just profile metadata and can change.

## If it fails

- Provider not found/disabled: ensure identifier is exactly `custom:telegram` and enabled.
- Email required: enable Email optional on the custom provider.
- Redirect URI mismatch: register the exact Supabase callback URI in @BotFather.
- Supabase redirect not allowed: add the exact homepage (`/` or `/index.html`), account and admin URLs to Supabase's redirect allow list.
- Invalid client: re-enter the BotFather Client ID and Client Secret in Supabase and verify issuer `https://oauth.telegram.org`.
- Setup needed message: fill `assets/js/config.js` with the correct Project URL and public anon/publishable key.

For support, share the exact error text only. Never share Client Secrets, authorization codes, access tokens, or secret API keys.
