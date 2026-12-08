# Stripe + Checkout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the mock card with the Stripe Payment Element (test mode), and add wallet payment, Stripe top-ups, cashback, returns to the wallet, automatic refunds when an order can't get its keys, and webhook-safe purchase emails.

**Architecture:**
- **Next.js server:** owns all Stripe calls (PaymentIntents, the webhook, refunds).
- **Backend:** gains settle/credit RPCs that write `stripe_events` in the same transaction, and uses stream B's `wallet` package.
- **Mock banks:** keep the existing provider stand-in.

**Tech Stack:** Go, pgx, sqlc, goose, buf; Next.js 16, `stripe` Node SDK, `@stripe/stripe-js`, `@stripe/react-stripe-js`, stripe-mock, Vitest, Biome, bun.

**Spec:** `docs/superpowers/specs/2026-12-07-stripe-checkout-design.md` (wallet interfaces: `docs/superpowers/specs/2026-12-07-account-panel-design.md`).

## Global Constraints

- **Branch and commits:**
  - work in a worktree on branch `feat/ISSUE-38-c`, branched from `feat/ISSUE-38`;
  - commits use `<type>(<project>/<area>): <summary>` and end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Migrations:** stream C owns migration **0009** only.
  - It alters `wallet_transactions`, which stream B creates in 0008.
  - To test before B lands, create a throwaway local `0008_stub.sql` with only `wallet_transactions` (B's exact columns). Never commit it; the merge brings in B's real file.
- **Wallet:**
  - until B merges, create `backend/internal/wallet/stub.go` with B's exact signatures, behind the build tag `walletstub`;
  - real calls go through `wallet.Credit`, `wallet.Debit` (returns `wallet.ErrInsufficientFunds`), `wallet.CashbackCents` and the kinds `KindRefund`/`KindCashback`/`KindTopUp`/`KindPurchase`;
  - the orchestrator removes the stub at merge.
- **Release keys:** stream B commits a no-op `backend/internal/orders/release.go` (`ReleaseUserKeys(ctx context.Context, tx pgx.Tx, userID string) error`). C writes the real body in that same file and signature, and the merge takes C's version.
- **Environment:**
  - `export PATH=$HOME/go/bin:$PATH`;
  - use `rtk proxy` for raw output;
  - delete `frontend/.vitest/` before lint;
  - read `frontend/node_modules/next/dist/docs/` before writing Next code.
- **Processes and ports:**
  - never kill processes you didn't start, and never `pkill -f`;
  - don't touch 5432, 6379, 3000 or 50051;
  - use 3124 for Next, 55432 for Postgres and 12111 for stripe-mock.
- **Data and secrets:**
  - no secrets in the repo or the logs; never log client secrets or full PaymentIntent objects;
  - `_id` never leaves the backend;
  - every new input gets SQLi tests.
- **Values:**
  - currency `eur`;
  - `stripe` fee = 4% + 30 cents (today's card fee), wallet fee = 0, mock bank fees unchanged;
  - methods: `wallet`, `stripe`, `bank-swedbank`, `bank-seb`, `bank-luminor` (crypto, PayPal, Apple Pay, Google Pay, card and the old bank ids are removed);
  - top-up amounts: exactly 500, 1000, 2500 and 5000 cents;
  - hold extended to 30 min when a PaymentIntent is attached;
  - idempotency keys `pi-<order_id>` and `refund-<payment_intent_id>`;
  - pending poll every 3 s for up to 60 s;
  - live-key refusal prefixes `sk_live_`, `pk_live_` and `rk_live_`.
- **Env:** `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY` and `STRIPE_WEBHOOK_SECRET`, all required in production.

## Review Focus

- **The same `payment_intent.succeeded` delivered twice, concurrently.** Expected: one fulfilment, one cashback credit, one email (Task 2 test, 2 goroutines).
- **The webhook and the complete page settle the same order at the same moment.** Expected: one fulfilment, one email, and both report success (Task 3 test).
- **A PaymentIntent succeeds for an order whose hold expired and whose stock was sold.** Expected: `paid_unfulfilled`, exactly one Stripe refund call with the idempotency key, and the "refunded" message (Task 3 test).
- **A forged webhook (bad signature or replayed old timestamp).** Expected: 400, no backend call (Task 3 test).
- **A top-up amount of 499 or `"500; DROP"` posted to the action.** Expected: refused before Stripe is called (Task 5 test).

---

### Task 1: Migration 0009, statuses, methods and fees

**Files:**
- Create: `backend/db/migrations/0009_stripe.sql`
- Modify: `backend/db/queries/orders.sql`, `backend/internal/orders/{fees.go,service.go}`, `proto/codevault/orders/v1/orders_service.proto`, `frontend/src/lib/checkout/fees.ts` + tests, regenerated code

**Interfaces:**
- Produces:
  - the spec's 0009 columns;
  - status `paid_unfulfilled`;
  - the proto method allow-list from Global Constraints;
  - `Order.payment_intent_id`;
  - `FeeCents("stripe", 1000)` gives 70 in Go and TS alike.

- [ ] Failing tests:
  - the fee table in both languages (`stripe` 1000 gives 70, `wallet` gives 0, `bank-seb` is unchanged);
  - `CreateOrder` with `card` or `crypto` gives `INVALID_ARGUMENT`;
  - the migration's down step restores the old check constraint.
- [ ] Implement, then run `make sqlc` and `buf generate`.
- [ ] Commit `feat(backend/orders): add stripe columns, methods and fees`.

### Task 2: Settle, credit and email RPCs (backend)

**Files:**
- Modify: `backend/internal/orders/*`, `backend/internal/orders/release.go`, the orders proto
- Create: integration tests

**Interfaces:**
- Produces RPCs:
  - `AttachPaymentIntent(order_id, payment_intent_id)`: sets the id and extends the hold to 30 min; `FAILED_PRECONDITION` unless the order is `incomplete`.
  - `SettleStripeOrder(payment_intent_id, event_id)` returns `outcome ∈ {FULFILLED, ALREADY_FULFILLED, NEEDS_REFUND, DUPLICATE_EVENT}` and `order_id`, in one transaction:
    1. insert `stripe_events` (a conflict gives `DUPLICATE_EVENT`);
    2. lock the order;
    3. apply the spec's three-way rule;
    4. for a user order, credit `CashbackCents(total)`.
  - `PayWithWallet(order_id)`: session user only; one transaction of `Debit` + fulfil + cashback; `FAILED_PRECONDITION "insufficient"` on `ErrInsufficientFunds`.
  - `CreditTopUp(user_id, cents, payment_intent_id, event_id)` returns `CREDITED | DUPLICATE | USER_GONE`; `cents` must be in {500, 1000, 2500, 5000}.
  - `ClaimPurchaseEmail(order_id)` returns `{ already: bool, token: string }`.
  - `SettleOrder(approve)` (mock banks) also credits cashback for user orders.
  - `GetOrderByToken` accepts the access hash or the email hash.
  - `ReturnKey` credits `unit_cents − CashbackCents(unit_cents)` for user orders.
  - `ReleaseUserKeys`: refunds unrevealed keys and releases their stock; revealed keys are untouched; orders are kept.

- [ ] Failing integration tests, one per bullet above, including:
  - two concurrent `SettleStripeOrder` calls with different event ids for the same intent: one `FULFILLED`, one `ALREADY_FULFILLED`, one cashback row;
  - the same event id twice gives `DUPLICATE_EVENT`;
  - a superseded order (a second `CreateOrder` on the same hold) gives `NEEDS_REFUND` and the status `paid_unfulfilled`;
  - a lost hold gives `NEEDS_REFUND`;
  - `PayWithWallet` with balance 100 < total gives `insufficient` and the order stays `incomplete`;
  - `ClaimPurchaseEmail` called twice: the first returns a token that opens the order through `GetOrderByToken`, the second returns `already`;
  - return then rebuy leaves the balance unable to grow (buy 1000 with the wallet, cashback 20, return refunds 980: the balance ends where it started);
  - SQLi on the payment intent id, the event id and the order id.
- [ ] Implement.
- [ ] Commit `feat(backend/orders): add stripe settle, wallet pay, top-up and email claim rpcs`.

### Task 3: Stripe server code and webhook (frontend)

**Files:**
- Create:
  - `frontend/src/lib/stripe/{stripe-env.ts,client.ts,settle.ts}` + tests;
  - `frontend/src/app/api/stripe/webhook/route.ts` + test;
  - `docker-compose.yml` `stripe-mock` service (`stripe/stripe-mock`, port 12111).

**Interfaces:**
- Produces:
  - `stripeEnv(env)`: in production all three variables are required and live prefixes are refused, with the error naming the variable; dev returns `null` when unset.
  - `settleStripe(paymentIntentId, eventId?)` returns `"fulfilled" | "refunded" | "pending" | "failed"`:
    - calls `SettleStripeOrder`;
    - on `NEEDS_REFUND`, runs `refunds.create({ payment_intent }, { idempotencyKey: "refund-<id>" })`;
    - on fulfilment, runs `ClaimPurchaseEmail` and sends the emails when `!already`;
    - shared by the webhook and the complete page.

- [ ] Failing tests:
  - `stripeEnv` refuses `sk_live_x` in production;
  - the webhook returns 400 on a bad signature (payload signed with another secret) and on a timestamp older than the tolerance;
  - a valid `payment_intent.succeeded` calls `settleStripe` once;
  - `payment_intent.payment_failed` does nothing and returns 200;
  - a backend error returns 500;
  - `NEEDS_REFUND` makes exactly one refund call with the idempotency key;
  - the top-up branch: `USER_GONE` triggers a refund;
  - the webhook and the complete page racing produce one email. Use `generateTestHeaderString`, and use stripe-mock for client calls.
- [ ] Implement:
  - the webhook reads `await req.text()` as the raw body and runs on the Node runtime;
  - pin the Stripe API version in `client.ts`.
- [ ] Commit `feat(frontend/checkout): add stripe client, webhook and settle flow`.

### Task 4: Payment page and complete page

**Files:**
- Modify: `frontend/src/app/actions/pay.ts`, `PaymentForm.tsx`, `payment/page.tsx`, `complete/[orderId]/page.tsx`, `provider/page.tsx`, `CompleteFlow.tsx` + tests
- Create: `frontend/src/components/checkout/StripePayment.tsx`

**Interfaces:**
- Produces server actions:
  - `startStripePayment(form)` returns `{ clientSecret, orderId } | { error }`;
  - `payWithWallet(form)`.

- [ ] Failing tests:
  - the method list shows Wallet (signed-in only, with the real balance and disabled when short), "Card & more (Stripe)", and the three banks labelled "(test bank)"; no crypto;
  - `startStripePayment` consumes the nonce once, creates a PaymentIntent with amount = the backend total and the idempotency key `pi-<orderId>`, and calls `AttachPaymentIntent`;
  - a second start for the same cart cancels the previous PaymentIntent;
  - the complete page:
    - `redirect_status=succeeded` with the order incomplete settles and shows the keys;
    - `processing` shows the pending state;
    - `failed` redirects to payment with `?error=card`;
    - `refunded` shows "We couldn't reserve your keys, so you've been refunded";
  - without Stripe env in dev, the card method shows "Stripe not configured (mock card)" and uses `cardOutcome`;
  - the wallet path with insufficient funds shows "Not enough balance";
  - mock banks still go through the provider page.
- [ ] Implement:
  - `StripePayment` uses `<Elements>` in deferred mode (`mode: "payment"`, amount, `currency: "eur"`), and `stripe.confirmPayment({ elements, clientSecret, confirmParams: { return_url } })`;
  - the publishable key is passed as a prop from the server;
  - the after-payment steps in `fulfil()` (cart clear, hold cookie) stay browser-side on the complete page;
  - emails go through `ClaimPurchaseEmail` everywhere.
- [ ] Run the full tests, lint, `bun run build` and `bun run test:status`. Expect PASS.
- [ ] Commit `feat(frontend/checkout): pay with stripe payment element or wallet`.

### Task 5: Top-up

**Files:**
- Modify: the account balance page (stream B owns its layout; add a `TopUp` component in `frontend/src/components/account/TopUp.tsx` and render it in the balance page with a one-line import)
- Create: `frontend/src/app/actions/top-up.ts` + test

- [ ] Failing tests:
  - the amounts 500/1000/2500/5000 create a PaymentIntent with metadata `{ kind: "top_up", user_id }`;
  - 499 and `"500; DROP"` are refused before Stripe is called;
  - signed out gives a redirect to login;
  - the return with `redirect_status=succeeded` runs `settleStripe` (the top-up branch) and shows the new balance;
  - pending shows "Top-up processing".
- [ ] Implement.
- [ ] Commit `feat(frontend/account): add wallet top-up with stripe`.

### Task 6: Docs

- [ ] `docs/deploy.md`:
  - Stripe env;
  - dashboard steps: enable card, PayPal, Apple Pay, Google Pay and Revolut Pay; the webhook endpoint `/api/stripe/webhook` with `payment_intent.succeeded`; Apple Pay domain verification;
  - dev: `stripe listen --forward-to localhost:3000/api/stripe/webhook`;
  - test cards: `4242 4242 4242 4242` succeeds, `4000 0000 0000 0002` is declined, `4000 0027 6000 3184` requires 3DS;
  - migration 0009.
- [ ] Commit `docs(repo/checkout): document stripe setup`.
