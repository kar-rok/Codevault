# Production Deploy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the Go gRPC backend as a self-migrating, self-seeding, key-protected Docker image, and wire the Vercel frontend and a semver release Action to it.

**Architecture:** Migrations and seed are embedded in the binary (`backend/db` package `dbfiles`). A new `internal/bootstrap` runs wait → advisory lock → goose up → seed-if-version-was-0 before serving. A new `internal/clientauth` unary+stream interceptor checks `x-client-id` / `x-client-key` metadata against SHA-256 hashes from env. The frontend transport adds those headers plus the Cloudflare UA/header. A GitHub Action on `prod` tags and releases.

**Tech Stack:** Go 1.x, pgx/v5, goose v3 (`goose.NewProvider`), grpc-go interceptors, Docker multi-stage (distroless static), Connect-node, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-02-production-deploy-design.md`

## Global Constraints

- Auth off only when no keys configured AND `APP_ENV != "production"`; production with no keys → startup error, exit non-zero.
- Health (`/grpc.health.v1.Health/*`) is the only unauthenticated call when auth is on.
- Seed only when goose version was 0 before this startup; never on redeploy. Migrate+seed under one Postgres advisory lock.
- Migration or seed failure → `run()` returns error, process exits non-zero, server never listens.
- No key, hash or secret in repo or logs. Log client *name* only.
- Reflection only when `APP_ENV == "development"` (unchanged).
- Frontend in production (`NODE_ENV === "production"`) throws if `BACKEND_GRPC_URL` or `BACKEND_CLIENT_KEY` missing.
- `make dev` / `docker-compose.yml` local flow unchanged; auth off locally by default.
- Commits: `<type>(<project>/<area>): <summary>` + `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Use own ports only for any manual run (gRPC 3124, Postgres 55432); never touch 5432/6379; never `pkill -f`.

### Env contract (fixed here)

| Var | Side | Format |
|---|---|---|
| `APP_ENV` | backend | `production` / `development` |
| `DATABASE_URL`, `REDIS_URL`, `GRPC_ADDR` | backend | unchanged |
| `SEED_ON_FIRST_RUN` | backend | default on; `false` skips seeding a fresh DB |
| `CLIENT_KEYS` | backend | `name:role:sha256hex[,name:role:sha256hex…]`; same name may repeat (rotation) |
| `BACKEND_GRPC_URL` | frontend | `https://api.example.com` |
| `BACKEND_CLIENT_ID` | frontend | default `frontend` |
| `BACKEND_CLIENT_KEY` | frontend | plain key |
| `BACKEND_USER_AGENT` | frontend | optional; sent as `user-agent` |
| `BACKEND_WAF_HEADER` | frontend | optional, `name:value`, e.g. `x-codevault-edge:abc` |

Metadata names: `x-client-id`, `x-client-key`. Roles: only `frontend` (all RPCs).

## Review Focus

1. Two containers start at once on an empty DB → exactly one seeds; the other sees version > 0 after the lock and skips.
2. Redeploy with one new migration on a seeded DB → migration applied, data untouched, no seed.
3. A malformed `CLIENT_KEYS` entry (missing part, non-hex, wrong length, unknown role) → startup error, not silently skipped.
4. Wrong key for a valid client id, and a valid key sent under another client id → `UNAUTHENTICATED`, same message as unknown id (no oracle).
5. Streaming health `Watch` and any streaming RPC go through the stream interceptor too (health exempt, others gated).

---

### Task 1: Embedded migrations + seed and bootstrap

**Files:**
- Create: `backend/db/embed.go` (package `dbfiles`)
- Create: `backend/internal/bootstrap/bootstrap.go`
- Create: `backend/internal/bootstrap/bootstrap_integration_test.go` (`//go:build integration`)
- Modify: `backend/internal/testdb/testdb.go` — use `dbfiles.Migrations` instead of a disk path if it reads one.

**Interfaces:**
- Produces: `dbfiles.Migrations fs.FS` (rooted so goose sees `*.sql` at top: `fs.Sub(embedded, "migrations")`), `dbfiles.Seed string`.
- Produces: `bootstrap.Run(ctx context.Context, dsn string, opts bootstrap.Options) error`; `type Options struct { WaitTimeout time.Duration; Seed bool }` (Seed false lets tests and `make dev` skip seeding — main passes `true`).
- Produces: `bootstrap.WaitForDB(ctx, dsn, timeout) error`.

- [ ] **Step 1: Write failing integration tests** (testcontainers via existing `testdb` helpers for a fresh empty container, no migrations applied):
  - `TestRunFreshDatabaseMigratesAndSeeds`: after `Run`, goose version == latest migration number; `SELECT count(*) FROM products` > 0.
  - `TestRunSeededDatabaseDoesNotReseed`: Run once; `DELETE FROM products WHERE slug_id = (SELECT slug_id FROM products LIMIT 1)`; Run again; count is one less than after first run.
  - `TestRunConcurrentStartsSeedOnce`: two `Run` in goroutines on a fresh DB; both nil; `SELECT count(*) FROM vendors` equals the seed's vendor count (seed would fail or double on second run if both seeded — assert count equals value after a single sequential run on another fresh DB, or the literal from seed.sql).
  - `TestRunFailsOnBadMigrationDB`: dsn to closed port with `WaitTimeout: 2*time.Second` → non-nil error.
- [ ] **Step 2: Run** `go test -tags integration ./internal/bootstrap/...` → FAIL (package missing).
- [ ] **Step 3: Implement.** `db/embed.go`: `//go:embed migrations/*.sql` and `//go:embed seed/seed.sql`. `bootstrap.Run`: `WaitForDB` (ping loop, 1s backoff, until timeout) → open `*sql.DB` via pgx stdlib → `pg_advisory_lock(<const int64>)` on one dedicated `*sql.Conn`, deferred unlock → `goose.NewProvider(goose.DialectPostgres, db, dbfiles.Migrations)`, `GetDBVersion` → `Up` → if version-before == 0 && opts.Seed: exec `dbfiles.Seed` (it carries its own BEGIN/COMMIT) on the same conn. Log `bootstrap: migrated v%d→v%d` and `bootstrap: seeded`.
- [ ] **Step 4: Run** `go test -tags integration ./internal/bootstrap/... ./internal/testdb/...` → PASS; `go vet ./... && gofmt -l .` clean.
- [ ] **Step 5: Commit** `feat(backend/bootstrap): migrate and seed on startup from embedded files`

### Task 2: Client auth interceptor

**Files:**
- Create: `backend/internal/clientauth/clientauth.go`, `clientauth_test.go`
- Modify: `backend/internal/server/server.go` (Options gets `Auth *clientauth.Authenticator`; chain auth before protovalidate, unary and stream)
- Modify: `backend/internal/server/server_test.go`

**Interfaces:**
- Produces: `clientauth.Parse(spec string) (*Authenticator, error)` (empty spec → `nil, nil`); `(*Authenticator).Unary() grpc.UnaryServerInterceptor`; `Stream() grpc.StreamServerInterceptor`; `clientauth.ClientFrom(ctx) (Client, bool)` with `Client{Name, Role string}`.
- Produces: `clientauth.FromEnv(appEnv, spec string) (*Authenticator, error)` — error `"CLIENT_KEYS must be set in production"` when appEnv=="production" and spec empty.

- [ ] **Step 1: Failing unit tests:**
  - `TestParseRejectsMalformed`: table of `"frontend"`, `"frontend:frontend"`, `"frontend:frontend:zz"`, `"frontend:frontend:" + 63 hex`, `"frontend:admin:"+64hex` → error each.
  - `TestParseAllowsRotation`: two entries same name → both keys accepted.
  - `TestFromEnvProductionRequiresKeys`: `FromEnv("production","")` errors; `FromEnv("development","")` → nil, nil.
  - In `server_test` (bufconn): `TestAuthRejectsMissingKey`, `TestAuthRejectsWrongKey`, `TestAuthRejectsKeyUnderOtherClient` → `codes.Unauthenticated`, message `"unauthenticated"` for all three; `TestAuthAllowsHealthWithoutKey` (Check + Watch first message); `TestAuthAllowsValidKey` on RandomNumberService; `TestNoAuthWhenNil` keeps old tests passing.
- [ ] **Step 2: Run** `go test ./internal/clientauth/... ./internal/server/...` → FAIL.
- [ ] **Step 3: Implement.** Hash = `sha256.Sum256([]byte(key))`; compare each stored hash for the id with `subtle.ConstantTimeCompare`. Exempt `strings.HasPrefix(fullMethod, "/grpc.health.v1.Health/")`. Put `Client` in ctx. Never log key.
- [ ] **Step 4: Run** tests → PASS; vet/gofmt clean.
- [ ] **Step 5: Commit** `feat(backend/auth): client key interceptor with roles`

### Task 3: Wire main, Dockerfile, healthcheck

**Files:**
- Modify: `backend/cmd/server/main.go`
- Create: `backend/cmd/healthcheck/main.go` (dials `GRPC_ADDR` or `localhost:50051` plaintext, calls Health.Check, exit 0 iff SERVING, 3s timeout)
- Create: `backend/Dockerfile`, `backend/.dockerignore`
- Modify: `backend/.env.example` (add `CLIENT_KEYS=` with comment), `backend/Makefile` (add `docker-build` target: `docker build -t codevault-backend .`)

**Interfaces:** Consumes `bootstrap.Run`, `clientauth.FromEnv`.

- [ ] **Step 1:** In `run()`: `clientauth.FromEnv(os.Getenv("APP_ENV"), os.Getenv("CLIENT_KEYS"))` first (fail fast); then `bootstrap.Run(ctx, dsn, bootstrap.Options{WaitTimeout: 60*time.Second, Seed: os.Getenv("SEED_ON_FIRST_RUN") != "false"})`; pass `Auth` to `server.Options`. Log `client auth: on (N clients)` / `client auth: off`.
- [ ] **Step 2:** Dockerfile: `golang:<go.mod version>-alpine` builder, `CGO_ENABLED=0 go build -trimpath -ldflags="-s -w"` both `./cmd/server` and `./cmd/healthcheck`; runtime `gcr.io/distroless/static-debian12:nonroot`; `ENV APP_ENV=production GRPC_ADDR=:50051`; `EXPOSE 50051`; `HEALTHCHECK --interval=10s --timeout=5s --start-period=60s --retries=3 CMD ["/healthcheck"]`; `ENTRYPOINT ["/server"]`.
- [ ] **Step 3: Verify** `docker build -t codevault-backend:test backend` succeeds. Then on own ports: start `postgres:17` as `cv-deploy-pg` on 55432; `docker run --rm -d --name cv-deploy-be --network host -e DATABASE_URL=postgres://...@localhost:55432/... -e GRPC_ADDR=:3124 -e CLIENT_KEYS=frontend:frontend:$(printf test | sha256sum | cut -c1-64) codevault-backend:test`. Expected: logs show migrated v0→vN, seeded, listening; `docker inspect` health → `healthy`; restart container → logs show no `seeded`. Run without `CLIENT_KEYS` → container exits non-zero with the production error. Remove only `cv-deploy-*` containers.
- [ ] **Step 4:** `go vet ./... && go test ./...` PASS.
- [ ] **Step 5: Commit** `build(backend/deploy): dockerfile with startup migrate, seed and auth`

### Task 4: Frontend transport metadata + prod guard

**Files:**
- Modify: `frontend/src/lib/grpc/client.ts`
- Create: `frontend/src/lib/grpc/config.ts`, `config.test.ts`
- Modify: `frontend/.env.example` (if exists; else create) with the env contract vars

**Interfaces:**
- Produces: `backendConfig(env: NodeJS.ProcessEnv): { baseUrl: string; headers: Record<string,string> }` — throws `Error("BACKEND_GRPC_URL and BACKEND_CLIENT_KEY must be set in production")` when `env.NODE_ENV==="production"` and either missing.

- [ ] **Step 1: Failing tests** (`// @vitest-environment node`):
  - dev, empty env → `{ baseUrl: "http://localhost:50051", headers: {} }`.
  - production missing URL → throws; missing key → throws.
  - full env → headers `{ "x-client-id": "frontend", "x-client-key": "k", "user-agent": "UA", "x-codevault-edge": "abc" }` from `BACKEND_WAF_HEADER="x-codevault-edge:abc"`.
  - key set without `BACKEND_CLIENT_ID` → id `frontend`.
- [ ] **Step 2: Run** `bun run test src/lib/grpc` → FAIL.
- [ ] **Step 3: Implement** `config.ts`; in `client.ts` `backendTransport()` uses it and adds an interceptor `(next) => (req) => { for (const [k,v] of Object.entries(headers)) req.header.set(k, v); return next(req); }`. Call lazily (inside `backendTransport`), so build-time page generation without env doesn't throw unless it actually calls the backend.
- [ ] **Step 4: Run** `bun run lint && bun run test && bun run build` → PASS.
- [ ] **Step 5: Commit** `feat(frontend/grpc): send client key and edge headers to the backend`

### Task 5: Release Action

**Files:**
- Create: `.github/workflows/release.yml`
- Create: `scripts/next-version.sh` + `scripts/next-version.test.sh`

**Interfaces:** `scripts/next-version.sh <last-tag-or-empty>` reads commit subjects on stdin, prints next version (no `v`).

- [ ] **Step 1: Failing test script** asserting: (`""`, any) → `0.1.0`; (`v0.1.0`, `fix(a/b): x`) → `0.1.1`; (`v0.1.0`, `feat(a/b): x`) → `0.2.0`; (`v0.1.0`, `feat(a/b)!: x`) → `0.2.0`; (`v1.0.0`, `feat(a/b)!: x`) → `2.0.0`; (`v0.1.0`, `Merge pull request #1…` + `docs(a/b): x`) → `0.1.1`.
- [ ] **Step 2: Run** `bash scripts/next-version.test.sh` → FAIL.
- [ ] **Step 3: Implement** script; workflow: `on: push: branches: [prod]`, `permissions: contents: write`, checkout `fetch-depth: 0`, `last=$(git describe --tags --abbrev=0 --match 'v*' 2>/dev/null || true)`, subjects `git log --no-merges --format=%s ${last:+$last..}HEAD`, skip if none, `gh release create "v$next" --target "$GITHUB_SHA" --title "v$next" --notes "<bullet list of subjects>"` with `GH_TOKEN: ${{ github.token }}`. Add a CI step running the test script in `ci.yml` (`repo` job or in backend job).
- [ ] **Step 4: Run** test script → PASS; `actionlint` if installed.
- [ ] **Step 5: Commit** `ci(repo/release): tag and release semver on push to prod`

### Task 6: Deploy guide

**Files:** Create `docs/deploy.md`.

- [ ] **Step 1:** Write sections: Overview (network path h2c → Coolify proxy TLS → Cloudflare gRPC → Vercel), Coolify app (Dockerfile `backend/Dockerfile`, base dir `backend`, port 50051, env table, internal hostnames for PG/Redis, health), generating a key (`openssl rand -hex 32`, then `printf %s "$KEY" | sha256sum`), Cloudflare (DNS proxied, Network → gRPC on, WAF custom rule: block when UA ≠ value or header missing, health exempt not needed — WAF only), Vercel (root `frontend`, production branch `prod`, env vars), Release flow (dev → PR → prod, Action tags, 1.0.0 by hand: `gh release create v1.0.0`), Known limits (in-memory sessions/nonce across instances).
- [ ] **Step 2:** Check every env var in the contract table appears; every command copy-pasteable.
- [ ] **Step 3: Commit** `docs(repo/deploy): coolify, cloudflare and vercel deploy guide`
