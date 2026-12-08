# Stream E: TODO sweep — real data, discounts, durable carts

Issue #38, branch `feat/ISSUE-38`, after stream D. Ships in the same PR.

## Intent

Streams A–C made most stubs replaceable. The user reviewed every code `TODO` and chose to make 1–9 and 11 real (2026-12-08). Wishlist (10) stays a disabled placeholder.

## Decisions (user, 2026-12-08)

- Scope: items 1–9 and 11 below.
- Migration `0011` signed off (exact shape below).
- A discount code may be used **once per buyer email**, counted on fulfilled orders.
- Each new demo sandbox gets **real sample orders**, not mock data.
- Turnstile on the complete page: design approved (item 6).

## Items

1. **`AccountNav` "Add funds"**: open the Stripe top-up (`/account/balance`, the TopUp panel) instead of searching gift cards; drop `TODO(catalog)`.
2. **`lib/orders/pay.ts`**: Stripe is real; this is the mock-card fallback. Reword the comment, no TODO.
3. **`lib/orders/nonce.ts`**: Stripe uses idempotency keys; the nonce still guards the mock-bank form. Reword, no TODO.
4. **`AccountMenu` balance**: real wallet balance (`getBalance`), not `€0.00`. When the balance can't be loaded, show no amount (not a wrong one).
5. **Real account data**: overview "latest purchases", Keys page and Orders page use `listKeys`/`listOrders` only. Delete `lib/account/mock.ts` and the complete page's `mockOrderView` path (a non-viewable order redirects to the cart, as for guests). Latest purchases show the 3 newest keys' products as text tiles (covers are NULL in the seed; use `image_key` when set, like product cards).
   - **Demo sample orders**: `DemoUsers.Provision` creates 3 fulfilled orders for the new demo user from seeded in-stock offers, with real keys taken from stock (one revealed, two unrevealed), method `wallet`, no wallet movement. They are deleted with the demo user like any order, and their stock goes back (existing release path). Fixed product list in Go, chosen from seeded slugs; skip a product with no free stock.
6. **Turnstile before keys on the complete page** (approved):
   - Extract the widget from `LoginForm` into `components/auth/Turnstile.tsx`; login and the complete page both use it.
   - Server action `verifyHuman(orderId, token)` calls Cloudflare siteverify with `TURNSTILE_SECRET_KEY`; on success sets an httpOnly, `sameSite=lax`, `secure` in prod cookie `cv_human` holding `orderId.expiry.HMAC-SHA256(BETTER_AUTH_SECRET, orderId.expiry)`, valid 1 day, one order per cookie (a new order replaces it).
   - The complete page renders key cards only with a valid cookie for that order; otherwise it renders the widget and no key data. After success: `router.refresh()`.
   - Only verified for orders the visitor can already view (`viewableOrder`); the action refuses others.
   - Emailed key link and Account → Keys unchanged.
7. **Purchase emails via Resend**: `sendPurchaseEmails` sends the two emails through the same Resend client/config as magic links (`lib/auth/email.ts`), with plain HTML + text bodies. Dev without `RESEND_API_KEY` keeps printing. A send failure is logged (no address in logs) and never fails the payment.
8. **Bought together from real orders**: new RPC `OrdersService.ListBoughtTogether(product_slugs ≤ 20, limit ≤ 10) → product_slugs`. SQL over fulfilled orders: products appearing in the same order as any given slug, ranked by count desc then slug, excluding the input. Public, aggregate only, no ids. `inspiredPicks` uses it; backend failure → no picks (current fallback). Delete the TS `boughtTogether` once unused.
9. **Discount codes**:
   - Valid code: `sales.kind = 'code'`, `starts_at <= now() < ends_at`, case-insensitive match, `subtotal >= min_purchase_cents` (when set), and the buyer email has no **fulfilled** order with that code.
   - `percent`: `discount = floor(subtotal * value / 100)`; `amount_off`: `min(value, subtotal)`.
   - Fee is computed on `subtotal - discount`; `total = subtotal - discount + fee`.
   - Checkout page: the existing discount input applies the code through a server action that asks the backend to quote (new RPC `QuoteDiscount(code, lines, email?)` returning `discount_cents` or a reason: `unknown`, `expired`, `min_purchase`, `used`). The code is kept in an httpOnly cookie `cv_discount` and shown with a remove button; the summary shows the discount line.
   - `CreateOrder` gains `discount_code`; the backend re-validates in the order transaction (authoritative), stores `discount_code` (canonical upper case) and `discount_cents`, and charges the discounted total (Stripe amount, wallet debit, cashback on the total actually paid).
   - **Refunds**: per key, `paid_unit = unit - floor(unit * order.discount_cents / order.subtotal_cents)`; wallet return uses `ReturnRefundCents(paid_unit)`, guest card return refunds `paid_unit`. The sum over all keys never exceeds what was paid. `Key.refund_cents` reports it.
   - Order views show the discount line.
