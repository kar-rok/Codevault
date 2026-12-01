# Product Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Product page at `/{lang}/{slug}` with Recommended/Other offers from many sellers, readable slugs, categories under `/{lang}/store/{category}`, cards showing "From" the cheapest offer.

**Architecture:** Migration 0002 moves price/seller from `products` to `offers`. The store returns raw rows (products with offer arrays, product page with offers + seller stats); Go prices each offer with existing `BestPrice` and ranks per request. Cache keys move to `catalog:v2:`; product entry TTL 60 s. Frontend reads through `CatalogSource.getProduct`.

**Tech Stack:** Go, goose, sqlc/pgx, go-redis, buf/protovalidate, Next.js 16, vitest, Biome.

**Spec:** `docs/superpowers/specs/2026-12-01-product-page-design.md`

## Global Constraints

- Schema exactly as spec "Schema" section; new migration `0002_offers.sql`, never edit 0001; `make sqlc`; seed updated in same commit.
- Slug rule: `^[a-z0-9]+(-[a-z0-9]+)*$`, product ≤ 128, category ≤ 64.
- Low refund: `purchase_count > 0 && refund_count*100 <= purchase_count*2`. Recommended max 3.
- Cache: prefix `catalog:v2:`; `product:{slug}` TTL 60 s, missing 30 s; others unchanged.
- `_id` never in proto/responses. All seed data mock.
- Every new DB input in SQLi suite.
- Commits `<type>(<project>/<area>): <summary>` on `feat/ISSUE-<id>`.

## Review Focus

1. Product with zero offers: not on cards/categories/landing; product page shows "no offers" (Task 1, Task 3 tests).
2. Seller-scoped sale discounts only that seller's offer, and can reorder Other offers (Task 2).
3. Product slug colliding with reserved word or `store` → 404 page, never a backend call (Task 5).
4. Category with all products offerless renders empty, not error (Task 1).
5. Incompatible viewer country: page + offers shown with warning (Task 6).

---

### Task 1: Schema 0002, seed, store/queries on offers

**Files:** `backend/db/migrations/0002_offers.sql`, `backend/db/seed/seed.sql`, `backend/db/queries/catalog.sql`, `backend/internal/db/*` (generated), `backend/internal/catalog/{store.go,cache.go,service.go}`, tests in `backend/internal/catalog/*_test.go`.

**Interfaces:**
- Produces: queries `ListCollectionProducts`, `ListCategoryProducts` return product cols (`slug` not `slug_id`) + `offer_seller_ids uuid[]`, `offer_prices int[]`; only products with ≥ 1 offer.
- `productFields` gets `offers []offerRef{sellerID uuid.UUID; price int32}`; card price = min over offers of `BestPrice(...).FinalCents` (ties: lower original). `Product.slug_id` proto field filled from `slug` for now (proto renamed in Task 3).
- `keyPrefix = "catalog:v2:"`.

- [ ] **Step 1:** Update integration tests first: expected recommended order and slugs use new readable slugs; add subtest `"card price is cheapest offer"` (a seeded product with offers 999/1299 shows final 999); `"product without offers is hidden"` (seed one offerless product in a category; absent from category listing); cache tests' key list → `catalog:v2:*`.
- [ ] **Step 2:** `go test -tags integration ./...` → FAIL.
- [ ] **Step 3:** Write migration (Up/Down per spec), seed (≈8 sellers incl. verified/unverified, refund rates under/over 2 %, one with 0 purchases; every product 1–8 offers except one offerless test product; readable slugs `<name>-<platform>-key-<region>`; description/details for all, `min_specs` for PC ones), queries, `make sqlc`, adapt store/service/cache.
- [ ] **Step 4:** `make db-reset` locally works; `go test ./... && go test -tags integration ./...` → PASS.
- [ ] **Step 5:** Commit `feat(backend/catalog)!: move prices to per-seller offers`.

### Task 2: Offer ranking

**Files:** Create `backend/internal/catalog/ranking.go`, `ranking_test.go`.

**Interfaces:**
- Produces:
  ```go
  type RankedOffer struct { SellerName string; Rating float64; Verified bool; Price Price }
  type OfferInput struct { SellerID uuid.UUID; SellerName string; Rating float64; Verified bool; Refunds, Purchases int32; PriceCents int32 }
  func RankOffers(productID uuid.UUID, offers []OfferInput, sales []Sale) (recommended, others []RankedOffer)
  ```
- Recommended: (verified ∧ low) then (¬verified ∧ low), each by rating desc, final asc, name asc; top 3. Others: rest by final asc, rating desc, name asc.

