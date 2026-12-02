# Key Delivery, Vendors and Orders Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rename seller → vendor, put key stock, holds, orders and keys in Postgres behind a new gRPC `OrdersService`, and give buyers scratch-card key reveal / return in the completion page, a token key page, and the account area.

**Architecture:** One goose migration (rename + new tables). New Go package `internal/orders` owns holds, orders, keys in `pgx` transactions with `FOR UPDATE SKIP LOCKED`; a thin gRPC handler exposes it. Catalog gains per-offer free stock and hides fully out-of-stock products from `ListProducts` (search). Next.js server actions call the backend through `src/lib/grpc`; the in-memory order store and nonce go away.

**Tech Stack:** Go, pgx/v5, sqlc, goose, buf/protovalidate, testcontainers; Next.js 16, Connect-node, Vitest, Tailwind.

**Spec:** `docs/superpowers/specs/2026-12-02-key-delivery-design.md`

## Global Constraints

- Hold lasts **15 minutes**; extended to now + 15 min on every hold refresh / while order incomplete.
- Key states `unrevealed | revealed | refunded`; stock states `available | reserved | sold`; order status `incomplete | fulfilled | declined`.
- Free stock = `state='available'` OR (`state='reserved'` AND hold `expires_at <= now()`).
- `_id` never leaves the backend. Public ids: holds `h-` + 12 base36, orders `o-` + 12 base36, keys `k-` + 12 base36.
- Access token: 32 random bytes, base64url, returned once; only `sha256` stored in `orders.access_token_hash`.
- Code format `XXXXX-XXXXX-XXXXX` (A–Z, 0–9). A code is returned only by RevealKey or for keys already `revealed`.
- Return refunds `unit_cents` of that key's line; fee never refunded; stock row back to `available`, `hold_id` NULL.
- Pool size from `DB_MAX_CONNS` (default: pgxpool default).
- UI copy keeps "Sold by {vendor}". Scratch-card copy: title "Key is ready"; warning "Revealing the key ends instant returns. If the key doesn't work, open a ticket."; buttons "Reveal key", "Return"; returned "Returned · {amount} refunded"; link "Key doesn't work? Create ticket".
- Stock messages: "Only {n} left from {vendor}" / "Out of stock".
- Mock emails via `console.info("[email] …")`; `TODO(email)`. Real refund `TODO(stripe)`. Identity `TODO(auth)`. Redis counter `TODO(scale)`. Encryption `TODO(keys)`.
- Every new DB-facing input (hold id, order id, token, key id, email, account, vendor name, slug) in `backend/internal/sqli`.
- Own ports only (3124, Postgres 55432); never touch the user's dev DB or processes.

## Review Focus

1. **Two browsers racing for the last key** — exactly one hold gets it; the other sees "Only 0 left" / "Out of stock". Pinned in Task 3 (`TestHoldConcurrent`).
2. **Reveal and return clicked at once** (two tabs) — exactly one wins; the loser gets `FAILED_PRECONDITION`, no code leaks on a refunded key. Pinned in Task 5 (`TestRevealReturnRace`).
3. **Expired hold at pay time with stock taken by someone else** — no order, back to payment with stock message. Pinned in Task 4 (`TestCreateOrderExpiredHoldShortfall`).
4. **Guest opens another order's id / bad token** — `NOT_FOUND`, never `PERMISSION_DENIED` (no existence oracle). Pinned in Task 5 (`TestGetOrderOwnership`) and Task 9 (`/en/keys/<bad>` → 404).
5. **Cart changed after the hold** (qty up, line removed) — re-hold matches the cart exactly, surplus reserved rows released. Pinned in Task 3 (`TestHoldShrinkReleases`).

---

### Task 1: Schema migration, vendor rename (backend), sqlc, seed

**Files:**
- Create: `backend/db/migrations/0005_vendors_keys_orders.sql`
- Modify: `backend/db/queries/catalog.sql` (seller → vendor), `backend/db/seed/seed.sql`, `backend/internal/catalog/*.go`, `proto/codevault/catalog/v1/catalog_service.proto`
- Create: `backend/db/queries/orders.sql`
- Regenerate: `backend/internal/db`, `backend/gen`, `frontend/src/gen`
- Test: `backend/internal/testdb/testdb.go` (already migrates up/down/up), `backend/internal/catalog/service_integration_test.go`