11. **Carts in the backend**: new `CartService` with `GetCart(user from session)`, `SetCart(lines)`; Postgres table `carts`. Lines validated by the backend with the same caps as `lib/cart/line.ts` (≤ 20 lines, qty 1–10, slug/vendor ≤ 200 chars). `expires_at = now() + 3 days` on every write; an expired row reads as empty. The frontend `lib/cart/store.ts` in-memory map is deleted; `mergeGuestCart` reads + writes through the backend. Guest carts stay in the `cv_cart` cookie. User scoping from the verified session like other user RPCs (never a user id from the request).

## Migration 0011 (signed off 2026-12-08)

```sql
-- +goose Up
ALTER TABLE orders
    ADD COLUMN discount_code text NULL,
    ADD COLUMN discount_cents integer NOT NULL DEFAULT 0 CHECK (discount_cents >= 0);
CREATE TABLE carts (
    user_id text PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    lines jsonb NOT NULL,
    expires_at timestamptz NOT NULL
);
-- +goose Down
DROP TABLE carts;
ALTER TABLE orders DROP COLUMN discount_cents, DROP COLUMN discount_code;
```

Indexes the builder finds necessary for the "used by this email" check go in the same migration (`orders (buyer_email, discount_code) WHERE discount_code IS NOT NULL`). Seed: unchanged unless a check fails; record that.

## Constraints

Same as stream D's spec (ports, commits, no secrets, tests green, Next 16 docs, conventions). Plus:
- Any schema change beyond 0011: stop and ask.
- Every new RPC input gets protovalidate rules and SQLi tests; `_id` never leaves the backend.
- `buf breaking` (WIRE_JSON) stays green.
- No new runtime dependencies.
- After the batch: `bun run audit` still passes.

## Left to the builder

Exact sample products for the demo, copy for discount errors (en.json), email HTML, commit split.

## Results (2026-12-08)

Shipped on `feat/ISSUE-38`, one commit per task (plus one small fix): real wallet balance in the header and stale TODOs removed; real orders/keys with demo sample orders and latest-purchase covers; server-side Turnstile check (signed `cv_human` cookie) before keys show on the complete page; discount codes (`QuoteDiscount`, `CreateOrder.discount_code`, once per buyer email on fulfilled orders) and bought-together picks from real orders (`ListBoughtTogether`); signed-in carts in Postgres (`CartService`); purchase emails through Resend. Only `TODO(wishlist)` remains.

Verification: Go unit 103 passed; Go integration 261 passed (one testcontainers start flake, passed on rerun); vitest 733/733 (stripe-mock up); tsc, biome, `next build`, `test:status` (26 ok) green; `buf lint`, `buf breaking` against `dev` and `origin/dev` green; migration 0011 down/up clean; `bun run audit` exit 0 (177 links, 0 mobile failures, 0 Lighthouse misses, payment best-practices 77 still the accepted Stripe third-party-cookie miss). Seed unchanged.

Deviations:
- Refunds of discounted keys use `paidUnit = floor(unit × (S − d) / S)` (discount share rounded up), so refunds never sum past what was paid; the floor-of-share formula could.
- New order emails are stored lowercased. A signed-in buyer's order and discount quote use the account email from the database, not the typed one (else every demo user shares `test@codevault` and one use spends the code for all).
- `CreateOrder` answers a refused code with `discount_reason` instead of an error; `QuoteDiscount` also returns `min_purchase_cents`; a code taken between order and payment fails with FailedPrecondition `discount_used` (wallet: no debit; bank: declined; Stripe: paid_unfulfilled and refunded).
- Proto `Key.product_image_key` added for latest-purchase covers.
- Demo sample orders follow the existing account-release path: on demo deletion the orders stay with `user_id` NULL, unrevealed keys go back to stock, the one revealed key stays sold.
- `mergeGuestCart(cookie, token)` takes the new session's token: the session cookie is not on the sign-in request yet. Session headers a call sets itself now win over the request's. If the merge fails the guest cookie is kept.
- Purchase emails are not sent to demo addresses (`*.invalid`).

Open risks: each demo sign-in permanently sells one revealed sample key (5 per offer in the seed), so sample products run out over time and are then skipped; a Stripe payment whose code was spent meanwhile is refunded with the generic "keys couldn't be reserved" copy.
