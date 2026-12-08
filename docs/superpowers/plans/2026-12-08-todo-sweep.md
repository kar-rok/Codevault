# Stream E: TODO Sweep Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the remaining stubs with real behaviour: wallet balance in the menu, real account data with demo sample orders, Turnstile before keys, Resend purchase emails, bought-together from orders, discount codes, and carts stored in the backend.

**Architecture:** Backend gains migration 0011 (order discount columns, `carts` table), `QuoteDiscount`/`ListBoughtTogether` on `OrdersService`, a new `CartService`, discount-aware pricing and refunds, and demo sample orders. Frontend drops `lib/account/mock.ts` and the in-memory cart store, calls the new RPCs, and gates the complete page's keys behind a server-verified Turnstile cookie.

**Tech Stack:** Go gRPC + sqlc + goose + Postgres, buf/protovalidate, Next.js 16 / React 19 / Bun / vitest, Resend, Cloudflare Turnstile, Stripe.

**Spec:** `docs/superpowers/specs/2026-12-08-todo-sweep-design.md` (source of truth; read it first). Previous context: `docs/superpowers/specs/2026-12-07-ux-audit-design.md`.

## Global Constraints

- Branch `feat/ISSUE-38` only. Commits `<type>(<project>/<area>): <summary>` ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never push, amend or rebase.
- Never touch ports 3000, 5432, 6379, 50051; never `pkill -f`. Test stacks: testcontainers, compose `cv-audit` / `cv-merge` only.
- Schema: only migration `0011` exactly as in the spec (plus the `orders (buyer_email, discount_code) WHERE discount_code IS NOT NULL` index). Anything else: stop and ask. Then `make sqlc` in `backend/`, seed check.
- Every new RPC input: protovalidate rules + SQLi test in `backend/internal/sqli`. `_id` never leaves the backend. User-scoped RPCs take the user only from `session.UserFrom(ctx)`.
- `buf lint` and `buf breaking --against '.git#ref=origin/dev'` (WIRE_JSON) green; generated code committed (`buf generate`).
- No new runtime or dev dependencies.
- `export PATH=$HOME/go/bin:$PATH`; delete `frontend/.vitest/` before lint/tests; biome + tsc clean; read `frontend/node_modules/next/dist/docs/` before Next changes; follow repo skills (`code-conventions`, `database`, `grpc-protobuf`, `git-workflow`).
- No secrets; logs never contain email addresses or tokens.
- Discount rules (verbatim from spec): code kind `'code'`, `starts_at <= now() < ends_at`, case-insensitive, `subtotal >= min_purchase_cents` when set, buyer email has no **fulfilled** order with that code. `percent`: `floor(subtotal*value/100)`; `amount_off`: `min(value, subtotal)`. Fee on `subtotal - discount`; `total = subtotal - discount + fee`.
- Per-key paid price: `paid_unit = unit - floor(unit * discount_cents / subtotal_cents)` (0 discount ⇒ unit).

## Review Focus

1. **Two tabs redeem WELCOME10 for the same email at once** — only one fulfilled order may carry the code. Both orders may be created (the used-check counts fulfilled orders only), so fulfilment re-checks "used" under the email lock and declines the second (Stripe-paid: refunded through the existing paid-unfulfilled path). → Task 4 test `TestDiscountCodeOnceConcurrentOrders` (lock on email via `pg_advisory_xact_lock(hashtext(lower(email)))` in CreateOrder and Settle).
2. **Cart edits after a code was applied drop the subtotal under `min_purchase`** — the summary must stop showing the discount and CreateOrder must refuse/ignore it with reason `min_purchase`, never charge a stale discount. → Task 5 test `drops the discount when the cart falls under the minimum`.
3. **Returning every key of a discounted order** — sum of wallet credits / card refunds ≤ amount paid. → Task 4 test `TestDiscountedOrderRefundsNeverExceedPaid` (property over random units/qty/discounts).
4. **Turnstile cookie replay for another order** — a valid `cv_human` for order A must not reveal order B's keys; expired cookie refused. → Task 3 test `refuses a cookie for another order or past its expiry`.
5. **Signed-in user with an expired/foreign backend cart row or backend down** — cart reads as empty, never shows another user's lines; add-to-cart shows the existing error, no crash. → Task 6 test `TestCartIsPerUserAndExpires` and frontend test `backend cart failure reads as empty`.

