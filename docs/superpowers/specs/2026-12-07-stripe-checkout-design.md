# Stripe + checkout — design (stream C of #38)

Stream C of the unit in issue #38 (A assets, B account panel, C Stripe +
checkout, D UX pass). All streams land on `feat/ISSUE-38` and ship as one PR.
It depends on stream B's wallet (`docs/superpowers/specs/2026-12-07-account-panel-design.md`,
"Interfaces stream C relies on").

## Intent

Payments stop being simulated where a real test-mode provider can do the job.
Today checkout runs end to end (cart → checkout → payment → provider stand-in →
complete, with stock holds, a mock approve/decline in `SettleOrder` and key
delivery). The payment page lists 9 fake methods (wallet always €0.00, card,
PayPal, three banks, Apple Pay, Google Pay, crypto), and `payOrder`
(`frontend/src/app/actions/pay.ts`) decides card outcomes from the card number.

## Goals

- **Stripe Payment Element, embedded in our payment page, test mode:**
  - card, Apple Pay, Google Pay, PayPal and Revolut Pay, as the Stripe account enables them;
  - stock stays held until Stripe confirms;
  - the order settles from Stripe's webhook.
- **Wallet as a real payment method:**
  - shows the real balance;
  - pays the whole order from the balance (stream B's ledger);
  - disabled when the balance is short.
- **Wallet top-up through Stripe,** from the account balance page.
- **Cashback:** 2% of every paid order is credited to the signed-in buyer's wallet (stream B's `CashbackCents`).
- **Returns:** returning an unrevealed key refunds its price to the wallet.
- **Swedbank, SEB, Luminor:**
  - Stripe has no Baltic bank links, so they stay as **mock** methods, marked as test;
  - they keep the existing provider stand-in page (approve or decline).
- **Demo cleanup support:** `ReleaseUserKeys` for stream B's expired-demo job.
- **No keys yet:** everything works in dev without Stripe keys (see "Dev without keys").

## Non-goals

- Split payments (part wallet, part card).
- Refunds to the card for returned keys. Returns go to the wallet. The only Stripe refund is for a paid order that couldn't get keys.
- Real Baltic bank integrations (Montonio or Paysera).
- Discount codes (the `TODO(checkout)` and `WELCOME10` stay for later).
- Crypto. It is removed from the method list.
- Saved cards, subscriptions, Stripe Customer objects.

## Anti-goals

- **Real money.** Production refuses to start with a live key: `sk_live_`, `pk_live_` or `rk_live_`.
- **The client deciding the amount.** The PaymentIntent amount always comes from the backend's order total.
- **An order fulfilled twice, or a wallet credited twice,** from repeated or replayed webhooks.
- **A webhook accepted without a valid Stripe signature.**
- **Card data touching our servers.** The Payment Element posts straight to Stripe.
- **The backend holding Stripe keys.** It stays a database service, as in streams A and B.
- **Fulfilling an order whose hold lost its stock.**

## Approaches

How Stripe shows up for the buyer:

1. **Picked: Payment Element embedded in our payment page.** The buyer stays on our site, our design stays, and the Baltic mock banks and the wallet sit in the same list.
2. **Rejected: redirect to Stripe's hosted Checkout.** Less code, but the buyer leaves for a generic Stripe page, and the wallet needs its own separate path before the redirect.

## Decided by the engineer

- Approach 1.
- Swedbank, SEB and Luminor are kept as mock methods; Revolut Pay comes through Stripe.
- Stripe is built against fakes until test keys exist.

## Schema (needs engineer sign-off): migration 0009

| Change | Columns |
|---|---|
| `orders` + | `payment_intent_id text UNIQUE NULL` (Stripe orders only), `emailed_at timestamptz NULL`, `email_token_hash bytea UNIQUE NULL` (a second access token, minted for the purchase email) |
| `orders.status` check | adds `paid_unfulfilled` (paid through Stripe, no keys: refunded) |
| `wallet_transactions` + (from stream B) | `payment_intent_id text UNIQUE NULL` (top-ups only; the UNIQUE makes a replayed webhook a no-op) |
| `stripe_events` (new) | `id text PK` (Stripe event id), `received_at timestamptz NOT NULL DEFAULT now()`. Written in the same transaction as the settle or credit it caused, so a failed handling leaves no row and Stripe's retry runs again. |

- `orders.method` keeps its text values: `wallet`, `stripe`, `bank-swedbank`, `bank-seb`, `bank-luminor`.
- Existing rows keep their old values; this is mock data, so there is no backfill.

