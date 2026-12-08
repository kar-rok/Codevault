# Assets: R2 + sharp + IGDB Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show IGDB covers from R2 across the catalog, add sharp-processed avatar upload, and add a one-off IGDB seed import, all running against MinIO in dev.

**Architecture:**
- Postgres stores object keys (`image_key`), and the frontend turns a key into a URL with `ASSET_BASE_URL`.
- The avatar is a Next.js server action: sharp → S3 API (R2 or MinIO) → Better Auth `updateUser({ image })`.
- `backend/cmd/igdb-import` is a local Go CLI. It reads the games from the dev database, fetches IGDB, uploads covers and rewrites a marked block in `seed.sql`.

**Tech Stack:** Go 1.x, goose, sqlc, buf, `aws-sdk-go-v2/service/s3`; Next.js 16, sharp, `@aws-sdk/client-s3`, Vitest, Biome, bun.

**Spec:** `docs/superpowers/specs/2026-12-07-assets-r2-sharp-igdb-design.md`

## Global Constraints

- **Branch and worktree:**
  - work in a worktree branched from `feat/ISSUE-38`, on branch `feat/ISSUE-38-a`;
  - the merge back is the orchestrator's job;
  - commits use `<type>(<project>/<area>): <summary>` and end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Files:**
  - stream A owns migration number **0007**; don't create 0008 or later;
  - the only shared files stream A may touch are the ones listed in this plan (`docker-compose.yml`, `next.config.ts`, `en.json` keys under `assets.*` only, and `docs/deploy.md` sections it adds).
- **Environment:**
  - run `export PATH=$HOME/go/bin:$PATH` first;
  - use `rtk proxy` for raw output;
  - delete `frontend/.vitest/` before lint;
  - read `frontend/node_modules/next/dist/docs/` before writing Next.js code (Next 16 differs from training data).
- **Processes and ports:**
  - never kill processes you didn't start, and never use `pkill -f`;
  - don't touch ports 5432, 6379, 3000 or 50051;
  - use port 3124 for your own Next server and 55432 for your own Postgres;
  - MinIO gets ports 9100 (API) and 9101 (console).
- **Data and secrets:**
  - no secrets in the repo or the logs; all data is mock;
  - `_id` never leaves the backend.
- **Values:**
  - the key format is `covers/<slug>.webp` for covers and `avatars/<userId>/<32 hex chars>.webp` for avatars;
  - cache header: `Cache-Control: public, max-age=31536000, immutable`;
  - avatar output: 256×256, `fit: "cover"`, WebP quality 80, no metadata;
  - avatar input: at most 4 MB (4 × 1024 × 1024 bytes); the format detected by sharp must be one of `jpeg|png|webp|heif` (AVIF reports as `heif`); `limitInputPixels: 40_000_000`;
  - env vars: `ASSET_BASE_URL`, `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`.
- **Brand categories:** `steam-gift-cards`, `psn`, `xbox`, `amazon`, `apple`, `spotify`, `netflix`, `nintendo`, in this order of title (`ORDER BY title COLLATE "C", slug` stays).

## Review Focus

- An upload is a renamed SVG or HTML file (`evil.png` that is really SVG). Expected: refused, nothing written to the bucket (Task 4 test).
- An upload is a 1×1 PNG whose header claims 100000×100000 (decompression bomb). Expected: refused by `limitInputPixels`, no crash (Task 4 test).
- `updateUser` fails after the upload succeeded. Expected: the new object is deleted, the old avatar is kept and the action returns an error (Task 4 test).
- IGDB text with quotes, backslashes or a `-- END igdb` line inside a summary. Expected: the seed block stays valid, with one statement per product, and the markers are not broken (Task 6 test).
- `ASSET_BASE_URL` set with a trailing slash. Expected: there is no `//` in the URL (Task 3 test).

---

### Task 1: Schema rename, proto, brand query

**Files:**
- Create: `backend/db/migrations/0007_image_keys.sql`
- Modify: `backend/db/queries/catalog.sql`, `backend/db/seed/seed.sql`, `proto/codevault/catalog/v1/catalog_service.proto`, `backend/internal/catalog/*` (store, cache key), regenerated `backend/gen`, `backend/internal/db` (sqlc), `frontend/src/gen`
- Test: `backend/internal/catalog/*_integration_test.go`

