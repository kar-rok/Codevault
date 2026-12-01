# Catalog database + first backend↔frontend slice — Design

## Intent
This is the first real backend↔frontend slice. Product data moves into PostgreSQL. We assume a CMS fills that data in, but for now everything is **mock data**: we never serve real data.

Two pages read the data through the Go gRPC backend:
1. **Category listing page** at `/{lang}/{category-slug}` (for example `/en/steam-gift-cards`).
2. **Landing page**, whose product rows and eGift brand row stop being placeholders.

This work also adds a new project **database skill** with the rules for any database work.

## Goals
- A Postgres schema, agreed with the user field by field, with versioned migrations and a mock seed.
- A gRPC `CatalogService` that serves the landing data and category listings, with prices computed from active global sales.
- A category page that shows a category's products. Unknown slugs and reserved words return 404.
- Landing rows and the eGift brand row filled from the database.
- End-to-end SQL-injection tests that run against a real Postgres for every database-facing input.
- A frontend data-access abstraction, so pages never call the Go backend directly.
- A GitHub Actions CI that runs the full test suite on every PR.
- A new `.claude/skills/database/SKILL.md`.

## Non-goals
- Real data, a real CMS, or CMS write APIs. The seed stands in for the CMS.
- Users and accounts. `sales.user_id` is a plain nullable UUID with no foreign key until a `users` table exists.
- Applying code or personal sales (that happens at checkout, later). They are stored and seeded only.
- Cart, checkout, search, filters, sorting and pagination UI.
- Real images, R2 uploads and geolocation.
- Product pages (`/{lang}/product/...`).

## Anti-goals
- Schema entries added "because it's needed" without the engineer's sign-off. Every column and table below was agreed with the user.
- A schema change without a migration and a matching update to the mock seed.
- String-built SQL. All queries go through sqlc-generated, parameterised statements.
- Exposing internal `_id`s outside the backend. External callers only ever see `slug_id` (for products) and `slug` (for categories).
- Storing discounted prices. The database always holds the **original** price.

## Constraints
- Go backend (gRPC, protovalidate, buf), `backend/`. Next.js 16 frontend calls it from Server Components through `src/lib/grpc`.
- PostgreSQL. Local development uses `docker-compose.yml` at the repo root, and the connection string comes from `DATABASE_URL`.
- Follow the existing `grpc-protobuf`, `code-conventions` and `git-workflow` skills.

## Approaches (database access)
1. **pgx + sqlc + goose (chosen).** Queries are written as plain SQL, and sqlc generates typed Go code from them. goose runs numbered SQL migrations. The seed is a SQL file. Everything is explicit and checked at compile time, and the "migration + seed on every change" rule maps onto two files.
2. **GORM with auto-migrate.** This means the least code, but schema changes happen implicitly at startup, which conflicts with the sign-off and migration rule.
3. **pgx with hand-written queries + golang-migrate.** No code generation, but more boilerplate and no compile-time check of queries against the schema.

The user picked approach 1. They added: **any database work must include e2e tests against SQL injection.**

## Decided design

### Schema (all agreed with the user)
Primary keys are `_id uuid DEFAULT gen_random_uuid()`. They are internal only.

```
sellers
  _id, name text NOT NULL

categories
  _id, slug text UNIQUE NOT NULL      -- "steam-gift-cards", ^[a-z0-9]+(-[a-z0-9]+)*$
  title text NOT NULL
  image_url text NULL                 -- set ⇒ appears as an eGift brand tile

regions
  _id, key text UNIQUE NOT NULL       -- "EUROPE"
  name text NOT NULL                  -- "Europe"
  countries text[] NOT NULL           -- ISO 3166-1 alpha-2 codes

products
  _id
  slug_id text UNIQUE NOT NULL        -- random public id, unrelated to _id
  name text NOT NULL
  type product_type NOT NULL          -- enum: digital_key | direct_top_up
  platform platform NOT NULL          -- enum: steam | psn | xbox | nintendo | ea | ubisoft | other
  image_url text NULL                 -- R2 later; placeholder for now
  price_cents integer NOT NULL CHECK (price_cents >= 0)   -- EUR, always the original price
  supported_countries text[] NOT NULL DEFAULT '{}'        -- empty = GLOBAL
  seller_id uuid NOT NULL REFERENCES sellers(_id)

product_categories                    -- many-to-many
  product_id → products, category_id → categories, PK (product_id, category_id)

collections                           -- CMS-curated landing rows
  _id, key text UNIQUE NOT NULL       -- recommended | top-games | best-selling-gift-cards | upcoming
  title text NOT NULL

collection_items
  collection_id → collections, product_id → products, position integer NOT NULL
  PK (collection_id, product_id), UNIQUE (collection_id, position)

sales
  _id
  kind sale_kind NOT NULL             -- enum: global | code | personal
  code text NULL UNIQUE               -- required iff kind = code (CHECK)
  user_id uuid NULL                   -- required iff kind = personal (CHECK); no FK yet
  discount_kind discount_kind NOT NULL  -- enum: percent | amount_off
  discount_value integer NOT NULL     -- percent: 1–100; amount_off: cents > 0 (CHECK)
  min_purchase_cents integer NULL
  seller_id uuid NULL REFERENCES sellers(_id)   -- only that seller's products
  starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL (CHECK ends_at > starts_at)

sale_products                         -- "select items"; no rows = all products
  sale_id → sales, product_id → products, PK (sale_id, product_id)
```

