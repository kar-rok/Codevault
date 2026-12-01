# Catalog Redis Cache Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Serve landing and category pages from Redis (cache-aside on raw rows) with prices still computed per request.

**Architecture:** `catalog.Service` reads through a new `Store` interface. `pgStore` wraps sqlc `*db.Queries`; `cachedStore` wraps any `Store` with go-redis cache-aside (JSON values, 50 ms timeouts, fire-and-forget writes). `main.go` picks cached or plain by `REDIS_URL`.

**Tech Stack:** Go, pgx/sqlc, goose, `github.com/redis/go-redis/v9`, testcontainers-go (`modules/redis`).

**Spec:** `docs/superpowers/specs/2026-12-01-catalog-cache-design.md`

## Global Constraints

- Keys: `catalog:v1:landing-items`, `catalog:v1:brands`, `catalog:v1:category:{slug}`, `catalog:v1:sales`, `catalog:v1:regions`.
- TTLs (defaults, struct config): 10 min; category missing marker 30 s; sales 60 s.
- Redis get/set timeout 50 ms each. Writes in background goroutine. No circuit breaker.
- Corrupt value → log, miss, overwrite.
- `REDIS_URL` unset → plain `pgStore`, logged at startup.
- No schema change. New sqlc query only. Queries via sqlc only.
- `_id` never leaves backend (cached internally is fine; never in responses/logs to clients).
- Commits: `<type>(backend/<area>): <summary>`, on `feat/ISSUE-<id>`.

## Review Focus

1. Slug with Redis-special chars (`*`, spaces, `\n`) → protovalidate rejects before cache; SQLi suite asserts keys only under `catalog:v1:` (Task 5).
2. Sale starts between cache fill and request → filtered by `now` in Go: sale must apply once `starts_at <= now` (Task 1 pgStore test + Task 4).
3. Redis slow (not down) → request still returns < ~100 ms over Postgres time (Task 3 "unreachable" test uses black-hole addr).
4. Empty category (exists, zero products) cached as existing, not missing (Task 3).
5. Request ctx cancelled → background write uses `context.WithoutCancel`, not request ctx (Task 3).

---

### Task 1: Store seam + pgStore + new sales query

**Files:**
- Modify: `backend/db/queries/catalog.sql` (add `ListUpcomingGlobalSales`), regenerate `internal/db`
- Create: `backend/internal/catalog/store.go`
- Modify: `backend/internal/catalog/service.go`, `backend/internal/testdb/testdb.go`, `backend/cmd/server/main.go`
- Test: `backend/internal/catalog/service_integration_test.go`

**Interfaces:**
- Produces:
  ```go
  type CategoryPage struct { Category db.GetCategoryBySlugRow; Products []db.ListCategoryProductsRow }
  type SaleRow struct { db.ListUpcomingGlobalSalesRow } // or alias; has StartsAt, EndsAt time.Time
  type Store interface {
      LandingItems(ctx context.Context) ([]db.ListCollectionProductsRow, error)
      Brands(ctx context.Context) ([]db.ListBrandsRow, error)
      CategoryPage(ctx context.Context, slug string) (CategoryPage, error) // pgx.ErrNoRows if missing
      Sales(ctx context.Context, now time.Time) ([]db.ListUpcomingGlobalSalesRow, error)
      Regions(ctx context.Context) ([]db.ListRegionsRow, error)
  }
  func NewPGStore(q *db.Queries) Store
  func NewService(store Store, now func() time.Time) *Service
  ```
- `ListUpcomingGlobalSales`: same as `ListActiveGlobalSales` but `WHERE kind='global' AND ends_at > now`, selecting `starts_at, ends_at`. Remove `ListActiveGlobalSales` if unused.
- `pricer` keeps only sales with `StartsAt <= now < EndsAt`.

- [ ] **Step 1:** Add integration subtest `"future sale not applied until start"`: seed-independent — insert via pool a global sale with `starts_at = now+1h` on a known product, call with injected `now` (testdb gets a `CatalogClientAt(t, pool, now func() time.Time)` helper); assert no discount; advance now past start → discount present.
- [ ] **Step 2:** Run `go test -tags integration ./internal/catalog/ -run TestCatalogService` → FAIL (helper missing).
- [ ] **Step 3:** Add query, `make sqlc`, write `store.go`, switch `Service` to `Store`, update `testdb.CatalogClient` and `main.go` to `NewService(catalog.NewPGStore(db.New(pool)), time.Now)`.
- [ ] **Step 4:** `go test ./... && go test -tags integration ./...` → PASS (all existing tests unchanged).
- [ ] **Step 5:** Commit `refactor(backend/catalog): read catalog through store interface`.

### Task 2: Redis infra

**Files:** `docker-compose.yml`, `backend/Makefile`, `backend/.env.example`, `backend/go.mod`

