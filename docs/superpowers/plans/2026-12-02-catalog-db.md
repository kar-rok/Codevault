# Catalog DB + first backend↔frontend slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Postgres-backed catalog served by a Go `CatalogService`, consumed by the landing page and a new `/{lang}/{category}` page through a swappable frontend `CatalogSource`, with SQLi e2e tests and CI.

**Architecture:** goose migrations + sqlc (pgx/v5) queries → `internal/catalog` (pure pricing/region fns + gRPC handler) → buf-generated proto → frontend `src/lib/catalog` (interface + gRPC impl + memory impl) → pages.

**Tech Stack:** Go, pgx/v5, sqlc, goose, testcontainers-go, Postgres 18, buf/protovalidate, Next.js 16, connectrpc, Vitest, Bun, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-02-catalog-db-design.md`

## Global Constraints

- Schema exactly as the spec's "Schema" + "Implementation extras" sections; no extra columns, indexes or tables (database skill rule 1).
- `_id` never leaves the backend; public ids are `slug_id` (products) and `slug` (categories).
- All SQL through sqlc; no string-built SQL.
- Prices: integer EUR cents, original price stored; percent → half-up rounding; amount_off floors at 0; `min_purchase_cents` ignored on cards.
- protovalidate: `slug` `^[a-z0-9]+(-[a-z0-9]+)*$`, len 1–64; `viewer_country` `^[A-Z]{2}$`.
- Frontend pages/components import data only from `@/lib/catalog`; only `grpc-source.ts` imports the gRPC client.
- `VIEWER_COUNTRY` env, default `LT`.
- Commits: `<type>(<project>/<area>): <summary>`, one logical step each, on `feat/ISSUE-<id>` from `dev`.

## Review Focus

1. Slug with uppercase/trailing hyphen/`..`/65 chars → INVALID_ARGUMENT at backend; frontend category page → 404 (not 500). Test in Task 4 + Task 7.
2. Overlapping sales (seller-scoped + item-scoped + expired) → lowest *active* price wins, expired ignored. Test in Task 3.
3. Category with zero products → empty-state message, not 404. Test in Task 4 (seed has one empty category) + Task 7.
4. Backend unreachable → page throws (error boundary), not empty render. Test in Task 5 (grpc-source rethrows non-NOT_FOUND).
5. Product in several categories / landing row with gaps in `position` → appears once per list, ordered. Test in Task 4.

---

### Task 1: Branch, skills, Postgres, migration, seed, sqlc

**Files:**
- Create: `docker-compose.yml`, `backend/db/migrations/0001_catalog.sql`, `backend/db/seed/seed.sql`, `backend/db/queries/catalog.sql`, `backend/sqlc.yaml`, `backend/Makefile`, `backend/internal/db/*` (generated), `.claude/skills/database/SKILL.md`
- Modify: `.claude/skills/git-workflow/SKILL.md` (CI rule), `backend/.env.example` (`DATABASE_URL=postgres://codevault:codevault@localhost:5432/codevault?sslmode=disable`), `CONVERSATION.md`

**Interfaces:**
- Produces sqlc queries (package `db`):
  - `GetCategoryBySlug(ctx, slug string) (Category, error)` → `_id, slug, title`
  - `ListCategoryProducts(ctx, categoryID uuid) ([]ProductRow, error)` ordered `name, slug_id`
  - `ListCollectionProducts(ctx) ([]CollectionProductRow, error)` → `collection_key, collection_title, position` + product cols, ordered `collection_key, position`
  - `ListBrands(ctx) ([]Brand, error)` → categories with `image_url IS NOT NULL` ordered `title`
  - `ListActiveGlobalSales(ctx, now timestamptz) ([]SaleRow, error)` → `_id, seller_id, discount_kind, discount_value, product_ids uuid[]` (array_agg of sale_products, empty = all)
  - `ListRegions(ctx) ([]Region, error)`
  - ProductRow cols: `_id, slug_id, name, type, platform, image_url, price_cents, supported_countries, seller_id`
- Make targets: `db-up`, `db-migrate`, `db-seed`, `db-reset`, `sqlc`.

- [ ] **Step 1:** `gh issue create` with checklist of Tasks 1–8; `git switch dev && git pull && git switch -c feat/ISSUE-<id>`. Uncommitted spec, git-workflow step 8 and CONVERSATION.md come along.
- [ ] **Step 2:** Write `.claude/skills/database/SKILL.md` with spec's 7 rules + commands; add to git-workflow step "before merge: `gh pr checks <pr> --watch`; merge only when all green; red/pending → don't merge, report". Commit `chore(repo/skills): add database skill and ci merge rule` (include spec + CONVERSATION.md).
- [ ] **Step 3:** `docker-compose.yml` service `postgres` (`postgres:18`, user/pass/db `codevault`, port 5432, healthcheck `pg_isready`). Migration per spec schema + extras, `-- +goose Down` drops tables then enums. Seed: `TRUNCATE ... CASCADE` then inserts meeting spec minimums, plus one category with no products (`empty-test-category`, no image) for Review Focus 3.
- [ ] **Step 4:** Write queries + `sqlc.yaml` (engine postgresql, `sql_package: pgx/v5`, out `internal/db`, `emit_json_tags: false`). Run `make sqlc`.
Expected: `internal/db` generated, `go build ./...` passes.
- [ ] **Step 5:** `make db-reset` then `psql $DATABASE_URL -c 'select count(*) from products'`.
Expected: ≥40 rows; rerun `make db-seed` same count (idempotent).
- [ ] **Step 6:** Commit `feat(backend/db): add catalog schema, seed and sqlc queries`.

### Task 2: Catalog proto

**Files:**
- Create: `proto/codevault/catalog/v1/catalog_service.proto`; generated `backend/gen/codevault/catalog/v1/*`, `frontend/src/gen/codevault/catalog/v1/*`

**Interfaces:**
- Produces: `CatalogService { GetLanding; ListCategoryProducts }`; messages per spec API section. Enums `ProductType {PRODUCT_TYPE_UNSPECIFIED, DIGITAL_KEY, DIRECT_TOP_UP}`, `Platform {PLATFORM_UNSPECIFIED, STEAM, PSN, XBOX, NINTENDO, EA, UBISOFT, OTHER}`. `Product{slug_id, name, type, platform, image_url, original_cents int32, final_cents int32, discount_percent int32, region_label, compatible bool}`. `LandingRow{key, title, repeated Product products}`, `Brand{slug, title, image_url}`, `Category{slug, title}`.

- [ ] **Step 1:** Write proto with protovalidate rules from Global Constraints (both fields `required`).
- [ ] **Step 2:** `buf lint && buf generate`. Expected: clean, files generated, `go build ./...` + `bun run build` pass.
- [ ] **Step 3:** Commit `feat(backend/api): add catalog service proto`.

### Task 3: Pricing + region logic (pure)

**Files:**
- Create: `backend/internal/catalog/pricing.go`, `pricing_test.go`, `region.go`, `region_test.go`

**Interfaces:**
- Produces:
  - `type Sale struct{ SellerID *uuid.UUID; Kind DiscountKind; Value int32; ProductIDs []uuid.UUID }`
  - `type Price struct{ OriginalCents, FinalCents, DiscountPercent int32 }`
  - `func BestPrice(productID, sellerID uuid.UUID, priceCents int32, sales []Sale) Price` (sales already filtered to active global)
  - `type Region struct{ Name string; Countries []string }`
  - `func RegionLabel(countries []string, regions []Region) string`
  - `func Compatible(countries []string, viewer string) bool`

- [ ] **Step 1: Failing tests (table-driven):**
  - no sales → `{1000,1000,0}`
  - percent 15 on 1018 → final `865` (1018×85/100=865.3→865), pct 15
  - percent rounding half-up: 25% of 1002 → `752` (751.5→752)
  - amount_off 500 on 300 → final `0`, pct 100
  - two sales (10% and amount_off 200 on 1000) → final 800, pct 20
  - seller-scoped sale for other seller → ignored
  - item-scoped sale not listing product → ignored; listing it → applied
  - RegionLabel: `[]`→`"GLOBAL"`; set-equal to EUROPE in different order→`"Europe"`; 3 codes →`"3 countries"`
  - Compatible: `[]`,"LT"→true; `["DE"]`,"LT"→false; `["LT"]`→true
- [ ] **Step 2:** `go test ./internal/catalog/` Expected: FAIL (undefined).
- [ ] **Step 3:** Implement. `discount_percent = round(100×(orig−final)/orig)`, 0 when orig=0.
- [ ] **Step 4:** Expected: PASS. Commit `feat(backend/catalog): add pricing and region label logic`.

### Task 4: CatalogService + integration + SQLi e2e

**Files:**
- Create: `backend/internal/catalog/service.go`, `backend/internal/catalog/service_integration_test.go`, `backend/internal/testdb/testdb.go` (testcontainers helper: start pg, goose up, seed, return pool), `backend/internal/sqli/sqli_integration_test.go`
- Modify: `backend/internal/server/server.go` (`New(gen, pool *pgxpool.Pool, opts)` registers `CatalogService`), `server_test.go`, `backend/cmd/server/main.go` (pgxpool from `DATABASE_URL`, fail fast if unset)

**Interfaces:**
- Consumes: Task 1 queries, Task 2 proto, Task 3 fns.
- Produces: `catalog.NewService(q *db.Queries, now func() time.Time) catalogv1.CatalogServiceServer`; `testdb.Start(t) *pgxpool.Pool`; `sqli.Payloads []string`.

- [ ] **Step 1: Failing integration tests** (`//go:build integration`), via real gRPC server on bufconn:
  - `GetLanding(LT)`: rows keys exactly `[recommended, top-games, best-selling-gift-cards, upcoming]`, each ≥10 products, positions ascending; brands non-empty, sorted by title.
  - `ListCategoryProducts("steam-gift-cards", LT)`: products sorted by name; a seeded product with active 15% sale has expected final_cents; no product appears twice.
  - `"empty-test-category"` → OK, 0 products.
  - `"no-such-category"` → `NOT_FOUND`.
  - `"Steam"`, `"steam-"`, 65×`a`, country `"lt"` → `INVALID_ARGUMENT`.
- [ ] **Step 2: Failing SQLi suite:** payloads `' OR '1'='1`, `x'; DROP TABLE products; --`, `steam-gift-cards' --`, `%' UNION SELECT slug_id FROM products --`, `steam’gift`, `steam\x00gift`, `1;SELECT pg_sleep(5)`, plus each as viewer_country. Snapshot `count(*)` of all 10 tables before; each call must be `INVALID_ARGUMENT` or `NOT_FOUND`; counts after equal snapshot. Table-driven over an `inputs` list `{name, call func(payload) error}` so new inputs append.
- [ ] **Step 3:** `go test -tags integration ./...` Expected: FAIL.
- [ ] **Step 4:** Implement service: load sales + regions once per request, map rows, convert NOT_FOUND from `pgx.ErrNoRows`. Wire main/server.
- [ ] **Step 5:** `go test ./... && go test -tags integration ./...` Expected: PASS. `gofmt -l .` empty, `go vet ./...` clean.
- [ ] **Step 6:** Commit `feat(backend/catalog): add catalog service with sqli e2e tests`.

### Task 5: Frontend catalog abstraction

**Files:**
- Create: `frontend/src/lib/catalog/{types.ts,grpc-source.ts,grpc-source.test.ts,memory-source.ts,format.ts,format.test.ts,index.ts}`
- Modify: `frontend/src/lib/grpc/client.ts` (`catalogClient()`), `frontend/.env.example` (`VIEWER_COUNTRY=LT`)

**Interfaces:**
- Produces:
  - `type ProductView = { slugId; name; platform: Platform; imageUrl: string|null; original: string; final: string; discountPercent: number; regionLabel: string; compatible: boolean }`
  - `type Platform = "steam"|"psn"|"xbox"|"nintendo"|"ea"|"ubisoft"|"other"`
  - `type LandingView = { rows: {key: string; title: string; products: ProductView[]}[]; brands: {slug; title; imageUrl}[] }`
  - `type CategoryView = { slug; title; products: ProductView[] }`
  - `interface CatalogSource` per spec
  - `formatEur(cents: number): string`
  - `getCatalog(): CatalogSource`, `viewerCountry(): string`
  - `createMemorySource(data: {landing: LandingView; categories: CategoryView[]}): CatalogSource`

- [ ] **Step 1: Failing tests:** `formatEur(1018)==="€10.18"`, `formatEur(0)==="€0.00"`, `formatEur(123456)==="€1,234.56"`; grpc-source with fake client: maps enum `PLATFORM_PSN`→`"psn"`, NOT_FOUND `ConnectError`→`null`, `Code.Unavailable`→rejects.
- [ ] **Step 2:** `bun run test` Expected: FAIL.
- [ ] **Step 3:** Implement; `grpc-source` takes client via factory param for testing (`createGrpcSource(client = catalogClient())`). Update `dict.platforms` keys + `PlatformStrip` for new `Platform` union (replace `steamGift` with `ea`/`ubisoft`/`other`).
- [ ] **Step 4:** Expected: PASS, `bun run lint` clean. Commit `feat(frontend/catalog): add catalog source abstraction`.

### Task 6: Landing from DB

**Files:**
- Modify: `frontend/src/app/[lang]/page.tsx`, `page.test.tsx`, `components/landing/{ProductRow,ProductCard,ProductCard.test,BrandTile}.tsx`, dictionary (`home.best-selling-gift-cards` keys to match collection keys)
- Delete: `frontend/src/lib/mock/landing.ts`

**Interfaces:** Consumes Task 5 `getCatalog`, `ProductView`, `LandingView`.

- [ ] **Step 1: Failing tests:** page test with `vi.mock("@/lib/catalog")` → memory source: renders 4 row headings from dictionary in order, eGift row between top-games and best-selling links each brand to `/en/{slug}`; ProductCard shows name, `€10.18`, `-15%`, region label, incompatible state; dict title missing → DB title used.
- [ ] **Step 2:** Expected FAIL. **Step 3:** Implement (name replaces skeleton bars; image + cashback stay placeholders). **Step 4:** PASS + lint. Commit `feat(frontend/landing): render landing rows from catalog`.

### Task 7: Category page

**Files:**
- Create: `frontend/src/app/[lang]/[category]/page.tsx`, `page.test.tsx`, `frontend/src/i18n/reserved-slugs.ts`
- Modify: `[...rest]` stays for 2+ segments (move to cover only deeper paths — `[category]/[...rest]/page.tsx`); dictionary `category.empty`.

- [ ] **Step 1: Failing tests:** `login` → `notFound()`; source returns null → `notFound()`; invalid slug `Steam` → `notFound()` without calling source; products → grid of cards with title heading; empty → "No products yet"; source throws → page rejects.
- [ ] **Step 2:** FAIL. **Step 3:** Implement; local regex check mirrors proto before calling. Grid `grid-cols-2 md:grid-cols-3 lg:grid-cols-4 desk:grid-cols-5`. **Step 4:** PASS, `bun run build` passes. Commit `feat(frontend/catalog): add category listing page`.

### Task 8: CI

**Files:** Create `.github/workflows/ci.yml`.

- [ ] **Step 1:** Jobs per spec (`proto`, `backend`, `frontend`), triggers `pull_request` + `push` on `dev`, `prod`. Use `bufbuild/buf-action`, `actions/setup-go` (go-version-file), `oven-sh/setup-bun`, `sqlc-dev/setup-sqlc` + `sqlc diff`.
- [ ] **Step 2:** Push branch (ask user first), `gh run watch`. Expected: all 3 jobs green.
- [ ] **Step 3:** Commit `ci(repo/ci): run full test suite on pull requests`.