## My calls

- **Where Stripe code runs:**
  - the Next.js server, using the `stripe` Node SDK pinned to one API version;
  - the backend gains RPCs but no Stripe dependency.
- **Card flow:**
  1. The payment page renders the Payment Element in deferred-intent mode, with the amount and currency from the held cart.
  2. On submit, a server action `startStripePayment(form)`:
     - consumes the nonce;
     - calls `CreateOrder` with method `stripe`;
     - creates a PaymentIntent with amount = order total, currency `eur`, `automatic_payment_methods: { enabled: true }`, metadata `{ order_id }` and idempotency key `pi-<order_id>`;
     - stores the PaymentIntent id on the order (new RPC `AttachPaymentIntent`);
     - returns the client secret.
  3. The client calls `stripe.confirmPayment` with `return_url = /[lang]/checkout/complete/<orderId>`.
  4. **Retry model: one order, one PaymentIntent.**
     - A declined card shows Stripe's error inline, and the buyer retries the same PaymentIntent.
     - `payment_intent.payment_failed` is not final in Stripe, so it changes nothing on our side; only `payment_intent.succeeded` settles.
     - The nonce is consumed once per order. A fresh `startStripePayment` (e.g. the cart changed) supersedes the old order, and the action cancels the old PaymentIntent (`paymentIntents.cancel`, errors ignored when it's already final).
  5. **Hold:**
     - the hold is extended to 30 minutes when the PaymentIntent is attached (today `HoldTTL` is 15 min), to cover 3DS and PayPal/Revolut redirects;
     - `AttachPaymentIntent` does the extension.
  6. **Settling a Stripe order (`SettleStripeOrder(order_id, event_id)`, backend), one transaction:**
     - already `fulfilled`: success, no-op;
     - `incomplete` with its stock still held: approve + cashback;
     - superseded, declined, or the hold lost its stock: the money was taken but there are no keys. Mark the order `paid_unfulfilled` (new status value) and return `NEEDS_REFUND`; the caller refunds (see "Paid but unfulfillable").
     - `SettleOrder`'s single `FAILED_PRECONDITION "conflict"` is split for this RPC into the three outcomes above, so nothing is treated as success by guesswork.
  7. **The complete page doesn't wait for the webhook:**
     - while the order is incomplete, it retrieves the PaymentIntent and reads Stripe's `redirect_status` query parameter;
     - `succeeded` settles as above;
     - `processing` shows a pending state that refreshes every 3 s for up to 60 s;
     - `failed` sends the buyer back to the payment page with the error.
     - Today the page redirects anything not `fulfilled` to `/checkout`; the pending and failed handling is new. The `Order` proto gains `payment_intent_id` for it.
- **Purchase emails:**
  - Today `fulfil()` in `pay.ts` sends them from the browser request, using the plain access token from the `cv_last_token` cookie. A webhook has no such cookie.
  - New RPC `ClaimPurchaseEmail(order_id)`: atomically sets `emailed_at` if it's NULL, mints a new email access token (stores its hash in `email_token_hash`) and returns the plain token. A second call returns `already: true`.
  - Whoever settles first (webhook, complete page, wallet, mock bank) claims and sends, so a guest who never comes back still gets the email, and nobody gets two.
  - `GetOrderByToken` accepts either hash.
  - The cart clearing and the hold cookie removal stay on the complete page (browser-only).
- **Webhook:**
  - route `src/app/api/stripe/webhook/route.ts`, Node runtime;
  - reads the raw body and verifies `stripe-signature` with `STRIPE_WEBHOOK_SECRET`; a bad signature gives 400;
  - passes the event id into the settling RPC (`SettleStripeOrder` or `CreditTopUp`), which inserts it into `stripe_events` in the same transaction; a repeat returns success without acting, and a failure returns 500 so Stripe retries;
  - events handled: `payment_intent.succeeded` only;
  - it branches on metadata `kind`: `order` (default) or `top_up`.
- **Wallet payment:**
  - a backend RPC `PayWithWallet(order_id)` runs one transaction: `wallet.Debit(total)`, settle approve, cashback credit;
  - insufficient funds give `FAILED_PRECONDITION`, and the payment page shows "Not enough balance";
  - signed-in only; the method is hidden for guests.
- **Cashback:**
  - it runs inside the settle transaction (backend) when the order has a `user_id` and took money: wallet and Stripe orders only. Mock banks take no money, so they earn none (decided after the branch review);
  - amount: `wallet.CashbackCents(total)`.
- **Top-up:**
  - amounts are fixed buttons: €5, €10, €25 and €50;
  - a server action creates a PaymentIntent with metadata `{ kind: "top_up", user_id }`, after reading `user_id` from the session;
  - the webhook calls the backend RPC `CreditTopUp(user_id, cents, payment_intent_id, event_id)`, which is idempotent through the UNIQUE column. It uses its own insert, because `wallet.Credit` has no PaymentIntent parameter;
  - a top-up for a user who no longer exists (an expired demo) is refunded through Stripe, as in "Paid but unfulfillable";
  - the balance page shows a pending top-up until it lands, with the same return-page retrieve fallback as orders;
  - a demo user can top up (test money) into their sandbox.
- **Returns:**
  - when the order has a `user_id` and was paid by wallet or Stripe, `ReturnKey` credits `wallet.Credit(kind = refund, wallet.ReturnRefundCents(unit_cents))` (the unit less its cashback rounded up) in the same transaction; a mock-bank key just goes back to stock;
  - the cashback earned on that key is withheld from the refund, so buy-and-return can't make money and the balance never goes negative;
  - guest orders keep today's behaviour: the key goes back to stock, with no wallet.
- **`ReleaseUserKeys(ctx, tx, userID)`:**
  - puts back on sale only **unrevealed** keys of the user's orders: it marks them `refunded` and releases their stock rows;
  - revealed keys stay sold, because their codes were shown;
  - orders are kept, and B's cascade sets their `user_id` to NULL;
  - B's cleanup calls it before deleting the demo user.
- **Mock banks:**
  - they are kept with the existing `/checkout/provider` stand-in and `resolveProvider`;
  - the list labels each "(test bank)";
  - `fees.ts` drops crypto, merges card, PayPal, Apple Pay and Google Pay into one "Card & more (Stripe)" entry;
  - fees:
    - the `stripe` method charges today's card fee, 4% + 30c, whatever the buyer picks inside the Element, because the amount is fixed when the order is created;
    - wallet pays no fee;
    - the mock banks keep theirs;
    - `fees.ts` and `backend/internal/orders/fees.go` change together, and so does the proto `method` allow-list.
- **Paid but unfulfillable (decided by the engineer: automatic Stripe refund):**
  - when `SettleStripeOrder` returns `NEEDS_REFUND` (or a top-up's user is gone), the caller issues `stripe.refunds.create({ payment_intent })` with the idempotency key `refund-<payment_intent_id>`, so the webhook and the complete page can't refund twice;
  - the complete page says "We couldn't reserve your keys, so you've been refunded";
  - this is the only Stripe refund path. Key returns still go to the wallet.
- **Env:**
  - `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY` (passed from the server to the client component, not `NEXT_PUBLIC_`, so one build works everywhere) and `STRIPE_WEBHOOK_SECRET`;
  - all three are required in production, and live keys are refused (`stripe-env.ts`, same style as `auth-env.ts`).
- **Dev without keys:**
  - with no `STRIPE_SECRET_KEY` outside production, the "Card & more" method falls back to today's mock card form and `cardOutcome`, labelled "Stripe not configured (mock card)";
  - server-side Stripe code is tested against `stripe-mock` (a `stripe-mock` docker service on port 12111) and with webhook payloads signed in tests via `stripe.webhooks.generateTestHeaderString`.
- **Turnstile:** `CompleteFlow`'s `TODO(keys): real Turnstile` stays out of scope; stream D can flag it.
- **Docs:**
  - `docs/deploy.md` gets the env vars, the dashboard steps (enable the payment methods, add the webhook endpoint `/api/stripe/webhook` with the two events, Apple Pay domain verification) and the Stripe CLI for dev (`stripe listen --forward-to localhost:3000/api/stripe/webhook`);
  - the test card numbers.

## Interfaces from stream B (consumed)

- `wallet.Credit`, `wallet.Debit` (`ErrInsufficientFunds`), `wallet.CashbackCents`, and the `GetBalance` RPC.
- Until B lands, C builds against those signatures with a stub package that the merge replaces.

## Left to the builder

- RPC message shapes, and the client component structure for the Payment Element.
- The exact `stripe` package version and API version pin.
- Test structure, including SQLi tests on the new inputs: the PaymentIntent and event ids, and the top-up amount (it must be one of the four values).