- [ ] **Step 1:** Table tests: verified-low before unverified-low even with lower rating; refund exactly 2 % is low, 2.01 % is not; 0 purchases not low; rating tie → cheaper first; >3 candidates → 4th goes to others; seller sale makes pricier offer cheapest in others; no candidates → empty recommended; empty input.
- [ ] **Step 2:** `go test ./internal/catalog -run TestRankOffers` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(backend/catalog): rank product offers`.

### Task 3: GetProduct RPC, slug rename in proto, product cache

**Files:** `proto/codevault/catalog/v1/catalog_service.proto`, generated `backend/gen`, `frontend/src/gen`; `backend/db/queries/catalog.sql` (`GetProductBySlug`, `ListProductOffers`); `store.go` (`ProductPage(ctx, slug) (ProductPage, error)`), `cache.go` (`product:{slug}`, `CacheTTL.Product = 60s`), `service.go` (`GetProduct`); `internal/sqli`; frontend `types.ts`/`grpc-source.ts`/tests rename `slugId`→`slug`.

**Interfaces:**
- Proto: `Product`: reserve 1 / `"slug_id"`, add `string slug = 11`. `GetProduct(GetProductRequest{slug (≤128, slug pattern), viewer_country}) returns GetProductResponse{ProductDetail product; repeated Offer recommended; repeated Offer others}`. `ProductDetail{Product card; description; repeated string languages; string release_date; publisher; repeated string developers; optional MinSpecs min_specs}`; `MinSpecs{os,cpu,gpu,ram,storage}`; `Offer{seller_name; double seller_rating; bool seller_verified; int32 original_cents; int32 final_cents; int32 discount_percent}`.
- `type ProductPage struct { Product db.GetProductBySlugRow; Offers []db.ListProductOffersRow }`, ErrNoRows when missing.

- [ ] **Step 1:** Tests: integration `GetProduct` for a seeded multi-offer product (details fields, recommended ≤3 order, others ascending), unknown slug → NotFound, offerless product → page with empty lists, invalid slug → InvalidArgument; cached vs plain `proto.Equal`; warm cache + sale end drops discount; cachedStore: product key TTL ≈60 s (`TTL` command 55–60 s); SQLi inputs `GetProduct.slug`, `GetProduct.viewer_country`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Proto + `buf generate`, queries + sqlc, store, cache, service; frontend rename to `slug` so build stays green.
- [ ] **Step 4:** Backend suites PASS; `buf lint`; frontend `bun run test && bun run lint && bunx tsc --noEmit` PASS.
- [ ] **Step 5:** Commit `feat(repo/catalog)!: add product page rpc with readable slugs`.

### Task 4: Frontend catalog source + cards

**Files:** `frontend/src/lib/catalog/{types.ts,grpc-source.ts,memory-source.ts,grpc-source.test.ts}`, `frontend/src/components/landing/{ProductCard.tsx,ProductCard.test.tsx}`, `en.json`.

**Interfaces:**
- `CatalogSource.getProduct(slug, country): Promise<ProductPageView | null>` (null on NotFound).
- `ProductPageView = { product: ProductView & { description; languages: string[]; releaseDate: string | null; publisher: string | null; developers: string[]; minSpecs: {os,cpu,gpu,ram,storage} | null }; recommended: OfferView[]; others: OfferView[] }`; `OfferView = { sellerName; rating: string /* "9.8" */; verified; original; final; discountPercent }`.

- [ ] **Step 1:** Tests: grpc-source maps GetProduct fields and NotFound → null; ProductCard links to `/en/{slug}` and shows `card.from` ("From") before price.
- [ ] **Step 2:** `bun run test` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** PASS + lint + tsc.
- [ ] **Step 5:** Commit `feat(frontend/catalog): load product pages and link cards`.

### Task 5: Routes — `/store/{category}`, product route, links

**Files:** move `frontend/src/app/[lang]/[category]` → `frontend/src/app/[lang]/store/[category]`; create `frontend/src/app/[lang]/[product]/page.tsx` (+ `[...rest]` 404 like category); `reserved-slugs.ts` (+`store`, `isProductSlug` ≤128); link updates in `[lang]/page.tsx`, `CategoryStrip`, `GenreGrid`, `BrandTile`, `CategoryNav`, `MobileMenu`, `SiteFooter`; `scripts/check-status.sh`.

- [ ] **Step 1:** Tests: every listed link component renders `/en/store/{slug}` (extend existing tests / add); `isProductSlug("store")` false, 129 chars false; product route calls `notFound()` for reserved/invalid slug without calling the source; status script adds `expect 404 /en/store/NOT_A_SLUG`, `expect 500 /en/store/games`, `expect 500 /en/some-product`, `expect 404 /en/store`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement (product page body can be a placeholder rendering the name; Task 6 fills it).
- [ ] **Step 4:** `bun run test`, lint, tsc, `bun run build && bun run test:status` PASS.
- [ ] **Step 5:** Commit `feat(frontend/app)!: move categories under store and add product route`.

### Task 6: Product page UI

**Files:** `frontend/src/components/product/*` (`ProductHero`, `OfferCard`, `OfferList`, `ProductDetails`, `MinSpecs`, `TrustBadges`, `NewsletterBox`), `[lang]/[product]/page.tsx`, `en.json` (`product.*` keys, mock numbers fixed in dict), tests beside components.

- [ ] **Step 1:** Tests: page renders title, region label, compatibility warning text when `compatible=false` (offers still listed); Recommended shows ≤3 offer cards with seller name, rating, verified badge, price, Buy button (type="button", no action); Other offers in given order; "no offers" message when both empty; details table hides missing fields; min specs section only when present; mock watchers/wishlist/cashback/Trustpilot/Scamadviser/newsletter rendered from dict.
- [ ] **Step 2:** `bun run test` → FAIL.
- [ ] **Step 3:** Implement; follow `code-conventions` and existing theme tokens; layout mirrors Codevault (hero left, Recommended right column on desktop, stacked on mobile).
- [ ] **Step 4:** test, lint, tsc, build PASS; headless check `/en/<seeded-slug>` renders with backend running (own port, never kill user's process).
- [ ] **Step 5:** Commit `feat(frontend/product): add product page`.
