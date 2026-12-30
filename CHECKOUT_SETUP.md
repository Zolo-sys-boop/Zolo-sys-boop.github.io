# KARDMARKET cart and balance checkout setup

This update adds a real account-balance checkout flow. Prices are re-read from `public.products` inside Supabase; the browser never supplies a trusted price. The database validates the transaction PIN, locks per-customer balance operations, creates an order snapshot, and debits the USD-cent ledger atomically. A checkout request key prevents accidental duplicate charges if the browser retries after a network timeout.

## Files in this update

- `index.html` — cart control and cart drawer.
- `assets/js/storefront.js` — Add to cart buttons and currency-refresh event.
- `assets/js/cart.js` — cart, PIN prompt and checkout RPC.
- `assets/css/cart.css` — cart drawer styles.
- `account.html` and `assets/js/account.js` — customer order history.
- `admin.html` and `assets/js/admin.js` — order review, processing, fulfilment and pre-fulfilment refunds.
- `assets/css/wallet.css` — order-card styles.
- `supabase/store_cart.sql` — order tables and secure checkout/admin RPCs.

## Supabase migration order

This assumes the existing KARDMARKET catalog (`supabase/schema.sql`) and wallet foundation (`supabase/crypto_wallet.sql`) are already installed. Run `supabase/store_cart.sql` in Supabase SQL Editor after those migrations. Then reload the site. If you previously ran an older version of `store_cart.sql`, this update migrates existing orders and replaces the older two-argument checkout RPC with the idempotent three-argument version.

## How it works

1. A signed-in customer adds active products to the cart.
2. The cart displays a USD-based subtotal in the selected display currency.
3. On checkout, the customer enters their transaction PIN.
4. Supabase reads current product prices, validates availability and balance, creates an order and debits the account ledger in one database transaction.
5. The customer sees the order in Account → My orders.
6. The administrator sees it in Admin → Customer orders, moves it to processing, and marks it fulfilled after the gift card is actually delivered. Unfulfilled orders can be refunded through the admin RPC, which writes a compensating ledger credit.

## Important operational notes

- The system does not generate or deliver gift-card codes automatically. The administrator fulfils orders using their authorized card inventory, can paste the gift-card code or delivery instructions into the fulfilment prompt, and marks them fulfilled. The delivery details then appear in the customer's order history and are visible only to that customer and administrators.
- Product availability is currently controlled by each product's `stock_status` (`available`, `low`, `out`). There is no quantity-based stock count in the existing catalog schema.
- Deposit credits still come only from the existing manual-verification admin workflow. A customer-submitted transaction ID is not proof of payment.
- This migration must be run in Supabase; uploading it to GitHub alone does not modify the database.
- Confirm your real-world licensing, custody, consumer-protection, AML and reporting obligations before processing live customer funds.