**Interfaces:**
- Produces:
  - DB columns `products.image_key` and `categories.image_key` (text, nullable);
  - proto `Product.image_key = 14` (with `reserved 5; reserved "image_url";`) and `Brand.image_key = 4` (with `reserved 3; reserved "image_url";`), both empty when there is no image;
  - `ListBrands` takes `slugs text[]` and returns every listed category, including those without a key;
  - the catalog cache prefix becomes `catalog:v4:`.

- [ ] Write a failing integration test `TestBrandsWithoutImages`: after the seed, `Brands(ctx)` returns 8 brands in title order, the first being `Amazon`, each with an empty `ImageKey`.
- [ ] Write a failing test that the cache key for brands is `catalog:v4:brands` (update the existing table test).
- [ ] Migration 0007 with up and down: `ALTER TABLE … RENAME COLUMN image_url TO image_key` for both tables.
- [ ] In the seed, set the column name to `image_key` in both inserts and every placeholder value to `NULL`. Add an empty marked block just before the seed's `COMMIT`:
  ```sql
  -- BEGIN igdb (generated by backend/cmd/igdb-import; do not edit by hand)
  -- END igdb
  ```
- [ ] Change `ListBrands` to `WHERE slug = ANY(sqlc.arg(slugs)::text[])`. Put the slug list from Global Constraints in a Go var `brandSlugs` in the catalog package.
- [ ] Bump `keyPrefix` to `catalog:v4:`; that replaces a manual Redis flush on deploy.
- [ ] Run `make sqlc` and `buf generate`, then fix the compile errors in the backend and in `frontend/src/lib/catalog/grpc-source.ts` (field renamed to `imageKey`; the frontend type change lands in Task 3, so for now map it through to keep the build green).
- [ ] Run `go vet ./...` and `go test -tags integration ./internal/catalog/... ./internal/sqli/...`, then the frontend `bun run test`. Expect PASS.
- [ ] Commit `feat(backend/catalog)!: store image keys instead of urls`.

### Task 2: MinIO in dev and the storage client

**Files:**
- Modify: `docker-compose.yml`, `backend/Makefile` (target `assets-up`), `frontend/.env.example`
- Create: `frontend/src/lib/assets/storage.ts`, `frontend/src/lib/assets/asset-env.ts` + tests

**Interfaces:**
- Produces:
  - `assetEnv(env: NodeJS.ProcessEnv): AssetEnv` with `{ baseURL, endpoint, accessKeyId, secretAccessKey, bucket }`;
  - in production every variable is required and the error names the variable (`auth-env.ts` style);
  - dev defaults: `baseURL = "http://localhost:9100/codevault-assets"`, `endpoint = "http://localhost:9100"`, `bucket = "codevault-assets"`, keys `minioadmin`/`minioadmin`;
  - `putObject(key: string, body: Buffer, contentType: string): Promise<void>` and `deleteObject(key: string): Promise<void>` (server-only, lazy client, `forcePathStyle: true`).

- [ ] Write failing tests for `asset-env.test.ts`:
  - a missing `ASSET_BASE_URL` in production throws `ASSET_BASE_URL must be set in production`;
  - dev returns the MinIO defaults.
- [ ] Write a failing test for `storage.test.ts` with the S3 client mocked: `putObject` sends `CacheControl: "public, max-age=31536000, immutable"` and the given `ContentType`.
- [ ] Implement both files. Add a `minio` service (ports 9100:9000, 9101:9001, named volume) and a one-shot `minio-init` (`mc mb --ignore-existing`, `mc anonymous set download`) to `docker-compose.yml`.
- [ ] Bring up the dev MinIO with `make assets-up`, then do a manual round trip: put an object, and check that `curl -I http://localhost:9100/codevault-assets/<key>` returns 200.
- [ ] Commit `feat(repo/assets): add minio for dev and an s3 storage client`.

### Task 3: Show covers and brand tiles

