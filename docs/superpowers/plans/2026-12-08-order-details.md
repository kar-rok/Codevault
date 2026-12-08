# Stream F: Order Details Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A real order details page at `/[lang]/account/orders/[orderId]` (products with delivery status, payment status/reason/method/date, summary), plus working search and Reset filters on Account → Orders.

**Architecture:** Migration 0012 stores `paid_at` and `decline_reason` on `orders`; every status write sets them. `Order` gains `paid_at`/`decline_reason`, `OrderItem` gains `image_key` (additive proto). The frontend reads the order through `GetOrder` with the session only (no guest cookie), and filters the already-loaded `listOrders()` result for `?q=`.

**Tech Stack:** Go gRPC + sqlc + goose + Postgres, buf/protovalidate, Next.js 16 / React 19 / Bun / vitest.

**Spec:** `docs/superpowers/specs/2026-12-08-order-details-design.md` (read it first). Previous stream: `docs/superpowers/plans/2026-12-08-todo-sweep.md`.

## Global Constraints

- Branch `feat/ISSUE-38` only. Commits `<type>(<project>/<area>): <summary>` ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never push, amend or rebase.
- Never touch ports 3000, 5432, 6379, 50051; never `pkill -f`. Test stacks: testcontainers and compose `cv-audit` only. Never `make db-seed` against the dev DB.
- Schema: only migration `0012` exactly as in the spec. Anything else: stop and ask. Then `make sqlc` in `backend/`, seed check (record any seed change in the spec Results).
- `buf lint` and `buf breaking --against '.git#ref=origin/dev'` (WIRE_JSON) green; generated code committed.
- `_id` never leaves the backend. No new runtime or dev dependencies. No placeholders, no receipts/invoices section.
- `export PATH=$HOME/go/bin:$PATH`; delete `frontend/.vitest/` before lint/tests; biome + tsc clean; read `frontend/node_modules/next/dist/docs/` (dynamic routes, `notFound`, `searchParams`) before Next changes; follow repo skills (`code-conventions`, `database`, `grpc-protobuf`, `git-workflow`).
- No secrets; logs never contain emails or tokens.
- Reason values (verbatim): `bank_declined`, `discount_used`, `superseded`, `out_of_stock`. `paid_at` only when status becomes `fulfilled` or `paid_unfulfilled`.
- Search: `q` sanitized (control/format characters `\p{Cc}\p{Cf}` removed, whitespace runs collapsed to one space), trimmed, capped at 100 chars, case-insensitive substring on product name or order id; plain `includes`, never `RegExp(q)`.

## Review Focus

1. **Signed-in user whose browser holds a guest `last-order` cookie for someone else's order** opens `/account/orders/<that id>` → 404. The details page must not reuse `viewableOrder` (it passes the cookie owner). → Task 3 test `account order ignores the last-order cookie`.
2. **Orders paid before 0012** (`paid_at` NULL, `decline_reason` NULL) → no payment date row and the generic reason line; never "Invalid Date". → Task 3 test `renders an old order without paid date or reason`.
3. **`q` like `%`, `'; DROP TABLE orders;--`, `<script>`, `(.*`** → treated as text: no crash, no match unless literally present, echoed escaped in the input. → Task 4 test `treats metacharacters as text`.
4. **Declined order** never gets `paid_at`; a Stripe order that pays after its hold was superseded keeps the existing paid_unfulfilled path with `out_of_stock` or `discount_used`, and a `paid_at`. → Task 1 test `TestOrderPaymentFacts` table rows.
5. **Mixed order** (one key returned, one delivered, refund owed on a third) → each key row shows its own status and amount; a declined order with items but no keys shows one row per item, "Not delivered". → Task 3 test `shows a status per key, or per item without keys`.

---

### Task 1: Migration 0012 and backend writes

**Files:** Create `backend/db/migrations/0012_order_payment_facts.sql`. Modify `backend/db/queries/orders.sql` (`SetOrderStatus`, `DeclineIncompleteOnHold`, `ListOrderItems`), regenerate `backend/internal/db`, modify `backend/internal/orders/{orders,discount,payments,samples}.go`. Test: `backend/internal/orders/*_test.go` (integration, testcontainers).

**Interfaces:** Produces Go constants `reasonBankDeclined = "bank_declined"`, `reasonDiscountUsed = "discount_used"`, `reasonSuperseded = "superseded"`, `reasonOutOfStock = "out_of_stock"`. `SetOrderStatus` params become `{Status string, DeclineReason pgtype.Text, OrderID uuid.UUID}`.

