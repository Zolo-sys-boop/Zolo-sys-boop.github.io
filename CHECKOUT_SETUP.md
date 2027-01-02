# Wallet checkout and digital gift-card delivery

The current KARDMARKET release supports customer account balances funded through verified NOWPayments top-ups and balance-funded gift-card purchases.

## How top-ups work

- The customer selects USD value and BTC, LTC or XMR.
- The backend creates a unique NOWPayments payment.
- The customer sees the exact amount and address.
- A signed IPN is validated and the provider payment is fetched again.
- Only a provider payment with matching payment ID, order ID, USD amount, currency and final finished status credits the immutable account ledger.
- Duplicate IPNs cannot credit a top-up more than once.

A customer-entered amount, screenshot, transaction hash or browser response is never used as proof of payment.

## How gift-card delivery works

- Admins add product listings in /admin.html.
- Admins upload unused gift-card codes to that product's stock pool, one code per line.
- Codes are encrypted server-side before being stored.
- Checkout re-reads the product price and checks the customer's ledger balance and available inventory in the database.
- The debit, order record and code allocation happen atomically.
- The buyer sees the code immediately and can retrieve it again from Account → Your digital orders.
- Only the account that owns the order can reveal its codes.

## Required Supabase setup

Run supabase/wallet_and_inventory.sql after supabase/schema.sql, supabase/product_inquiries.sql and (for an existing project) supabase/retire_wallet_features.sql.

Deploy the Edge Functions and configure these Supabase secrets:

- NOWPAYMENTS_API_KEY
- NOWPAYMENTS_IPN_SECRET
- GIFT_CARD_ENCRYPTION_KEY
- GIFT_CARD_FINGERPRINT_KEY

See README.md for exact provider setup, CLI deployment commands, key generation and test cases.

## Limitations

- Customer withdrawals are not included.
- Admins cannot directly alter ledger balances.
- Previous legacy wallet balances are not imported automatically. Reconcile historical payments before granting any opening credits.
- Payment provider merchant approval and any required legal, tax and consumer-protection arrangements remain the store operator's responsibility.