**Interfaces:**
- Produces: tables per spec; proto `Offer` fields renamed `vendor_name = 1; vendor_rating = 2; vendor_verified = 3` (same numbers, wire-compatible); sqlc queries in `orders.sql` used by Tasks 3–5.

Migration decisions: CHECK text enums (matches existing `kind` columns). `ON DELETE RESTRICT` from key_stock/order_items/keys to offers/stock; `CASCADE` order_items → orders and keys → order_items. Indexes: `key_stock (offer_id) WHERE state <> 'sold'`, `key_stock (hold_id)`, `orders (account, created_at DESC)`, `orders (hold_id)`. Rename constraints/indexes: `sellers_pkey→vendors_pkey`, `sellers_name_key→vendors_name_key`, `offers_seller_id_idx→offers_vendor_id_idx`, offers unique/FK names, sales FK. Down reverses everything.

Queries to add in `orders.sql` (names fixed, bodies the implementer writes; all through `sqlc.arg`):
`UpsertHold`, `GetHoldByPublicID`, `ExtendHold`, `ResolveOffer` (slug + vendor name → offer `_id`, price, product `_id`), `ListHeldStock` (by hold), `LockFreeStock` (offer, limit; `FOR UPDATE SKIP LOCKED`), `ReserveStock` (ids[], hold), `ReleaseStock` (ids[]), `ReleaseHoldStock` (hold), `SellHeldStock` (hold) `RETURNING _id, offer_id`, `CountFreeStockByOffer` (product ids[]), `InsertOrder`, `InsertOrderItem`, `InsertKey`, `SetOrderStatus`, `GetOrderByPublicID`, `GetOrderByTokenHash`, `ListOrdersByAccount`, `ListOrderItems` (order), `ListKeysByOrder`, `ListKeysByAccount`, `RevealKey`, `RefundKey`, `ReleaseStockRow`.

Seed: rename table; 5 codes per offer (`XXXXX-XXXXX-XXXXX`, deterministic from `md5(offer_id || n)`), 3 named offers seeded at 0 (one product with all offers at 0, so search hiding is testable: pick one and note its slug in a seed comment).

- [ ] **Step 1:** Add `TestSeedStock` to `service_integration_test.go`: after seed, `SELECT count(*) FROM key_stock` > 0, every code matches `^[A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5}$`, and at least one product has zero free stock on every offer.
- [ ] **Step 2:** Run `cd backend && go test -tags integration ./internal/catalog/ -run TestSeedStock` → FAIL (`relation "key_stock" does not exist`).
- [ ] **Step 3:** Write migration, queries, seed; rename Go identifiers (`SellerID→VendorID`, `seller*→vendor*`) and proto fields; `make sqlc`; `buf generate` (both sides).
- [ ] **Step 4:** Run `gofmt -l . && go vet ./... && go test ./... && go test -tags integration ./...` → all PASS (testdb runs up/down/up, proving Down).
- [ ] **Step 5:** Commit `feat(backend/db): rename sellers to vendors and add key stock, holds and orders`.

### Task 2: Vendor rename (frontend)

**Files:** every file from `grep -rl seller frontend/src` except `gen/`; `frontend/test/catalog-fixtures.ts`; `en.json` keys (`col.seller→col.vendor`, copy unchanged "Sold by").

**Interfaces:**
- Produces: `CartLine = { slug: string; vendor: string; qty: number }`; `OfferView.vendorName`; priced line field `vendor`.

Ruling in plan: `sanitize()` also accepts a legacy `seller` field and maps it to `vendor` so existing cookies survive.