---

### Task 1: Tidy stale TODOs, real menu balance

**Files:** Modify `frontend/src/components/account/AccountNav.tsx`, `frontend/src/lib/orders/pay.ts`, `frontend/src/lib/orders/nonce.ts`, `frontend/src/components/layout/AccountMenu.tsx` (+ the server component that renders it), tests alongside.

**Interfaces:** Produces `AccountMenu` prop `balanceCents: number | null` (null ⇒ no amount rendered). Source: existing `walletBalanceCents()` (`lib/checkout/wallet-balance.ts`).

- [x] **Step 1: Failing tests** — `AccountMenu.test.tsx`: `shows the wallet balance` (`balanceCents={1234}` → "€12.34"); `shows no amount when the balance is unknown` (`null` → no "€"). `AccountNav` test: "Add funds" href `/en/account/balance`.
- [x] **Step 2:** Run → FAIL.
- [x] **Step 3:** Implement; reword pay.ts/nonce.ts comments (no TODO) per spec items 2–3.
- [x] **Step 4:** Run → PASS. Commit `fix(frontend/account): show the real wallet balance and tidy stale todos`.

### Task 2: Real account data and demo sample orders

**Files:** Delete `frontend/src/lib/account/mock.ts` (+ test). Modify `src/app/[lang]/account/page.tsx`, `account/keys/page.tsx`, `account/orders/page.tsx`, `checkout/complete/[orderId]/page.tsx` (drop `mockOrderView`), their tests. Backend: `backend/internal/account/demo.go` (+ `demo_samples.go`), `backend/db/queries/*.sql` as needed, `demo_integration_test.go`.

**Interfaces:**
- Go: `func provisionSamples(ctx context.Context, tx pgx.Tx, userID, email string) error` called from `DemoUsers.Provision` in the same transaction. Sample slugs fixed in a Go slice (pick 3 seeded in-stock products, e.g. `elden-ring-pc-steam-key-global`, `stardew-valley-…`, `steam-gift-card-10-eur-…` — use real seeded slugs). Each: 1 order, method `wallet`, status `fulfilled`, one key taken from free stock via the existing sell path; first order's key revealed. No `wallet_transactions` rows.
- Frontend: overview "latest purchases" = newest 3 of `listKeys()`; keys page and orders page use only `listKeys()` / `listOrders()`.

- [x] **Step 1: Failing tests**
  - Go `TestDemoProvisionCreatesSampleOrders`: after Provision → 3 fulfilled orders for the user, 3 keys (1 revealed), stock rows sold, 0 wallet rows; after `Delete` → orders gone, stock free again. `TestDemoProvisionSkipsProductWithoutStock`: empty one product's stock → 2 orders, no error.
  - vitest: orders page renders only backend rows (no mock ids like `o-mock…`); keys page and overview render backend keys; complete page for a non-viewable order redirects to `/en/checkout` even when signed in.
- [x] **Step 2:** Run → FAIL.
- [x] **Step 3:** Implement; delete mock.ts and every import.
- [x] **Step 4:** Go integration (account, orders) + vitest → PASS. Commit `feat(repo/account): show real orders and keys and give demo users sample orders`.

### Task 3: Turnstile before keys on the complete page

**Files:** Create `frontend/src/components/auth/Turnstile.tsx`, `frontend/src/lib/checkout/human.ts`, `frontend/src/app/actions/human.ts` (+ tests). Modify `LoginForm.tsx`, `CompleteFlow.tsx`, `checkout/complete/[orderId]/page.tsx`, `en.json` (`checkout.complete`).

