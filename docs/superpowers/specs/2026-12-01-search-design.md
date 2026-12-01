# Catalog search — design

Builds on the product page (PR #18) and the region popup branch (issue #19),
whose "Find one for your country" link already points at
`/{lang}/all?text={product name}`.

## Intent

The header search box exists (inline on desktop, overlay on mobile) with mock
recent/trending lists, but typing finds nothing. Make it search the catalog:
results appear while typing, and Enter opens a full results page. Typos must
still match ("eldn ring" → Elden Ring), so matching is fuzzy.

## Goals

- Live results in the header dropdown while typing, from 3 characters.
- Requests debounced (~300 ms after the last keystroke); a stale in-flight
  request is aborted when a newer one starts.
- Enter (or "see all") opens `/{lang}/all?text={query}` with every match as
  product cards, same grid as category pages.
- Recent searches saved per browser in `localStorage` (engineer): last 5,
  newest first, a repeat moves to the top, remove button deletes it. Mock
  "Payday 3" entry dropped; new visitors see no recent list.
- Fuzzy matching with Fuse.js on product name (main), platform and region.
- Results priced per request like every other card (sales, "from" price,
  compatibility for the viewer's country).

## Non-goals

- Filters, sorting, facets, pagination (42 mock products).
- Server-side recent searches (needs user accounts, which don't exist).
- Searching descriptions, sellers or categories.
- Search analytics.

## Anti-goals

- A stale sale price in results (prices must come from the backend per request).
- Search text reaching SQL or a Redis key (it never leaves the Next.js server
  except in the URL).
- A request per keystroke, or results from an older query replacing newer ones.
- `_id` leaving the backend.

## Approaches

- **A. Fuse on the Next.js server (picked by engineer).** A new backend RPC
  returns every product as a priced card; a Next.js route handler runs Fuse
  over them and returns top matches. One place for search logic, prices
  always fresh, small payload to the browser.
- B. Fuse in the browser over a downloaded catalog. Rejected: stale prices
  while the page stays open, whole catalog shipped to every visitor, doesn't
  scale past a few hundred products.
- C. Fuzzy search in the Go backend. Rejected: can't use Fuse (JS library).
- **Elasticsearch: considered, decided against.** It is the usual answer for
  catalog search at scale (relevance tuning, typo tolerance, facets), but this
  is a mock project with 42 products: another service to run, seed and keep in
  sync with Postgres costs far more than it gives. Fuse behind a small
  interface can be swapped for it later.

## Design

### Backend

- New RPC `ListProducts(ListProductsRequest{viewer_country}) →
  ListProductsResponse{repeated Product products}`: every product that has
  offers, priced and with compatibility, ordered by name. Same `Product`
  message as cards.
- `Store.AllProducts(ctx)` → raw rows (same shape as category product rows:
  product columns + offer arrays). New sqlc query, no schema change.
- Cache key `catalog:v2:all-products`, TTL 10 min (Default), cache-aside like
  landing items; prices computed per request from cached rows.
- SQLi suite: `ListProducts.viewer_country`.

### Frontend

- `CatalogSource.listProducts(country): Promise<ProductView[]>`.
- `lib/search/`: `searchProducts(products, text, limit?)` wraps Fuse
  (keys: name weight 0.8, platform label 0.1, region label 0.1; threshold
  ≈0.4; `ignoreLocation`). Pure function, unit-tested with typo cases.
- Route handler `app/api/search/route.ts`: `GET ?text=&lang=` → JSON
  `{ results: ProductView[] }` (top 6 for the dropdown). `text` trimmed;
  under 3 or over 100 characters → empty results (400 over 100). Runs per
  request (`dynamic`), viewer country from `viewerCountry()`.
- Results page `app/[lang]/all/page.tsx`: reads `?text=`, all matches as
  `ProductCard` grid; heading with the query; empty state "No results for
  …"; under 3 characters → prompt to type more. `all` added to reserved slugs.
- Header `Search`: below 3 characters show recent/trending as today; from 3,
  debounced fetch to `/api/search`, show results (name, platform, price,
  link to product) with loading and "no results" states; Enter and a
  "See all results" row go to `/{lang}/all?text=`. Recent/trending items
  also navigate there. A submitted query (Enter, "See all", or picking a
  result) is saved to recent searches.
- `useRecentSearches()` hook: reads `localStorage` key `codevault:recent-searches`
  after mount (server render shows none, so no hydration mismatch); ignores
  corrupt or unavailable storage (private mode) and falls back to memory.
- Remove the `TODO(search)` on the "Find one for your country" link.

### Tests

- Go: integration `ListProducts` (offerless product absent, prices match
  category listing, cached vs plain equal); SQLi input.
- Frontend: `searchProducts` (exact, typo, platform word, no match, limit);
  route handler (short text → empty, long → 400, results shape);
  Search component with fake timers (no request under 3 chars, one request
  after debounce for rapid typing, stale response ignored, Enter navigates);
  results page (grid, empty state, short query); reserved slug `all`;
  recent searches (saved on submit, max 5, dedupe to top, remove, corrupt
  JSON ignored, storage throwing doesn't break search).
- Status script: `/en/all?text=elden` → 200 with backend, 500 without.

## Left to the builder

- Exact Fuse threshold/weights within the above, tuned by the typo tests.
- Dropdown row layout (reuse card pieces where sensible), dict copy.
- Debounce hook placement.