- [ ] **Step 1:** Add to `lib/cart/line.test.ts`: `sanitize([{slug:"a",seller:"V",qty:1}])` → `[{slug:"a",vendor:"V",qty:1}]`.
- [ ] **Step 2:** `cd frontend && bunx vitest run src/lib/cart/line.test.ts` → FAIL.
- [ ] **Step 3:** Rename identifiers, props, fixtures; implement legacy mapping.
- [ ] **Step 4:** `bunx tsc --noEmit && bun run lint && bunx vitest run` → all PASS; `grep -rn seller src --exclude-dir=gen` shows only the legacy mapping line.
- [ ] **Step 5:** Commit `refactor(frontend/catalog): rename seller to vendor`.

### Task 3: Holds (`internal/orders`)

**Files:**
- Create: `backend/internal/orders/holds.go`, `ids.go`, `holds_integration_test.go`
- Modify: `backend/internal/testdb/testdb.go` (export `Pool(t) *pgxpool.Pool` helper if missing)

**Interfaces:**
- Produces:
  ```go
  type Line struct{ Slug, Vendor string; Qty int32 }
  type Shortfall struct{ Slug, Vendor string; Available int32 }
  type Store struct{ pool *pgxpool.Pool; now func() time.Time; inv Invalidator }
  type Invalidator interface{ InvalidateProducts(ctx context.Context, slugs []string) error }
  func NewStore(pool *pgxpool.Pool, now func() time.Time, inv Invalidator) *Store
  const HoldTTL = 15 * time.Minute
  var ErrNotFound, ErrConflict, ErrInvalid = errors.New(...)
  // Hold creates or refreshes holdID ("" = new) to match lines exactly.
  func (s *Store) Hold(ctx context.Context, holdID string, lines []Line) (id string, short []Shortfall, err error)
  func (s *Store) ReleaseHold(ctx context.Context, holdID string) error
  func newPublicID(prefix string) string // prefix + "-" + 12 base36
  ```

Algorithm (one tx): get-or-create hold (unknown / expired-and-reclaimed id → new hold); per line resolve offer (unknown → `ErrInvalid`); held = rows on this hold for that offer; if held > qty release surplus; if held < qty `LockFreeStock(limit qty-held)` and reserve what came back; shortfall if still short (Available = held + got). Release rows on offers no longer in lines. `expires_at = now + HoldTTL`. Invalidate touched product slugs after commit.

- [ ] **Step 1:** Tests: `TestHoldReserves` (2 of 5 → no shortfall, 2 rows reserved), `TestHoldShortfall` (qty 7 on 5 → `Available 5`), `TestHoldShrinkReleases` (qty 3 → 1 → 2 rows back to available; dropped line → all released), `TestHoldExpiredStockIsFree` (hold A, advance `now` 16 min, hold B takes the same rows), `TestHoldConcurrent` (20 goroutines × qty 1 on an offer with 5 → exactly 5 without shortfall, 5 distinct stock ids), `TestReleaseHold`.
- [ ] **Step 2:** `go test -tags integration ./internal/orders/ -run TestHold` → FAIL (package missing).
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Same command → PASS; plus `go test -race -tags integration ./internal/orders/`.
- [ ] **Step 5:** Commit `feat(backend/orders): reserve key stock with holds`.

### Task 4: Create and settle orders

**Files:** Create `backend/internal/orders/orders.go`, `fees.go`, `fees_test.go`, `orders_integration_test.go`.

**Interfaces:**
- Consumes: Task 3 `Store`, `Hold`.
- Produces:
  ```go
  type Method string // ids match frontend lib/checkout/fees.ts
  func FeeCents(m Method, subtotal int32) (int32, bool) // false = unknown method
  type NewOrder struct{ HoldID string; Lines []Line; Method Method; Email, Account string }
  type Created struct{ OrderID, AccessToken string; Short []Shortfall }
  func (s *Store) CreateOrder(ctx context.Context, in NewOrder, prices PriceFunc) (Created, error)
  type PriceFunc func(ctx context.Context, lines []Line) ([]int32, error) // final unit cents per line, from DB + sales
  func (s *Store) Settle(ctx context.Context, orderID string, approve, keepHold bool) error
  ```