**Interfaces:**
- `Turnstile({ siteKey, onToken }: { siteKey: string; onToken: (token: string) => void })` — loads `https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit` once, renders explicitly, exposes reset via returned ref or `key` remount. LoginForm keeps its current behaviour using it.
- `human.ts` (server-only): `HUMAN_COOKIE = "cv_human"`; `signHuman(orderId: string, now?: number): string` → `` `${orderId}.${expiryMs}.${base64url(HMAC-SHA256(BETTER_AUTH_SECRET, `${orderId}.${expiryMs}`))}` `` (expiry now+86_400_000); `isHuman(cookie: string | undefined, orderId: string, now?: number): boolean` (constant-time compare). `verifyTurnstile(token: string, secret: string, fetchImpl = fetch): Promise<boolean>` → POST form to `https://challenges.cloudflare.com/turnstile/v0/siteverify`, true only on `success === true`; network error → false.
- Action `verifyHuman(orderId: string, token: string): Promise<{ ok: boolean }>` — refuses if `!(await viewableOrder(orderId))` or empty token; on success sets cookie (httpOnly, sameSite lax, secure in prod, maxAge 86400, path `/`).
- Page: keys rendered only when `isHuman(cookie, order.id)`; otherwise `CompleteFlow` gets `siteKey` and no children; after `ok` → `router.refresh()`.

- [x] **Step 1: Failing tests** — `human.test.ts`: `signs and accepts a cookie for its order`; `refuses a cookie for another order or past its expiry`; `refuses a tampered signature`; `verifyTurnstile is false on success:false, http error and network error`. `human.test.ts` (action): `sets the cookie only when Cloudflare accepts`; `refuses an order the visitor cannot view`. Page test: `renders no key data before the check` (no KeyCard, no key ids in output) and `renders keys with a valid cookie`. `CompleteFlow` axe test still passes.
- [x] **Step 2:** Run → FAIL.
- [x] **Step 3:** Implement; remove `TODO(keys)`.
- [x] **Step 4:** vitest, tsc, biome → PASS. Commit `feat(frontend/checkout): verify turnstile on the server before showing keys`.

### Task 4: Backend — migration 0011, discounts, bought-together

**Files:** Create `backend/db/migrations/0011_discounts_carts.sql`, `backend/internal/orders/discount.go`, `backend/internal/orders/discount_integration_test.go`, `bought_together_integration_test.go`. Modify `db/queries/orders.sql`, `internal/orders/orders.go`, `keys.go`, `service.go`, `proto/codevault/orders/v1/orders_service.proto`, sqli tests.

**Interfaces (proto, consumed by Task 5):**
- `CreateOrderRequest.discount_code = <next>` — `string`, pattern `^([A-Za-z0-9_-]{1,32})?$`.
- `Order`: `int32 discount_cents`, `string discount_code`.
- `rpc QuoteDiscount(QuoteDiscountRequest) returns (QuoteDiscountResponse)`: request `code` (same pattern, required non-empty), `repeated CartLine lines` (1–20), `string email` (optional, `email` rule when set). Response `int32 discount_cents`, `string reason` (`""` ok, `"unknown"`, `"expired"`, `"min_purchase"`, `"used"`), `int32 subtotal_cents`. Uses the session email when signed in.
- `rpc ListBoughtTogether(ListBoughtTogetherRequest) returns (ListBoughtTogetherResponse)`: `repeated string product_slugs` (1–20, each ≤ 200), `int32 limit` (1–10); response `repeated string product_slugs`.
- Go: `func discountFor(kind string, value, subtotal int32) int32`; `func paidUnit(unit, discount, subtotal int32) int32`; `func (s *Store) QuoteDiscount(ctx, code string, lines []CartLine, email string) (Quote, error)`; `Quote{ DiscountCents, SubtotalCents int32; Reason string }`. CreateOrder takes `pg_advisory_xact_lock(hashtext(lower(email)))` before the used-check when a code is present; Settle/fulfil re-checks "used" under the same lock and declines the code (order total recomputed? **no** — refuse fulfilment with reason, order → declined, Stripe path refunds via existing unpaid/refund path).
- Refund changes: `refundFor` (from stream D) uses `paidUnit(...)` instead of `unit`.

