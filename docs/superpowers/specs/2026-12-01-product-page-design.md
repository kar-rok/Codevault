# Product page — design

Project 2 of 2. Builds on the catalog Redis cache (project 1, PR #16).

## Intent

Clicking a product card leads nowhere today. Add a product page that mirrors
Codevault's (reference: Codevault's Minecraft product page): product details, a
**Recommended** offers block and **Other offers** list from several sellers.
Each product is sold by many sellers at their own price, so the catalog moves
from "one product = one seller and price" to "one product, many offers".
Links become readable, like Codevault's.

## Goals

- `/{lang}/{slug}` renders a product page with readable slugs
  (`elden-ring-pc-steam-key-global`).
- Categories move to `/{lang}/store/{category}`; every category link follows.
- Product = description + details (languages, release date, publisher,
  developers, minimum specs) + offers.
- Recommended: top 3 offers from low-refund sellers, verified first, by rating.
  Other offers: the rest, cheapest first.
- Cards everywhere show "from" the cheapest offer after sales.
- Product data cached in Redis on read from Postgres, TTL 60 s (engineer).

## Non-goals

- Payments / checkout (Stripe later). Buy button is a stub.
- Images beyond the cover.
- Reviews, seller pages, wishlist/watch actions.

## Anti-goals

- A sale price shown after the sale ended, or ranking computed from stale
  per-request prices.
- `_id` (internal uuid) leaving the backend.
- Real seller or company data (all mock).
- Breaking landing/category pages while moving them to the new schema.

## Approaches

- **A. Rank offers in Go (picked by engineer).** Store returns product + raw
  offers with seller stats; the service prices them (sales per offer,
  request time) and splits into Recommended / Other. Unit-testable; correct
  as sales start/end.
- B. Rank in SQL. Rejected: per-offer sales change prices per request, so Go
  re-sorts anyway — ranking logic in two places.
- C. Stored rank columns. Rejected: derived data in the DB, stale when
  ratings/refunds change; conflicts with "derived at read time".

## Design

### Schema (migration `0002_offers.sql`, engineer-approved shape)

- `sellers` add:
  - `rating numeric(4,2) NOT NULL CHECK (rating BETWEEN 0 AND 10)`
  - `refund_count integer NOT NULL DEFAULT 0 CHECK (>= 0)`
  - `purchase_count integer NOT NULL DEFAULT 0 CHECK (>= 0)`
  - `verified boolean NOT NULL DEFAULT false`
- `products`:
  - rename `slug_id` → `slug` (readable, unique, same slug rule as categories:
    `^[a-z0-9]+(-[a-z0-9]+)*$`, ≤ 128 chars). Approved by engineer.
  - drop `price_cents`, `seller_id` (and its index).
  - add `description text NOT NULL DEFAULT ''`, `languages text[] NOT NULL
    DEFAULT '{}'`, `release_date date`, `publisher text`, `developers text[]
    NOT NULL DEFAULT '{}'`, `min_specs jsonb` (nullable; object with `os`,
    `cpu`, `gpu`, `ram`, `storage` strings).
- New `offers`:
  - `_id uuid PK`, `product_id → products ON DELETE CASCADE`,
    `seller_id → sellers ON DELETE RESTRICT`,
    `price_cents integer NOT NULL CHECK (>= 0)`,
    `UNIQUE (product_id, seller_id)`, index on `seller_id`.
- Down migration restores 0001's shape (data loss acceptable: mock seed).
- Seed: ~8 sellers with varied rating/refunds/purchases/verified; every
  product 1–8 offers; descriptions + details for all products (min_specs for
  PC ones); readable slugs; existing sales keep working (seller-scoped sales
  hit that seller's offer).

### Ranking (Go, per request)

- Offer final price = existing `BestPrice(productID, sellerID, price, sales)`.
- Refund rate = `refund_count / purchase_count`; `purchase_count = 0` →
  not low-refund. Low refund = rate ≤ 2 %.
- Recommended candidates, in order: (verified ∧ low refund) then
  (¬verified ∧ low refund); each group by rating desc, then final price asc,
  then seller name. Take top 3.
- Other offers: every offer not in Recommended, by final price asc, then
  rating desc.
- Card "from" price: min final price over the product's offers; original =
  that offer's price, discount from it. Product with no offers: not listed on
  cards (filtered in SQL); product page shows "no offers".

### API (proto, breaking — frontend updated in same change)

- `Product.slug_id` → `slug` (field renumbered as a new field; old reserved).
- `GetProduct(GetProductRequest{slug, viewer_country}) → GetProductResponse`:
  `ProductDetail` (card fields + description, languages, release_date
  (ISO date string, empty if unknown), publisher, developers, min_specs
  (optional message)) + `repeated Offer recommended`, `repeated Offer others`.
- `Offer`: seller name, rating, verified, final/original cents, discount
  percent. Unknown slug → `NotFound`. Slug validated like category slug
  (≤ 128).

### Cache

- Key prefix bumps `catalog:v1:` → `catalog:v2:` (row shapes change).
- New `catalog:v2:product:{slug}`: product row + offer rows with seller stats,
  or missing marker. TTL **60 s** (engineer); missing 30 s.
- Landing/category entries keep 10 min; their rows now carry per-product
  offers (seller id + price) for the "from" price.
- Same failure rules as project 1 (50 ms, fallback, async writes).

### Frontend

- Routes: `app/[lang]/store/[category]/page.tsx` (moved),
  `app/[lang]/[product]/page.tsx` (new). `store` added to reserved slugs;
  product slugs use the same reserved check.
- Category links moved to `/store/`: `page.tsx` showAllHref, `CategoryStrip`,
  `GenreGrid`, `BrandTile`, `CategoryNav`, `MobileMenu`, `SiteFooter`.
- Cards link to `/{lang}/{slug}` and show "From €x".
- Product page sections (mirroring Codevault): cover + title + region/platform
  badges + compatibility; Recommended (up to 3 offer cards, seller rating +
  verified badge, price, Buy stub); Other offers list; description; details
  table (languages, release date, publisher, developers); minimum specs.
- Viewer country is a display flag only: an incompatible product still shows
  its page and offers, with a "can't be activated in your country" warning
  (like Codevault; same `compatible` flag as cards). No region filtering in SQL
  or cache. (Builder-check call.)
- Old URLs (`/{lang}/{category}`, opaque product ids) simply 404; no
  redirects — nothing outside this repo links to them. (Builder-check call.)
- Static mock UI: watchers count, wishlist count, cashback note, Trustpilot
  and Scamadviser badges, newsletter box. Text/numbers fixed in the dict.
- Data via `CatalogSource.getProduct(slug, country)`; `notFound()` on
  NotFound; status script gains `/en/no-such-product` → 404.

### Tests

- Go unit: ranking table tests (verified/unverified, refund boundary 2 % and
  just over, zero purchases, rating ties, sale-discounted prices reorder
  Others, fewer than 3 candidates).
- Integration: GetProduct shape for seeded products; NotFound; cached vs
  plain identical; sale end drops discount with warm cache; cards' "from"
  price = cheapest offer.
- SQLi suite: GetProduct.slug and viewer_country.
- Frontend: product page render (sections, empty offers), links to
  `/store/` and product, reserved slug check, CatalogSource mapping.

## Left to the builder

- Exact seed values (sellers, offers, descriptions) within the rules above.
- File split; proto field numbers; dict copy for mock UI.