**Files:**
- Create: `frontend/src/lib/assets/url.ts` + test, `frontend/src/components/ui/CoverImage.tsx`
- Modify: `frontend/src/lib/catalog/types.ts`, `grpc-source.ts`, `frontend/src/lib/cart/price.ts`, `LineThumb.tsx`, `ProductCard.tsx`, `ProductHero.tsx`, `BrandTile.tsx`, the search result row, plus the existing tests these touch

**Interfaces:**
- Consumes: `assetEnv` (Task 2), `imageKey` from the proto (Task 1).
- Produces:
  - `assetURL(key: string | null, baseURL?: string): string | null`;
  - `ProductView.imageKey: string | null` (replaces `imageUrl`);
  - `BrandView.imageKey: string | null`;
  - `<CoverImage imageKey name size />` renders `next/image` with `unoptimized` when a key exists and the `LineThumb` icon otherwise.

- [ ] Write failing tests:
  - `assetURL("covers/a.webp", "https://cdn.x/")` gives `"https://cdn.x/covers/a.webp"`;
  - `assetURL(null)` gives `null`;
  - `assetURL("", …)` gives `null`;
  - `ProductCard` with a key renders an `img` whose `alt` is the product name;
  - without a key it renders no `img`;
  - `BrandTile` without a key shows the brand title as text, and with a key shows an `img` with `alt` set to the title.
- [ ] Implement. Add the asset host to `images.remotePatterns` in `next.config.ts`, built from `ASSET_BASE_URL` with the MinIO default.
- [ ] Run `bun run test`, `rtk proxy npm run lint`, `bun run build`. Expect PASS.
- [ ] Commit `feat(frontend/catalog): show cover images and brand text tiles`.

### Task 4: Avatar upload

**Files:**
- Create: `frontend/src/lib/assets/avatar.ts` + `avatar.test.ts`, `frontend/src/lib/assets/process-avatar.ts` + test
- Modify: `frontend/next.config.ts` (`experimental.serverActions.bodySizeLimit: "5mb"`; check the exact key in the Next 16 docs), `frontend/package.json` (sharp, `@aws-sdk/client-s3`)

**Interfaces:**
- Consumes: `putObject` and `deleteObject` (Task 2), `currentSession()` (`src/lib/auth/session.ts`), `getAuth().api.updateUser`, `isDemoEmail`.
- Produces:
  - `processAvatar(input: Buffer): Promise<Buffer>`, which throws `AvatarError("type" | "size" | "decode")`;
  - `uploadAvatar(formData: FormData): Promise<{ ok: true; url: string } | { ok: false; error: "auth" | "demo" | "type" | "size" | "failed" }>`, a server action (`"use server"`) that reads the field `avatar`.

- [ ] Write failing tests for `processAvatar`, using fixtures generated in the test with sharp:
  - a 1000×600 JPEG with EXIF and GPS gives a 256×256 WebP whose `sharp(out).metadata()` has no `exif`, `icc` or `xmp`;
  - an SVG buffer throws `type`;
  - a GIF throws `type`;
  - a PNG with a faked 100000×100000 header throws `decode`;
  - 4 MB + 1 byte throws `size` before sharp is called (spy).
- [ ] Write failing tests for `uploadAvatar` with the storage, the session and `updateUser` mocked:
  - signed out gives `auth`;
  - the demo user gives `demo` and calls `putObject` 0 times;
  - success puts `avatars/<id>/<32 hex>.webp`, calls `updateUser` with `image` set to `assetURL(key)`, then deletes the old key only when the old image URL starts with `assetURL("avatars/<id>/")`;
  - an old image from another host is not deleted;
  - `updateUser` throwing deletes the new key and gives `failed`;
  - a form field that isn't a `File` (the string `"x' OR 1=1--"`) gives `type`.
- [ ] Implement. The random part comes from `crypto.randomBytes(16).toString("hex")`.
- [ ] Add `image: string | null` to `SessionUser` in `session.ts`, filled from the Better Auth user.
- [ ] Run the tests, lint and build. Expect PASS.
- [ ] Commit `feat(frontend/account): add avatar upload with sharp`.

### Task 5: Avatar display

