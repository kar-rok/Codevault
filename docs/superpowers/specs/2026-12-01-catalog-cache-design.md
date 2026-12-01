# Catalog Redis cache — design

Project 1 of 2. Project 2 (product page with offers, `/store/{category}`
routes) builds on this cache and follows after.

## Intent

Landing and category pages hit Postgres on every request (collections,
brands, category products, active sales, regions). The data changes rarely
(it is a seeded mock CMS). Cache it in Redis so repeated page loads don't
query the database every time. Prices must stay correct as sales start and
end.

## Goals

- Landing (`GetLanding`) and category (`ListCategoryProducts`) served from
  Redis on a warm cache: zero Postgres queries.
- Prices, discounts and compatibility stay computed per request.
- A sale starting or ending shows up within 60 s.
- `make db-seed` / `make db-reset` leave no stale cache behind.
- Pattern reusable by project 2 (product page).

## Non-goals

- Caching in the frontend (Next.js) — unchanged.
- Product page, offers, `/store` routes (project 2).
- Write-path invalidation (no admin/CMS writes exist; seed is the only
  writer).
- Cache metrics/dashboards.

## Anti-goals

- A page failing because Redis is down or slow.
- A viewer seeing a sale price after the sale ended (beyond 60 s), or
  another viewer's country compatibility.
- Cache keys built from unvalidated input (slugs reach the cache only after
  protovalidate, same as Postgres today).

## Approaches

- **A. Cache-aside on raw query results, price per request (picked).** Cache
  the database rows (collection items, brands, category + its products,
  active sales, regions) as JSON. The service keeps doing pricing, region
  labels and compatibility on every request. Correct for time-bound sales
  and per-viewer country; pricing is cheap once data is in memory.
- B. Cache the finished gRPC response per (endpoint, slug, country).
  Rejected: final prices embed time-bound sales, and country multiplies keys.
- C. In-process memory cache. Rejected by the engineer: Redis chosen, shared
  across backend instances.

## Design (engineer decisions + proposals accepted in conversation)

### Data access seam

Introduce in `internal/catalog` a small interface the service reads through:

```go
type Store interface {
    LandingItems(ctx) ([]db.ListCollectionProductsRow, error)
    Brands(ctx) ([]db.ListBrandsRow, error)
    CategoryPage(ctx, slug) (CategoryPage, error)       // category + products; pgx.ErrNoRows when missing
    Sales(ctx, now) ([]SaleRow, error)                   // not yet ended, with starts_at/ends_at
    Regions(ctx) ([]db.Region, error)
}
```

(Exact row type names follow the generated sqlc code.)

- `pgStore`: thin wrapper over `*db.Queries`.
- `cachedStore`: wraps any `Store` with Redis cache-aside.
- `NewService(store Store, now func() time.Time)`.

### Keys and TTLs

| Key | Value | TTL |
|---|---|---|
| `catalog:v1:landing-items` | collection product rows | 10 min |
| `catalog:v1:brands` | brand rows | 10 min |
| `catalog:v1:category:{slug}` | category row + its product rows, or a "missing" marker | 10 min (missing: 30 s) |
| `catalog:v1:sales` | sales not yet ended, with their windows | 60 s |
| `catalog:v1:regions` | region rows | 10 min |

- Values are JSON. `v1` is bumped when a cached shape changes (project 2
  will).
- Category and its products are one entry keyed by slug (external id):
  one lookup per category page. (Builder-check call.)
- Sales are cached with `starts_at`/`ends_at` and filtered against the
  request's `now` in Go, so a sale starts/ends exactly on time; the 60 s
  TTL only bounds how fast a newly added sale appears. Needs a new sqlc
  query (sales with `ends_at > now`, windows included) — query change
  only, no schema change. (Builder-check call.)
- Missing categories are cached briefly so repeated bad slugs don't each
  hit Postgres; protovalidate already bounds slug format and length.

### Failure behaviour

- Redis get errors and timeouts (50 ms per call): log, read Postgres,
  return normally.
- Cache writes are fire-and-forget (background, 50 ms timeout): a miss
  never waits on Redis twice. No circuit breaker. (Builder-check call.)
- Corrupt/undecodable cached value: log, treat as a miss, overwrite.
- `REDIS_URL` unset: no caching (service uses `pgStore` directly), logged at
  startup. Lets tests and tooling run without Redis.

### Infra

- `docker-compose.yml`: `redis` service (`redis:8`, port 6379,
  healthcheck `redis-cli ping`).
- `REDIS_URL` in `backend/.env.example` (`redis://localhost:6379/0`);
  Makefile default like `DATABASE_URL`.
- `make db-up` starts Postgres and Redis. `make db-seed` (and so
  `db-reset`) runs `FLUSHDB` on Redis after loading the seed.
- Go client: `github.com/redis/go-redis/v9`.

### Tests

- Unit (`cachedStore` with a fake inner `Store` + real Redis via
  testcontainers, integration tag):
  - miss → reads inner, stores; second call → served from Redis, inner not
    called.
  - missing category cached as missing, expires after its TTL.
  - Redis stopped/unreachable → results still returned from inner.
  - corrupt value → treated as miss.
- Service integration (Postgres + Redis containers): landing and category
  responses identical with and without cache; warm cache serves with the
  Postgres pool closed for those calls; with a warm cache, moving the
  injected `now` past a sale's `ends_at` drops the discount immediately.
- SQLi suite: runs against the cached service too (slugs flow into cache
  keys); table counts unchanged, Redis keys only under `catalog:v1:`.
- CI: Redis service container or testcontainers (backend job).

## Left to the builder

- Exact package/file split inside `internal/catalog` (e.g. `store.go`,
  `cache.go`).
- TTLs as struct config with the defaults above (tests override).
- Logging format (existing `log` package).