- [x] **Step 1: Failing tests**
  - `TestDiscountForRounding` (unit): percent 10 of 2999 → 299; amount_off 500 of 300 → 300.
  - `TestQuoteDiscountReasons`: WELCOME10 lower-case on subtotal ≥ 2000 → 10%; subtotal 1999 → `min_purchase`; unknown code → `unknown`; expired seeded sale → `expired`; email with a fulfilled WELCOME10 order → `used`; an incomplete/declined order with the code doesn't count.
  - `TestCreateOrderAppliesDiscount`: stored `discount_code="WELCOME10"`, `discount_cents`, fee on discounted subtotal, `total = subtotal - discount + fee`; wallet payment debits that total; cashback on that total.
  - `TestDiscountCodeOnceConcurrentOrders`: two orders same email + code, both settled → exactly one fulfilled with the code.
  - `TestDiscountedOrderRefundsNeverExceedPaid`: property over units 1..5000, qty 1..5, discount 1..subtotal: Σ wallet refunds and Σ card refund cents ≤ total − fee.
  - `TestListBoughtTogether`: seeded fulfilled orders A+B, A+C, A+B → for [A]: [B, C]; excludes input; ignores non-fulfilled; limit respected.
  - sqli: `code`, `product_slugs` injection strings → InvalidArgument or no effect.
- [x] **Step 2:** Run `go test -tags integration ./internal/orders/ ./internal/sqli/ -run 'Discount|BoughtTogether|Sqli'` → FAIL.
- [x] **Step 3:** Migration, queries, `make sqlc`, proto + `buf generate`, Go.
- [x] **Step 4:** Full `go test ./...` + `go test -tags integration ./...` → PASS; buf lint/breaking green. Commit `feat(backend/orders): discount codes and bought-together from real orders`.

### Task 5: Frontend — discount codes and bought-together

**Files:** Modify `frontend/src/lib/orders/backend.ts`, `frontend/src/app/[lang]/checkout/page.tsx`, `frontend/src/app/actions/pay.ts`, `frontend/src/lib/orders/inspired.ts`; create `frontend/src/app/actions/discount.ts`, `frontend/src/lib/checkout/discount.ts`; delete `frontend/src/lib/orders/picks.ts` (+ test); `en.json` copy; order views show the discount line.

**Interfaces:**
- `DISCOUNT_COOKIE = "cv_discount"` (httpOnly, lax, 1 day).
- `quoteDiscount(code: string, lines: CartLine[], email?: string): Promise<{ discountCents: number; subtotalCents: number; reason: "" | "unknown" | "expired" | "min_purchase" | "used" } | null>` (null on backend error).
- Actions: `applyDiscount(formData)` (field `code`) → sets cookie only when `reason === ""`, returns `{ reason }`; `removeDiscount()` clears it.
- Checkout page: re-quotes the cookie's code on every render; shows discount row and new total, or the reason message and keeps the code removable.
- `payOrder`/`startStripePayment` pass `discountCode` to CreateOrder; on backend refusal show the reason, never charge.
- `listBoughtTogether(slugs: string[], limit: number): Promise<string[]>` (`[]` on error); `inspiredPicks` calls it.
- Copy (en.json `checkout`): `discountApplied`: "{code} applied: −{amount}", `discountRemove`: "Remove", `discountUnknown`: "That code doesn't exist.", `discountExpired`: "That code has expired.", `discountMinPurchase`: "This code needs a cart of at least {amount}.", `discountUsed`: "This code was already used with this email.", summary row `discountLine`: "Discount".

- [x] **Step 1: Failing tests** — `applies WELCOME10 and shows the new total`; `shows the reason for a refused code`; `drops the discount when the cart falls under the minimum`; `payOrder sends the discount code and shows a refusal without charging`; `inspiredPicks uses the backend ranking and survives a backend error`; order detail shows the discount line.
- [x] **Step 2:** Run → FAIL.
- [x] **Step 3:** Implement; remove `TODO(checkout)` and `TODO(orders)`.
- [x] **Step 4:** vitest (stripe-mock up via `cv-merge`, stopped after), tsc, biome → PASS. Commit `feat(frontend/checkout): discount codes and bought-together picks`.

