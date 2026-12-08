# Stream G: IGDB Backfill Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The backend fills IGDB data (cover, summary, release date, publisher, developers) for every game not yet checked, in the background after migrate/seed on each start, replacing the hand-run `cmd/igdb-import` tool.

**Architecture:** Migration 0013 adds `products.igdb_checked_at`. The IGDB client, rate limiter, cover fetch and R2 uploader move from `cmd/igdb-import` to `internal/igdb`, plus a `Backfill` that writes products directly under a try-advisory-lock. `cmd/server` starts it in a goroutine when the Twitch and R2 keys are set.

**Tech Stack:** Go, pgx/sqlc, goose, testcontainers, the S3 client already in go.mod.

**Spec:** `docs/superpowers/specs/2026-12-08-igdb-backfill-design.md` (read it first).

## Global Constraints

- Branch `feat/ISSUE-38` only. Commits `<type>(<project>/<area>): <summary>` (project ∈ frontend/backend/repo) ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never push, amend or rebase.
- Never touch ports 3000, 5432, 6379, 50051; never `pkill -f`. testcontainers / `cv-audit` only. Never `make db-seed` on the dev DB.
- Schema: only migration `0013` exactly as in the spec. Anything else: stop and ask. `make sqlc` in `backend/`.
- Tests never call real IGDB/Twitch/R2: recorded fixtures (`cmd/igdb-import/testdata` moves to `internal/igdb/testdata`), fake `Doer`, fake `Uploader`, fake clock.
- No new dependencies. Logs carry slug + error class only: never keys, tokens, DSNs, response bodies.
- `export PATH=$HOME/go/bin:$PATH`; `rtk proxy grep` for raw grep; follow `database`, `code-conventions`, `git-workflow` skills.

## Review Focus

1. **Two replicas start together** → one backfills, the other returns at once; neither blocks startup. → Task 2 test `TestBackfillSingleRunner` (hold the lock on another conn, `Backfill` returns `Result{Skipped: true}`, nil error).
2. **IGDB 429/5xx or token failure mid-run** → products already done stay done; the failing one and the rest stay unchecked; error returned, server keeps serving. → Task 2 test `TestBackfillStopsOnTransientError`.
3. **Cover upload succeeds but DB update fails / process killed between** → the next start redoes the product (same key `covers/<slug>.webp` overwritten), no orphan check mark without the image. → Task 2: the UPDATE runs only after the upload; covered by `TestBackfillStopsOnTransientError` with a failing uploader (product unchecked).
4. **IGDB summary with `'`, `;--`, `<script>`** → stored verbatim through query params, rendered escaped. → Task 2 test `TestBackfillStoresTextVerbatim`.
5. **Partial keys set** (e.g. Twitch set, `R2_BUCKET` missing) → one log line naming which group is missing (not values), skip, server starts. → Task 3 test `TestBackfillConfigFromEnv`.

---

### Task 1: Migration 0013 and the `internal/igdb` package

**Files:** Create `backend/db/migrations/0013_igdb_checked.sql`; move `cmd/igdb-import/{igdb.go,upload.go,igdb_test.go,testdata/}` → `backend/internal/igdb/` (package `igdb`, export what `Backfill` and `cmd/server` need). Modify `backend/db/queries/catalog.sql`: replace `ListCategoryProductNames` with `ListUncheckedGames` and add `SetProductIGDB`, `MarkProductIGDBChecked`. Regenerate `internal/db`.

**Interfaces:** Produces `igdb.NewClient(doer Doer, clientID, clientSecret string) *Client` (`Token`, `FindGame(ctx, name) (*Game, error)`), `igdb.FetchCover(ctx, doer, imageID) ([]byte, error)`, `igdb.Uploader` interface + `igdb.NewR2Uploader(R2Config) Uploader`, `igdb.R2Config{Endpoint, AccessKeyID, SecretAccessKey, Bucket}`.
Queries: `ListUncheckedGames(category) → [{slug, name}]` (`igdb_checked_at IS NULL`, ordered by name, slug); `SetProductIGDB(slug, image_key, description, release_date, publisher, developers)` using `COALESCE(sqlc.narg(x), x)` so absent fields keep their value, and `igdb_checked_at = now()`; `MarkProductIGDBChecked(slug)`.

