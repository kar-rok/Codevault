# Stream F: order details page and order search

Issue #38, branch `feat/ISSUE-38`, after stream E. Same PR.

## Intent

On Account → Orders, "Details" is inert text, and so are the search box and "Reset filters". The user tested stream E and asked for an order details page like their reference screenshot: products with delivery status, payment details (status, reason, method, date), order summary. A short design: the approach follows from data the backend already has, plus two stored facts.

## Decisions (user, 2026-12-08)

- Migration `0012` (`paid_at`, `decline_reason`) signed off, shape below.
- The search box and Reset filters are made to work (not removed).
- No receipts/invoices section: there is no data for it, and placeholders are not allowed.

## Approaches

1. **Chosen: server page on `GetOrder` + migration 0012.** Real payment date and decline reason.
2. No schema change: only the placed date and a generic "Payment failed". Rejected by the user: less detail.

## Design

- **Route** `/[lang]/account/orders/[orderId]` (server component). Loads the order through the existing `GetOrder` with the signed-in session. An order that does not belong to the user, an unknown id or a malformed id → `notFound()`. Signed out → same redirect as the other account pages.
- **Orders list:** "Details" becomes a `Link` to that route, labelled for screen readers with the order id.
- **Page sections** (existing account styling, no new colours):
  1. Breadcrumb: Orders › Order; heading "Order #<id>"; "Placed: <date>".
  2. **Ordered products:** one row per key, or per item for orders without keys. Each row shows cover (`image_key` → same image helper as product cards; none → text tile), name, unit price, vendor, and delivery status. The statuses are:
     - Delivered (key unrevealed or revealed);
     - Returned (+ refund amount, or "owed" when `refund_owed`);
     - Payment incomplete (order incomplete);
     - Not delivered (declined / paid_unfulfilled).
     - A link to Account → Keys for delivered keys. No key codes on this page.
  3. **Payment details:**
     - The status headline is one of Paid, Payment incomplete, Payment failed, or Refunded (paid_unfulfilled).
     - The decline reason text comes from `decline_reason`; with no reason, show a generic line.
     - Payment method label (`METHODS`).
     - Payment date (`paid_at`) when set.
  4. **Order summary:** subtotal, discount line (code + amount) when set, fee, total.
- **Proto (additive):**
  - `OrderItem.image_key` (string, empty when none);
  - `Order.paid_at` (Timestamp, unset when null);
  - `Order.decline_reason` (string, empty when none).
  - `buf breaking` (WIRE_JSON) stays green.
- **Backend writes:**
  - `paid_at = now()` when an order becomes `fulfilled` or `paid_unfulfilled` (money taken). Demo sample orders count too.
  - `decline_reason` is set wherever an order becomes `declined` or `paid_unfulfilled`:
    - mock bank refused → `bank_declined`;
    - code used meanwhile → `discount_used`;
    - superseded by a newer attempt on the same hold (`DeclineIncompleteOnHold`) → `superseded`;
    - Stripe paid but keys gone → `out_of_stock`;
    - Stripe paid but code used → `discount_used`.
- **Order search:**
  - A GET form with `?q=` on `/account/orders` filters the user's orders on the server, case-insensitive, by product name or order id.
  - The filter lives in the frontend over `listOrders()`. The list is already per-user and loaded in full, so there is no new RPC and no SQL input.
  - `q` is trimmed and capped at 100 chars.
  - "Reset filters" links to `/account/orders`.
  - No match → an empty-state line.
- **Copy:** en.json keys for the headings, statuses, each reason, and the empty state.

## Migration 0012 (signed off 2026-12-08)

```sql
-- +goose Up
ALTER TABLE orders
    ADD COLUMN paid_at timestamptz NULL,
    ADD COLUMN decline_reason text NULL
        CHECK (decline_reason IN ('bank_declined', 'discount_used', 'superseded', 'out_of_stock'));
-- +goose Down
ALTER TABLE orders DROP COLUMN decline_reason, DROP COLUMN paid_at;
```

Existing rows keep NULLs. Then `make sqlc`. Seed: no change unless a check needs one, and record it if so.

## Constraints

- Same as stream E: ports, commits, no secrets, no new runtime dependencies, Next 16 docs, `_id` never leaves the backend.
- Any schema change beyond 0012: stop and ask.
- Tests:
  - access: another user's order → 404; signed out → redirect;
  - each status/reason renders;
  - search filters and resets, and a `q` with SQL/HTML metacharacters is treated as text;
  - backend sets `paid_at`/`decline_reason` on each transition.
- `bun run audit` stays green, with the details page added to the crawl and the mobile checks.

## Left to the builder

Exact copy, row layout details, commit split.

## Results (2026-12-08)

Shipped on `feat/ISSUE-38`: migration 0012 (verbatim) and every status write records `paid_at`/`decline_reason`; proto `Order.paid_at`/`decline_reason` and `OrderItem.image_key` (additive); `/[lang]/account/orders/[orderId]` with ordered products (delivery status per key, or per item without keys), payment details and order summary; "Details" links to it; the orders search box and Reset filters work. Seed unchanged (no seeded orders).

Verification: Go unit 104 passed; Go integration 273 passed; `buf lint` and `buf breaking` against `origin/dev` green; vitest 758 passed (13 skipped, as before); tsc and biome clean (the one pre-existing info in `KeyCard.tsx` unchanged); `next build` ok; `test:status` 27 ok (new: `/en/account/orders/<id>` signed out → 307); `bun run audit` exit 0 (182 links, 0 failed; 0 mobile failures; 0 Lighthouse misses, payment best-practices 77 still the accepted Stripe miss). cv-audit torn down, ports 3130/50151/55432/56379 free.

Deviations:
- A Stripe payment that lands on an order already superseded (declined) becomes `paid_unfulfilled` with `out_of_stock`: its keys are no longer held. Mock-bank approvals count as paid too (`paid_at` set on every `fulfilled`, as specified).
- `OrderView.paidAt` is an ISO string like `createdAt`, not a `Date`. The frontend reason type is `OrderDeclineReason` (`DeclineReason` already names the discount refusal type in `backend.ts`). `OrderView.keys` are `OwnedKey`s (with cover), and `ProductRow` carries `qty` for multi-quantity items.
- `METHODS` stays in `lib/checkout/fees.ts` (checkout uses it); `lib/orders/details.ts` adds `methodLabel`, used by the list and details pages and `formatDateTime` (locale, UTC).
- Dates on the details page are shown in UTC with a "UTC" suffix, so server and browser render the same text.
- The search box placeholder now reads "Search by product name / order ID". The search form is a plain `<form method="get">`; the empty-state line is a `role="status"` paragraph.
- Proto commit scoped `repo/orders` (the skill's projects are frontend/backend/repo). The audit changes got their own `test(frontend/audit)` commit, and a follow-up fix keeps the order id's case in the upper-cased heading and lets the side panels use their full width (seen on the audit screenshots).
- Audit: `seededUserOrders()` gives the seeded user a fulfilled and a bank-declined order by SQL (as `secondUser` does); the crawl reaches their details pages through the list's links and fails if none was crawled. `/en/account/orders?q=no-such-order-zzz` is a crawl seed and a mobile target.

Open risks: orders paid before 0012 show no payment date and a generic reason line; the keys-library search box on `/account/keys` is still inert (out of scope here).