### Implementation extras (proposed — approved together with this doc)
Per the user's rule, **anything** touching schema needs sign-off, including indexes, `ON DELETE` behaviour and housekeeping columns. Proposed:
- **Indexes:** `product_categories(category_id)`, `collection_items(collection_id, position)` (from the UNIQUE), `sale_products(product_id)`, `sales(kind, starts_at, ends_at)`, `products(seller_id)`. The PKs and UNIQUEs index themselves.
- **ON DELETE:**
  - deleting a category or product cascades to `product_categories`, `collection_items` and `sale_products`;
  - deleting a collection cascades to `collection_items`, and deleting a sale cascades to `sale_products`;
  - a seller referenced by products or sales is `RESTRICT`ed.
- **No `created_at`/`updated_at`** for now (left out until requested).

### Derived values (backend, not stored)
- **Price shown on a card** is the best active `global` sale for that product.
  - A sale applies when `now()` falls within its start and end, its `seller_id` is null or matches the product's seller, and it has no `sale_products` rows or the product is among them.
  - `percent` sales give `price × (100 − v) / 100`, rounded half-up to the cent. `amount_off` sales give `max(0, price − v)`.
  - The lowest final price wins. `min_purchase_cents` is ignored for card display, because it is a cart rule.
  - The response carries `original_cents`, `final_cents` and `discount_percent` (rounded, 0 when there's no sale).
- **Region label:**
  - An empty `supported_countries` list gives "GLOBAL".
  - A list that exactly equals a region's `countries` gives that region's `name`.
  - Otherwise the label is "{n} countries".
- **Compatible** means the list is empty or contains the viewer's country. For now the viewer's country is a frontend config value, `VIEWER_COUNTRY` (default `LT`), sent with each request.

### Mock data (seed)
`backend/db/seed/seed.sql` is idempotent: it truncates every table and re-inserts. It holds fixed `slug_id`s and enough rows to fill every landing row (≥10 items each) and several categories:
- at least 3 sellers;
- every category the landing strip links to, with eGift brands carrying an `image_url`;
- the EUROPE region;
- a mix of GLOBAL, Europe and odd country lists;
- at least one active global percent sale, one active amount-off sale, one expired sale, one code sale and one personal sale.

Image URLs point to `/placeholder/...` (the frontend renders the same placeholder blocks as now).

### API (`proto/codevault/catalog/v1/catalog_service.proto`)
- `GetLanding(GetLandingRequest{viewer_country}) → { rows: [ {key, title, products[]} ], brands: [ {slug, title, image_url} ] }`
  - Rows come in the fixed order recommended, top-games, best-selling-gift-cards, upcoming, sorted by `position`.
  - Brands are categories with `image_url`, ordered by title.
- `ListCategoryProducts(ListCategoryProductsRequest{slug, viewer_country}) → { category: {slug, title}, products[] }`
  - A missing category returns `NOT_FOUND`.
- `Product` message: `slug_id, name, type, platform, image_url, original_cents, final_cents, discount_percent, region_label, compatible`. It has **no `_id`**.
- protovalidate rules:
  - `slug`: pattern `^[a-z0-9]+(-[a-z0-9]+)*$`, length 1–64;
  - `viewer_country`: pattern `^[A-Z]{2}$`.
  - Invalid input returns `INVALID_ARGUMENT` before any query runs.

### Backend layout
- `backend/db/migrations/0001_catalog.sql` (goose, up and down).
- `backend/db/queries/*.sql` plus `sqlc.yaml`, generating into `backend/internal/db` (pgx/v5).
- `backend/internal/catalog/` holds the service (pricing and region logic as pure functions) and the gRPC handler.
- `main.go` builds a `pgxpool` from `DATABASE_URL` and registers `CatalogService` next to `RandomNumberService`.
- The `make`/script entry points are `db-up` (compose), `db-migrate` (goose up), `db-seed` (psql the seed) and `db-reset` (down → up → seed).

### Frontend
- **Data-access abstraction (user requirement).** Pages never call the Go backend directly; they depend on an interface, so the implementation can be swapped without auditing callers:
  - `src/lib/catalog/types.ts` holds the view models (`ProductView`, `LandingView`, `CategoryView`) and `interface CatalogSource { getLanding(country): Promise<LandingView>; getCategory(slug, country): Promise<CategoryView | null> }`.
  - `src/lib/catalog/grpc-source.ts` is the only file that imports the generated gRPC client. It maps responses to view models, formats prices (`€10.18`) and turns `NOT_FOUND` into `null`.
  - `src/lib/catalog/index.ts` (server-only) exports `getCatalog(): CatalogSource`, which picks the implementation (gRPC today).
  - `src/lib/catalog/memory-source.ts` is an in-memory implementation built from fixtures, used by the tests.
  - Pages and components import only from `@/lib/catalog`.
- `src/lib/grpc` gets `catalogClient()`, which is used only by `grpc-source.ts`.
- **Landing page:**
  - Row titles come from the dictionary (`home.<collection key>`), so they can be translated; `collections.title` is only a fallback when a key is missing (builder-check call).
  - Product rows render `ProductCard`s from `GetLanding`. The name replaces the skeleton bars; platform, region label and compatible flag, original price, discount and final price are all real.
  - The image stays a placeholder block. Cashback stays a placeholder line.
  - The eGift row renders one `BrandTile` per brand, linking to `/en/{slug}`.
- **Category page:**
  - `[lang]/[...rest]` becomes `[lang]/[category]/page.tsx` for single-segment paths. Deeper paths still 404.
  - It returns `notFound()` when the slug is on the **reserved-slug blacklist** (`src/i18n/reserved-slugs.ts`: `login`, `register`, `cart`, `wishlist`, `checkout`, `account`, `search`, `product`, `api`, `en`, …) or when the backend says `NOT_FOUND`.
  - Otherwise it renders the header, a category title and a responsive card grid (2 / 3 / 4 / 5 columns) using `SectionBand` + `ProductCard`.
  - An empty category shows a dictionary "No products yet" message.
  - Products are ordered by `name`, then `slug_id` (builder-check call).
- The **backend being unreachable** gives the Next error boundary (a 500), not a silent empty page.

### Testing
- **Go unit:** pricing (percent rounding, amount_off floor at 0, seller- and item-scoped sales, expired sales ignored, best of several) and the region label/compatible logic.
- **Go integration (Postgres via testcontainers-go, build tag `integration`):** migrate up/down/up, load the seed, then:
  - `GetLanding` returns 4 non-empty rows in order;
  - `ListCategoryProducts` returns the expected products and prices;
  - an unknown slug returns `NOT_FOUND`.
- **SQL-injection e2e (integration, through the real gRPC server against the real database):**
  - Payloads go into every external input (`slug`, `viewer_country`), e.g. `' OR '1'='1`, `x'; DROP TABLE products; --`, `steam-gift-cards' --`, `%' UNION SELECT ...`, unicode quotes and NUL bytes.
  - Each one must return `INVALID_ARGUMENT` or `NOT_FOUND`, never extra rows.
  - Afterwards the row counts of every table must be unchanged.
  - This lives as a reusable table-driven helper, so future database-facing inputs add themselves to it.
- **Frontend Vitest:**
  - catalog mapping and price formatting;
  - the category page 404s for a reserved slug and for `NOT_FOUND`;
  - it renders cards from a mocked client;
  - the landing page renders rows from a mocked client.
- `go test ./...`, `go test -tags integration ./...`, `bun run lint && bun run test && bun run build` all pass.
- Frontend tests use `memory-source`; `grpc-source` has its own mapping tests with a mocked client.

### CI (user requirement)
`.github/workflows/ci.yml` runs the **full suite** on every PR into `dev` and `prod` and on pushes to them. It has three jobs:
- `proto`: `buf lint` + `buf generate`, then fail if the generated code has a diff;
- `backend`: `gofmt` check, `go vet`, `go test ./...`, `go test -tags integration ./...` (Docker is available on ubuntu runners for testcontainers), plus `sqlc diff`;
- `frontend`: `bun install --frozen-lockfile`, `bun run lint`, `bun run test`, `bun run build`.

PRs must pass CI before merge. GitHub can't enforce this here: rulesets need a GitHub Team organisation for private repos. So it is enforced by process. The `git-workflow` skill gains a rule: before merging, run `gh pr checks <pr> --watch`, and merge only when every check has passed. If any check is red or pending, don't merge; report it instead.

### Database skill (`.claude/skills/database/SKILL.md`)
It triggers on any database work: schema, migrations, queries, seed, sqlc and Postgres. Its rules:
1. **Never add or change schema "because it's needed".** Propose the change (tables, columns, types, constraints, and why) to the engineer and wait for sign-off before writing it.
2. **Every schema change** gets a new goose migration (never edit an applied one), regenerated sqlc code, and an update to `db/seed/seed.sql` so the mock data matches.
3. **All data is mock.** The seed is the stand-in CMS, and real data never goes in.
4. **External ids only:** `slug_id` for products and `slug` for categories. `_id` never leaves the backend.
5. **Queries only through sqlc** (parameterised). No string-built SQL.
6. **Every new database-facing input** is added to the SQL-injection e2e suite, and that suite must pass.
7. **Prices** are integer cents in EUR, and always the original price. Discounts are derived.

It also covers commands: `db-up`, `db-migrate`, `db-seed`, `db-reset`, `sqlc generate`.

## Left to the builder
- Exact seed contents and names, beyond the minimums above.
- The reserved-slug list beyond the listed words.
- The Postgres image tag (current stable major) and the Makefile versus script choice.
- How the category grid looks beyond reusing the existing components.