- [ ] **Step 1: Failing test `TestOrderPaymentFacts`** — table over the transitions, reading the row back after each:
  - wallet/mock fulfilled → `status=fulfilled`, `paid_at` within 1 min of now, `decline_reason` NULL;
  - mock bank refuses (`orders.go:155` path) → `declined`, `bank_declined`, `paid_at` NULL;
  - code used meanwhile (`discount.go` `declineTaken`) → `declined`, `discount_used`, `paid_at` NULL;
  - second attempt on same hold → first order `declined`, `superseded`, `paid_at` NULL;
  - Stripe settled, no keys (`payments.go:160`) → `paid_unfulfilled`, `out_of_stock`, `paid_at` set;
  - Stripe settled, code used → `paid_unfulfilled`, `discount_used`, `paid_at` set;
  - demo sample order (`samples.go`) → `fulfilled`, `paid_at` set.
  Plus `TestDeclineReasonCheck`: a raw `UPDATE orders SET decline_reason='nope'` fails with check violation.
- [ ] **Step 2:** Run `go test ./internal/orders -run 'TestOrderPaymentFacts|TestDeclineReasonCheck'` → FAIL (column missing).
- [ ] **Step 3:** Add migration 0012 verbatim from the spec. `SetOrderStatus`: `SET status = @status, decline_reason = sqlc.narg(decline_reason), paid_at = CASE WHEN @status IN ('fulfilled','paid_unfulfilled') THEN now() ELSE paid_at END`. `DeclineIncompleteOnHold` also sets `decline_reason = 'superseded'`. `ListOrderItems` also selects the product image key column (the same one `Key.product_image_key` reads) as `product_image_key`. `make sqlc`. Pass the reason at each of the six call sites; Stripe-paid-but-code-used must reach `discount_used` (check how `payments.go` learns which case it hit).
- [ ] **Step 4:** Run the two tests, then `go test ./...` and the integration suite → PASS.
- [ ] **Step 5:** Commit `feat(backend/orders): store payment date and decline reason`.

### Task 2: Proto fields

**Files:** Modify `proto/codevault/orders/v1/orders_service.proto`, `backend/internal/orders/service.go` (`orderToProto`) and the `OrderView`/item view structs, regenerate `backend/gen` and `frontend/src/gen`.

**Interfaces:** Consumes Task 1 columns. Produces `OrderItem.image_key = 6` (string), `Order.paid_at = 14` (Timestamp), `Order.decline_reason = 15` (string; one of the four reasons or empty). Comments on each field.

- [ ] **Step 1: Failing test `TestOrderToProtoPaymentFacts`**: view with `PaidAt` set and reason `bank_declined` → proto `PaidAt` equal, `DeclineReason == "bank_declined"`, item `ImageKey` copied; view with NULLs → `PaidAt == nil`, reason `""`, `ImageKey ""`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Add fields, `buf generate`, map them. **Step 4:** Test PASS; `buf lint`; `buf breaking --against '.git#ref=origin/dev'` green.
- [ ] **Step 5:** Commit `feat(proto/orders): expose payment date, decline reason and item image`.

### Task 3: Order details page

**Files:** Modify `frontend/src/lib/orders/backend.ts` (`OrderView` + `toView` + new helper), `frontend/src/app/[lang]/account/orders/page.tsx` (Details link), `frontend/src/i18n/dictionaries/en.json` (+ other locale files the repo keeps in sync). Create `frontend/src/app/[lang]/account/orders/[orderId]/page.tsx`, `frontend/src/components/account/OrderDetails.tsx` (presentational, props `{ order: OrderView; lang: string; t: … }`), `frontend/src/lib/orders/details.ts` (pure status logic). Tests alongside (`details.test.ts`, `OrderDetails.test.tsx`, extend `account/access.test.tsx`).