Rules: CreateOrder re-runs `Hold` in the same tx path first; any shortfall → return `Created{Short: …}` with no order. Order `incomplete`, items with `unit_cents` from `PriceFunc` (catalog's `BestPrice`, Task 6 wires it), fee from `FeeCents`, token hashed. Settle approve: `SellHeldStock`, one `keys` row per sold stock row mapped to its offer's item, order `fulfilled`, hold detached — one tx; status not `incomplete` → `ErrConflict`. Decline: order `declined`; `keepHold=false` releases the hold. Ruling: idempotency = Settle only from `incomplete`, which replaces the frontend nonce.

- [ ] **Step 1:** `fees_test.go`: table of every frontend method id with the frontend's fee for subtotal 10000 (copy from `frontend/src/lib/checkout/fees.ts` tests). Integration: `TestCreateOrderAndApprove` (2 keys, distinct codes, stock `sold`), `TestSettleTwiceConflicts`, `TestDeclineKeepsHold`, `TestProviderDeclineReleases`, `TestCreateOrderExpiredHoldShortfall`, `TestTokenStoredHashed` (row ≠ token, = sha256(token)).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `go test ./internal/orders/ && go test -race -tags integration ./internal/orders/` → PASS.
- [ ] **Step 5:** Commit `feat(backend/orders): create and settle orders from holds`.

### Task 5: Read, reveal, return

**Files:** Create `backend/internal/orders/keys.go`, `keys_integration_test.go`.

**Interfaces:**
- Produces:
  ```go
  type Owner struct{ Account, OrderID, Token string } // any one proves ownership
  type KeyView struct{ ID, ProductSlug, ProductName, Vendor string; UnitCents int32; State string; Code string; RevealedAt, RefundedAt *time.Time }
  type OrderView struct{ ID, Status, Method, Email string; Subtotal, Fee, Total int32; CreatedAt time.Time; Items []ItemView; Keys []KeyView }
  func (s *Store) GetOrder(ctx context.Context, id string, o Owner) (OrderView, error)
  func (s *Store) OrderByToken(ctx context.Context, token string) (OrderView, error)
  func (s *Store) ListOrders(ctx context.Context, account string) ([]OrderView, error)
  func (s *Store) ListKeys(ctx context.Context, account string) ([]KeyView, error)
  func (s *Store) RevealKey(ctx context.Context, keyID string, o Owner) (KeyView, error)
  func (s *Store) ReturnKey(ctx context.Context, keyID string, o Owner) (KeyView, error)
  ```

Ownership: order with `account` → `o.Account` must equal it; guest order → `o.OrderID == id` (the `cv_last_order` cookie) or `o.Token` hash matches. Failure → `ErrNotFound`. `Code` filled only when `State=="revealed"`. Reveal/return are conditional UPDATEs (`WHERE state='unrevealed'`); zero rows on an owned key → `ErrConflict`. Return also `ReleaseStockRow` in the same tx and invalidates the product.

- [ ] **Step 1:** Tests: `TestGetOrderOwnership` (account, wrong account → NotFound, guest by order id, by token, wrong token → NotFound), `TestCodeHiddenUntilReveal`, `TestRevealOnce` (second reveal returns code, no error, `revealed_at` unchanged), `TestReturnRefunds` (stock available again), `TestReturnRevealedConflicts`, `TestRevealReturnedConflicts`, `TestRevealReturnRace` (50 iterations, parallel reveal+return → exactly one success).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run with `-race` → PASS.
- [ ] **Step 5:** Commit `feat(backend/orders): reveal and return keys`.

### Task 6: Catalog stock and search filter

**Files:** Modify catalog proto, `catalog.sql`, `store.go`, `cache.go`, `service.go`, tests; `cmd/server/main.go`.

**Interfaces:**
- Produces: proto `Offer.in_stock = 7 (int32, free count)`; `Product.in_stock = 13 (bool, any offer free)`; `ListProducts` excludes `in_stock=false`; `CachedStore.InvalidateProducts(ctx, slugs)` satisfies `orders.Invalidator` (drops product page + all-products + landing/category keys); `catalog.Pricer` helper exported as `orders.PriceFunc` adapter.

Ruling in plan: stock counts are cached with the rows (spec: through the cache) and invalidated on hold/sale/return; TTL bounds staleness for expired holds.

- [ ] **Step 1:** Tests: `TestGetProductStock` (seed product with a zero offer → that offer `in_stock 0`, others 5), `TestListProductsHidesOutOfStock` (the all-zero seed slug absent; `GetProduct` on it still OK), cache test `TestInvalidateProducts` (hold changes count visible through `CachedStore`).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement; `buf generate`.
- [ ] **Step 4:** `go test ./... && go test -tags integration ./...` → PASS.
- [ ] **Step 5:** Commit `feat(backend/catalog): expose offer stock and hide sold-out products from search`.

### Task 7: OrdersService gRPC + wiring + SQLi suite

**Files:** Create `proto/codevault/orders/v1/orders_service.proto`, `backend/internal/orders/service.go`, `service_integration_test.go`; modify `server.go` (`Options.Orders`), `main.go` (`DB_MAX_CONNS` via `pgxpool.ParseConfig`), `testdb.go` (orders client), `sqli_integration_test.go`.

**Interfaces:**
- Produces RPCs: `HoldCart`, `ReleaseHold`, `CreateOrder`, `SettleOrder`, `GetOrder`, `GetOrderByToken`, `ListOrders`, `ListKeys`, `RevealKey`, `ReturnKey`. Messages mirror Task 3–5 types; `Owner` message `{account, order_id, token}`. Validation: ids `^[hok]-[0-9a-z]{12}$` per kind, token `^[A-Za-z0-9_-]{43}$`, email protovalidate `email`, account `^[a-z0-9_]{1,32}$` or empty, qty 1–10, ≤ 20 lines, slug/vendor patterns as catalog. Error map: `ErrNotFound→NotFound`, `ErrConflict→FailedPrecondition`, `ErrInvalid→InvalidArgument`, other → `Internal` (no details).

- [ ] **Step 1:** Service integration test: full flow over bufconn (hold → create → settle → get → reveal → return); error-code table. SQLi: add one `input` per new string field (hold id, order id, key id, token, email, account, line slug, line vendor), each run against all payloads; expect `InvalidArgument` or `NotFound`, tables intact afterwards (existing check).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement proto, handler, wiring; `buf lint && buf generate`.
- [ ] **Step 4:** `gofmt -l . && go vet ./... && go test ./... && go test -tags integration ./...` → PASS.
- [ ] **Step 5:** Commit `feat(backend/orders): add orders gRPC service`.

### Task 8: Frontend checkout on the backend

**Files:** Modify `lib/grpc/client.ts` (`ordersClient()`), `app/actions/pay.ts`, `app/[lang]/checkout/payment/page.tsx`, `provider/page.tsx`, `components/checkout/PaymentForm.tsx`, `lib/orders/access.ts`; create `lib/orders/backend.ts`, `lib/orders/email.ts`; delete `lib/orders/store.ts`, `nonce.ts` and their tests; tests `payment.test.tsx`, `pay.test.ts`, `email.test.ts`.

**Interfaces:**
- Consumes: Task 7 RPCs.
- Produces:
  ```ts
  export const HOLD_COOKIE = "cv_hold"; LAST_ORDER_COOKIE = "cv_last_order"
  holdCart(lines: CartLine[]): Promise<{ holdId: string; short: { slug: string; vendor: string; available: number }[] }>
  createOrder(input: { method: MethodId; email: string }): Promise<{ orderId: string; token: string } | { short: Shortfall[] }>
  settleOrder(orderId: string, approve: boolean, keepHold: boolean): Promise<void>
  viewableOrder(id: string): Promise<OrderView | null>   // Owner from session + cv_last_order
  orderByToken(token: string): Promise<OrderView | null>
  sendPurchaseEmails(order: OrderView, token: string, origin: string): void // two console.info lines
  ```

Payment page: server-renders `holdCart` (sets `cv_hold` httpOnly 15 min via a route-safe server action on mount — ruling: cookies can't be set during RSC render, so `PaymentForm` calls `refreshHold()` action in `useEffect`, and the page renders shortfall from the action's result); lines short → message, Continue disabled. Guests get a required email field; accounts use `session.email`. `payOrder`: `createOrder`; short → `redirect(?error=stock)`; card decline → `settleOrder(id,false,true)`, `?error=card`; approve → settle, clear cart, emails, complete page. Provider approve/decline → settle (`keepHold=false` on decline).

- [ ] **Step 1:** Tests: payment page renders "Only 1 left from PixelVault" and disabled Continue when mock `holdCart` returns a shortfall; guest sees email input, account doesn't; `payOrder` redirects `?error=stock` on shortfall; card decline calls `settleOrder(id,false,true)`; `sendPurchaseEmails` logs both emails, link `/{lang}/keys/{token}`.
- [ ] **Step 2:** `bunx vitest run src/app/\[lang\]/checkout src/lib/orders` → FAIL.
- [ ] **Step 3:** Implement; remove in-memory store and nonce.
- [ ] **Step 4:** `bunx tsc --noEmit && bun run lint && bunx vitest run` → PASS.
- [ ] **Step 5:** Commit `feat(frontend/checkout): pay through backend holds and orders`.

### Task 9: Scratch card, completion page, key page by token

**Files:** Create `components/keys/KeyCard.tsx` (client), `KeyCard.test.tsx`, `app/actions/keys.ts`, `app/[lang]/keys/[token]/page.tsx`, `keys.test.tsx`; modify `components/checkout/CompleteFlow.tsx`, `complete/page.tsx`, `complete.test.tsx`, `en.json`, status script (`/en/keys/<bad>` → 404).

**Interfaces:**
- Produces: `<KeyCard keyView={KeyView} owner={{ orderId?: string; token?: string }} />` with states `ready | revealing | revealed | returned`; actions `revealKey(keyId, owner)`, `returnKey(keyId, owner)` returning `KeyView | { error: "conflict" | "notFound" }`.

Behaviour: Reveal → action → `revealing` (cover `transition-[clip-path,opacity] duration-1000`, `motion-reduce:transition-none`) → code + Copy + ticket link (`/{lang}/account/support`, mock). Return → confirm dialog (`<dialog>`) → "Returned · €X refunded". Conflict → refetch state, show current.

- [ ] **Step 1:** Tests: ready shows title + warning + both buttons and no code in DOM; reveal shows code after action; returned shows refund copy, no Reveal; return asks confirm first; reduced motion class present; token page renders cards, bad token → `notFound()`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** vitest + tsc + lint → PASS.
- [ ] **Step 5:** Commit `feat(frontend/keys): scratch card key reveal and return`.

### Task 10: Account keys/orders + out-of-stock UI

**Files:** Modify `account/keys/page.tsx`, `account/orders/page.tsx`, `[orderId]` page, `account.test.tsx`, `lib/catalog/types.ts` + `grpc-source.ts` (`OfferView.inStock: number`, `ProductView.inStock: boolean`), `OfferCard.tsx`, `FeaturedOffer.tsx`, `AddToCartButton.tsx`, tests, fixtures.

- [ ] **Step 1:** Tests: keys page lists real keys (KeyCard) above mock rows; orders page shows real orders with status and "€X refunded" when a key is refunded; offer with `inStock 0` shows "Out of stock" and disabled Add to cart / Buy now; grpc-source maps `in_stock`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** vitest + tsc + lint → PASS.
- [ ] **Step 5:** Commit `feat(frontend/account): real keys and orders, out-of-stock offers`.

### Task 11: End-to-end check and docs

- [ ] **Step 1:** Throwaway Postgres on 55432 + backend + `bunx next build && bunx next start -p 3124`; Playwright (`pw/e2e.mjs` pattern): guest buys 2 keys → console shows both emails → completion shows 2 cards → reveal one (code visible) → return other (refund copy) → token link shows same state → buy until stock 0 → product shows "Out of stock", search hides the sold-out product. Screenshots to `e2e/`.
- [ ] **Step 2:** Update `CONVERSATION.md`, tick issue #28 checklist.
- [ ] **Step 3:** Commit `docs(repo/conversation): log key delivery`.