- [ ] **Step 1:** Move files with `git mv`; existing `igdb_test.go` passes in the new package (`go test ./internal/igdb`).
- [ ] **Step 2:** Add migration verbatim from the spec, queries, `make sqlc`. SQLi tests in `internal/sqli`: replace `igdb_import_integration_test.go` with one feeding metacharacter slugs/text through the three new queries (no injection, no rows touched for a bogus slug).
- [ ] **Step 3:** `go build ./... && go test ./internal/igdb ./internal/sqli` → PASS.
- [ ] **Step 4:** Commit `feat(backend/catalog): move igdb client into the backend and add the checked marker`.

### Task 2: `Backfill`

**Files:** Create `backend/internal/igdb/backfill.go`, `backfill_integration_test.go` (testcontainers, seeded DB via `testdb`).

**Interfaces:** `type Result struct { Skipped bool; Checked, Matched, Unmatched int }`; `func Backfill(ctx context.Context, pool *pgxpool.Pool, client Finder, doer Doer, up Uploader) (Result, error)` where `Finder` is the interface `{ Token(ctx) error; FindGame(ctx, name) (*Game, error) }`. Lock: `pg_try_advisory_lock` on a dedicated acquired conn with a new constant key; unlock on return.

- [ ] **Step 1: Failing tests:**
  - `TestBackfillFillsMatchedGame`: fixture "Elden Ring" → its products get `image_key = covers/<slug>.webp`, IGDB summary, release date, publisher, developers, `igdb_checked_at` set; uploader got one put per product key with `image/webp`.
  - `TestBackfillMarksUnmatched`: unknown game → only `igdb_checked_at` set, description unchanged.
  - `TestBackfillQueriesEachNameOnce`: two products named the same → `FindGame` called once.
  - `TestBackfillSkipsChecked`: second run → `Result{Checked: 0}`, no `FindGame` calls.
  - `TestBackfillSkipsNonGames`: a gift-card product unchanged and unchecked.
  - Review Focus 1, 2, 3 and 4 tests above.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement (token once per run; upload before UPDATE; first transient error stops and is returned). **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(backend/catalog): backfill igdb data for unchecked games`.

### Task 3: Server wiring and removal of the tool

**Files:** Modify `backend/cmd/server/main.go` (+ a small `igdb_config.go` there or `igdb.ConfigFromEnv`). Delete `backend/cmd/igdb-import/`, the `-- BEGIN igdb` / `-- END igdb` lines in `backend/db/seed/seed.sql`, any Makefile target for the tool. Update `docs/deploy.md` env section: Twitch + R2 keys on the backend, the tool is gone.

**Interfaces:** `igdb.ConfigFromEnv(getenv func(string) string) (Config, bool, string)` — ok false + reason `"twitch keys missing"` / `"r2 keys missing"` when a group is incomplete.

- [ ] **Step 1: Failing test `TestBackfillConfigFromEnv`** (all set → ok; each group missing → its reason; reason never contains values).
- [ ] **Step 2:** Implement; in `run()` after `bootstrap.Run` and pool setup: if ok, `go func(){ res, err := igdb.Backfill(ctx, pool, …); log summary or "igdb backfill stopped: <class>" }()` on the signal ctx; else `log.Printf("igdb backfill off: %s", reason)`.
- [ ] **Step 3:** Full verification: `go vet ./...`, go unit + integration, `buf lint`, frontend untouched (no run needed unless something there referenced the tool), `bun run audit` exit 0 (backfill is off there: no keys). Tear down; ports 3130/50151/55432/56379 free.
- [ ] **Step 4:** Commit `feat(backend/server): run the igdb backfill on start and drop the import tool`, then append Results to the spec and commit `docs(repo/catalog): record stream g results`.