**Interfaces:**
- `OrderView` gains `paidAt: Date | null`, `declineReason: DeclineReason | null`, `items[].imageKey: string | null`. `type DeclineReason = "bank_declined" | "discount_used" | "superseded" | "out_of_stock"`; unknown strings map to `null`.
- `accountOrder(id: string): Promise<OrderView | null>` — `ORDER_ID` check, `getOrder({ orderId: id, owner: { orderId: "", token: "" } })`, `null` on NOT_FOUND/invalid. Never reads cookies.
- `details.ts`: `paymentHeadline(o: OrderView): "paid" | "incomplete" | "failed" | "refunded"` (fulfilled→paid, incomplete→incomplete, declined→failed, paid_unfulfilled→refunded). `productRows(o: OrderView): ProductRow[]` where `ProductRow = { key: string; name: string; vendor: string; unitCents: number; imageKey: string | null; status: "delivered" | "returned" | "incomplete" | "not_delivered"; refundCents: number; refundOwed: boolean }` — one row per key when `keys.length > 0` (refunded key → `returned`, else `delivered`), otherwise one row per item (incomplete→`incomplete`, else `not_delivered`).

- [ ] **Step 1: Failing tests:**
  - `details.test.ts`: each status → headline; `shows a status per key, or per item without keys` (mixed keys incl. `refundOwed`; declined order with 2 items, no keys → 2 `not_delivered` rows).
  - `OrderDetails.test.tsx`: heading `Order #<id>`, placed date; `bank_declined` shows the "Invalid credit card data" style reason text, each other reason its own en.json line, `null` reason on failed → generic line; `renders an old order without paid date or reason` (no "Invalid Date", no paid-date row); summary shows discount line only when `discountCents > 0`; Keys link only on delivered rows; no key code anywhere in the output.
  - `access.test.tsx`: signed out → login redirect; `accountOrder` null → `notFound()`; `account order ignores the last-order cookie` (mock client asserts `owner` is empty even with the cookie set).
  - Orders list test: Details is a link to `/en/account/orders/<id>` with sr text containing the id.
- [ ] **Step 2:** Run `bun run test` for those files → FAIL.
- [ ] **Step 3:** Implement. Page: `accountContext(params)` first, then `accountOrder(orderId)` → `notFound()` if null. Sections and order per spec; breadcrumb Orders (link) › Order; `CoverImage` with `decorative` (name shown beside it); money via the existing formatter used on the list page; dates via the locale. Payment method label from the list page's `METHODS` (move it to `lib/orders/details.ts` and import in both). Existing account styles only.
- [ ] **Step 4:** Tests PASS; tsc + biome clean.
- [ ] **Step 5:** Commit `feat(frontend/account): order details page`.

### Task 4: Order search and Reset filters

**Files:** Create `frontend/src/lib/orders/filter.ts` (+ test). Modify `frontend/src/app/[lang]/account/orders/page.tsx`, en.json.

**Interfaces:** `normalizeQuery(raw: string | string[] | undefined): string` (first value; strip `\p{Cc}\p{Cf}`; collapse whitespace; trim; slice to 100). Rendering relies on React escaping; never `dangerouslySetInnerHTML`. `filterOrders(orders: OrderView[], q: string): OrderView[]` (empty `q` → all; else lowercased `includes` on order id and each item's `name`).

- [ ] **Step 1: Failing tests:** `normalizeQuery` (array → first, `"  x "` → `"x"`, 150 chars → 100, undefined → `""`, `"a\u0000b\u200Bc"` → `"abc"`, `"a \t\n b"` → `"a b"`); `filterOrders` by name case-insensitive, by id fragment, empty q → all; `treats metacharacters as text` (`%`, `'; DROP TABLE orders;--`, `<script>`, `(.*` → no throw, `[]` on the fixture, and a name literally containing `(.*` matches). Page test: `?q=` renders only matches and puts `q` back into the input value; no match → empty-state line; Reset filters is a link to `/en/account/orders`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** The search becomes `<form method="get">` with `name="q"` and `maxLength={100}`; page reads `searchParams`; remove the "inert" comment. **Step 4:** PASS, tsc + biome clean.
- [ ] **Step 5:** Commit `feat(frontend/account): search orders`.

### Task 5: Audit and verification

**Files:** Modify `frontend/scripts/audit/pages.ts` (+ whatever `links.ts`/`mobile.ts` needs) and the spec's Results section.

- [ ] **Step 1:** Add the details page of the demo account's first order (id read at audit time from the orders page, not hard-coded) and `/en/account/orders?q=<no match>` to the crawl and mobile checks.
- [ ] **Step 2:** Run full verification: go unit + integration, `buf lint`/`breaking`, `bun run test`, tsc, biome, `bun run build`, `test:status`, `bun run audit` → all green / exit 0. Tear down `cv-audit`; confirm ports 3130, 50151, 55432, 56379 free.
- [ ] **Step 3:** Append "Results" to the spec (counts, deviations, open risks). Commit `docs(repo/orders): record stream f results`.