### Task 6: Carts in the backend

**Files:** Create `proto/codevault/cart/v1/cart_service.proto`, `backend/internal/cart/` (`store.go`, `service.go`, tests), `backend/db/queries/cart.sql`; wire in `cmd/server`. Frontend: create `frontend/src/lib/cart/backend.ts`; modify `lib/cart/index.ts`, `lib/auth/auth.ts` merge hook; delete `lib/cart/store.ts` (+ test changes).

**Interfaces:**
- Proto `CartService`: `GetCart(GetCartRequest{}) → GetCartResponse{ repeated CartLine lines }`; `SetCart(SetCartRequest{ repeated CartLine lines (0–20) }) → SetCartResponse{ repeated CartLine lines }`. `CartLine{ string product_slug (1–200), string vendor (1–200), int32 qty (1–10) }`. Both require a session user (`Unauthenticated` otherwise).
- SQL: `GetCart :one` returns lines where `expires_at > now()`; `UpsertCart :exec` sets `lines`, `expires_at = now() + interval '3 days'`; empty lines ⇒ `DeleteCart`.
- Backend normalises like `lib/cart/line.ts` `sanitize` (merge duplicates, caps).
- Frontend: `getAccountCart(): Promise<CartLine[]>` (`[]` on error, logged), `setAccountCart(lines): Promise<void>`; `mergeGuestCart(cookieValue?: string): Promise<void>` merges cookie lines into the backend cart for the current session.

- [x] **Step 1: Failing tests** — Go `TestCartIsPerUserAndExpires` (user A's cart invisible to B; `expires_at` in the past reads empty; set empty deletes row; deleting the user deletes the cart); `TestCartNormalisesLines` (duplicates merged, qty clamped, 21 lines → InvalidArgument); sqli on `product_slug`/`vendor`. vitest: `signed-in cart reads and writes through the backend`; `backend cart failure reads as empty`; `guest cart merges into the backend on sign-in`.
- [x] **Step 2:** Run → FAIL.
- [x] **Step 3:** Implement; remove `TODO(cart)`.
- [x] **Step 4:** Go unit + integration, vitest, tsc, biome, buf → PASS. Commit `feat(repo/cart): keep signed-in carts in the backend`.

### Task 7: Purchase emails through Resend

**Files:** Modify `frontend/src/lib/orders/email.ts` (+ test), reuse `frontend/src/lib/auth/email.ts` client/config.

**Interfaces:** `sendPurchaseEmails(order, token, origin, lang): Promise<void>` — sends "Purchase confirmation" and "Your keys are ready" (link `${origin}/${lang}/keys/${token}`) via Resend when configured; else prints the current lines. Never throws; logs `"[email] purchase email failed"` + order id on failure (no address). Callers `await` it inside their existing try paths.

- [x] **Step 1: Failing tests** — `sends both emails through Resend when configured` (mock client: 2 calls, `to` = order email, key link in html and text); `prints in dev without a Resend key`; `a send failure is logged without the address and does not throw`.
- [x] **Step 2–4:** FAIL → implement (remove `TODO(email)`) → PASS. Commit `feat(frontend/orders): send purchase emails through resend`.

### Task 8: Final verification

- [x] **Step 1:** `rtk proxy grep -rn "TODO" frontend/src backend --include=*.go --include=*.ts --include=*.tsx` → only `TODO(wishlist)` remains.
- [x] **Step 2:** `cd backend && go test ./... && go test -tags integration ./...`; `cd frontend && rm -rf .vitest && bunx vitest run && bunx tsc --noEmit && bun run lint && bun run build && bun run test:status`; `buf lint && buf breaking --against '.git#ref=origin/dev'`; `bun run audit` (exit 0, accepted misses unchanged).
- [x] **Step 3:** Fill a short "Results" section at the end of the spec (what shipped, deviations). Commit `docs(repo/checkout): record stream e results`. Confirm no `cv-audit`/`cv-merge` containers and nothing on 3130/50151.