**Files:**
- Create: `frontend/src/components/ui/Avatar.tsx` + test
- Modify: `frontend/src/components/layout/AccountMenu.tsx` + test, `MobileMenu.tsx` if it shows the account

**Interfaces:**
- Consumes: `SessionUser.image` (Task 4).
- Produces: `<Avatar name: string; image: string | null; size?: "sm" | "md" | "lg" />`, which stream B uses on the account panel together with `uploadAvatar`.

- [ ] Write failing tests:
  - with an image it renders `img` with `alt=""` (the name is shown next to it);
  - without one it renders the uppercase first letter of the name, or of the email local part when the name is empty;
  - `AccountMenu` shows the avatar.
- [ ] Implement with theme tokens only.
- [ ] Run the tests and lint. Expect PASS.
- [ ] Commit `feat(frontend/ui): add avatar primitive to the account menu`.

### Task 6: IGDB import CLI

**Files:**
- Create: `backend/cmd/igdb-import/{main.go,igdb.go,seedblock.go,upload.go}`, tests, `testdata/*.json` (hand-written recordings that use IGDB's response shape for 3 games, one with no match), `testdata/cover.webp` (tiny)

**Interfaces:**
- Produces:
  - `type IGDB interface { Token(ctx) error; FindGame(ctx, name string) (*Game, error) }` and `type Game struct { CoverImageID, Summary string; FirstRelease time.Time; Publisher string; Developers []string }`;
  - `RenderBlock(rows []Row) string`;
  - `ReplaceBlock(seed, block string) (string, error)`, which errors if the markers are missing or duplicated;
  - `sqlQuote(s string) string`.

- [ ] Write failing tests:
  - `ReplaceBlock` keeps every byte outside the markers;
  - missing markers give an error;
  - `sqlQuote("it's")` gives `'it''s'`;
  - a summary of `x'; DROP TABLE products;--\n-- END igdb` renders as one `UPDATE` whose `-- END igdb` appears only once in the output, at the end (newlines in text are turned into spaces);
  - the replay client returns the recorded games;
  - the rate limiter allows at most 4 calls in any 1 s window (fake clock);
  - the no-match product is listed in the summary, and no `UPDATE` is written for it.
- [ ] Write an integration test (`-tags integration`, using the dev MinIO from Task 2 on 9100) for `upload` that writes `covers/test-slug.webp` with the cache header.
- [ ] Implement:
  - token flow: `POST https://id.twitch.tv/oauth2/token?client_id=…&client_secret=…&grant_type=client_credentials`;
  - games query: `POST https://api.igdb.com/v4/games` with body `search "<name>"; fields name,summary,first_release_date,cover.image_id,involved_companies.company.name,involved_companies.publisher,involved_companies.developer; limit 10;` and the name escaped for IGDB's quoting;
  - pick the exact (case-insensitive) name match first, otherwise the earliest `first_release_date`;
  - cover URL: `https://images.igdb.com/igdb/image/upload/t_cover_big/<image_id>.webp`;
  - targets: `SELECT p.slug, p.name FROM products p JOIN product_categories pc … JOIN categories c … WHERE c.slug = 'games'`, minus `-skip`;
  - flags: `-seed` (default `db/seed/seed.sql`), `-dry-run`, `-skip`;
  - env: `DATABASE_URL`, `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`, `R2_*`; secrets are never printed.
- [ ] Run `go vet ./...`, `go test ./cmd/igdb-import/...`, and `go test -tags integration ./cmd/igdb-import/...`. Expect PASS.
- [ ] Commit `feat(backend/catalog): add one-off igdb seed import`.

### Task 7: Docs

- [ ] `docs/deploy.md`:
  - add the new env vars (frontend: `ASSET_BASE_URL`, `R2_*`; local CLI: `TWITCH_*`, `DATABASE_URL`, `R2_*`);
  - R2 setup: the bucket, a custom domain with the Cloudflare cache, public access only through that domain, and an API token scoped to the one bucket;
  - running the import: seed the dev database, run `go run ./cmd/igdb-import -dry-run`, then for real, then commit `seed.sql`;
  - note that migration 0007 ships with the frontend.
- [ ] Commit `docs(repo/assets): document r2, minio and the igdb import`.