- [ ] **Step 1:** compose `redis` service: `image: redis:8`, `ports: ["6379:6379"]`, healthcheck `["CMD", "redis-cli", "ping"]` interval 2s retries 15.
- [ ] **Step 2:** Makefile: `REDIS_URL ?= redis://localhost:6379/0`; `db-up` → `up -d --wait postgres redis`; `db-seed` appends `docker compose -f ../docker-compose.yml exec -T redis redis-cli FLUSHDB`. `.env.example` gains `REDIS_URL=redis://localhost:6379/0`.
- [ ] **Step 3:** `go get github.com/redis/go-redis/v9 github.com/testcontainers/testcontainers-go/modules/redis`.
- [ ] **Step 4:** Verify `make db-up && make db-seed` → both healthy, seed prints FLUSHDB `OK`.
- [ ] **Step 5:** Commit `build(backend/cache): add redis service and client`.

### Task 3: cachedStore

**Files:**
- Create: `backend/internal/catalog/cache.go`, `backend/internal/catalog/cache_integration_test.go`
- Create: `backend/internal/testredis/testredis.go` (`Start(t) *redis.Client` via testcontainers `redis:8`)

**Interfaces:**
- Produces:
  ```go
  type CacheTTL struct { Default, Missing, Sales, Timeout time.Duration }
  var DefaultCacheTTL = CacheTTL{10*time.Minute, 30*time.Second, 60*time.Second, 50*time.Millisecond}
  func NewCachedStore(inner Store, rdb *redis.Client, ttl CacheTTL) Store
  ```
- Missing marker: JSON `{"missing":true}` envelope; hit returns `pgx.ErrNoRows`.
- `Sales` caches all upcoming rows (fetched with the miss's `now`), returns them unfiltered; Service filters.
- Writes: `go func(){ ctx,cancel := context.WithTimeout(context.WithoutCancel(ctx), ttl.Timeout); ... }()`.

Tests (fake inner counting calls per method):
- [ ] **Step 1:** Write `TestCachedStore` subtests:
  - `miss then hit`: LandingItems twice → equal results, inner calls == 1 (poll `EXISTS` up to 1 s before 2nd call since write is async). Same for Brands, Regions, Sales, CategoryPage.
  - `key names`: after fills, `KEYS *` == the five spec keys (category with test slug).
  - `missing category`: inner returns ErrNoRows → `errors.Is(err, pgx.ErrNoRows)` twice, inner calls 1; with `Missing: 200ms`, after 300 ms inner calls 2.
  - `empty category cached as existing`: inner returns page with 0 products → second call no error, 0 products.
  - `redis unreachable`: client to `127.0.0.1:1`... plus a black-hole `10.255.255.1:6379` case → results from inner, call duration < 500 ms.
  - `corrupt value`: `SET catalog:v1:brands "{"` → result from inner, key overwritten with valid JSON.
  - `cancelled request ctx`: cancel ctx right after return → key still written.
- [ ] **Step 2:** `go test -tags integration ./internal/catalog/ -run TestCachedStore` → FAIL (undefined).
- [ ] **Step 3:** Implement `cache.go`. Generic helper `getOrLoad[T any](ctx, key string, ttl time.Duration, load func() (T, error)) (T, error)`.
- [ ] **Step 4:** Rerun → PASS. `go vet ./...` clean.
- [ ] **Step 5:** Commit `feat(backend/catalog): add redis cache-aside store`.

### Task 4: Wiring + service-level cache tests

**Files:** `backend/cmd/server/main.go`, `backend/internal/testdb/testdb.go`, `backend/internal/catalog/service_integration_test.go`

- [ ] **Step 1:** Add `TestCatalogServiceCached`:
  - landing (`LT`) and category `games` responses `proto.Equal` between plain and cached clients.
  - warm cache (call once, wait for keys), `pool.Close()` on the cached client's own pool → landing and `games` still OK.
  - warm cache with sale active at injected `now`; set `now` past `ends_at` → discount gone without flushing Redis.
- [ ] **Step 2:** Run → FAIL (no cached client helper).
- [ ] **Step 3:** `testdb.CachedCatalogClient(t, pool, rdb, now)`. `main.go`: if `REDIS_URL` set → `redis.ParseURL`, `NewCachedStore(..., DefaultCacheTTL)`, log `catalog cache: redis`; else log `catalog cache: disabled (REDIS_URL unset)`. Close client on shutdown.
- [ ] **Step 4:** `go test -tags integration ./...` → PASS.
- [ ] **Step 5:** Commit `feat(backend/catalog): serve catalog through redis when configured`.

### Task 5: SQLi suite on cached service + CI

**Files:** `backend/internal/sqli/sqli_integration_test.go`, `.github/workflows/ci.yml` (only if testcontainers Redis needs anything extra; Docker is already used for Postgres)

- [ ] **Step 1:** Run existing payload loop against both plain and cached clients (table-driven). After the loop assert table counts unchanged and every `KEYS *` entry starts with `catalog:v1:`.
- [ ] **Step 2:** Run → FAIL before helper use compiles / PASS after; confirm counts assertion executed for both.
- [ ] **Step 3:** `go test ./... && go test -tags integration ./...` → PASS.
- [ ] **Step 4:** Commit `test(backend/sqli): run injection suite against cached catalog`.
