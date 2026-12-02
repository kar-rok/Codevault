# Key delivery, vendors and orders — design

Part 3 of 3 of the flow stubs (account ✓, checkout ✓ PR #27, key delivery),
merged with TODO item 7 (keys schema, seller → vendor rename) because the
engineer chose to build the real data model now instead of a second mock
(approach B). Builds on `docs/research/codevault-purchase-flow.md` (key
state machine, server-side reveal) and `2026-12-02-checkout-stub-design.md`.

## Intent

After paying, a buyer gets one key per unit bought. Each key starts as
**"Key is ready"** behind a scratch cover. Revealing it is a deliberate,
permanent act: it gives up the instant return (support ticket only if the
key does not work). Before reveal the buyer can **Return** the key for a
refund. Keys, stock, orders and vendors live in Postgres so Stripe, Better
Auth and real email later plug in without redoing the model.

## Goals

- **Rename seller → vendor** everywhere in code and data: table, columns,
  constraints, sqlc, Go, proto fields, frontend identifiers, cart cookie
  field. UI copy keeps "Sold by {vendor}".
- **Key stock per offer** (vendor's uploaded codes), seeded with ~5 mock
  codes per offer; a few offers seeded at 0.
- **Reservations**: opening the payment page holds the cart's keys for
  **15 minutes** (engineer). Not enough stock → the line says "Only N left
  from {vendor}" / "Out of stock" and Continue stays disabled, before any
  card details are typed.
- **Orders in Postgres** (replace the frontend's in-memory order store):
  created on pay from held keys; each unit gets a key.
- **Key reveal**: scratch card → ~1 s CSS unscratch animation → code, with
  Copy and "Key doesn't work? Create ticket". Code never reaches the
  browser before reveal.
- **Return**: on unrevealed keys, confirm dialog → key refunded, line price
  refunded (fee not refunded, my call), key goes back to stock (my call:
  the code was never shown). Shows "Returned · €X refunded". Money goes back
  to the original payment method (engineer): mock only, nothing stored
  beyond `refunded_at`; `TODO(stripe)`: real refund.
- **Where keys show**:
  - completion page (after the mock human check), for the paying browser;
  - Account → Keys (real keys above the static mock rows), Account →
    Orders (real orders, refunds shown);
  - guests: a private link `/{lang}/keys/{token}` from the emails.
- **Emails (mock)**: guest checkout asks for an **email** on the payment
  page (accounts use theirs). Two mock emails — purchase confirmation
  (order, total, method) and "Your order is ready" (keys link) — printed to
  the server console like the magic link. `TODO(email)`.
- **Out of stock** (engineer): offer with no free stock shows "Out of
  stock", Add to cart / Buy now disabled. Products with no free stock on any
  offer are **hidden from search** but still reachable by slug (product page
  shows the offers as out of stock). Landing / category rows unchanged (my
  call: engineer named search only).

## Non-goals

- Real payments (Stripe), real email, real Turnstile, Better Auth users.
- Vendor dashboard / uploading keys (seed only).
- Redis stock counter (`TODO(scale)`: atomic per-offer counter in front of
  holds for hot drops). Engineer: no load expected beyond 1 CCU.
- Encrypting codes at rest (`TODO(keys)` before real stock).
- Moving the cart to the backend (stays as built in part 2).

## Anti-goals

- Two buyers ever getting the same code.
- Sending a code to the browser before its reveal is recorded.
- Returning a revealed key, or revealing a returned key.
- Any key or order reachable without ownership: account owner, holder of
  the emailed token, or the browser that just paid (`cv_last_order`).
- `_id` leaving the backend (database rule 4).

## Approaches

- **A. Frontend in-memory keys** like the mock orders. Cheap, but redone
  when the real schema lands. Rejected by engineer.
- **B. Postgres schema + gRPC now, joined with seller → vendor (picked).**
- Holds in **Redis** instead of Postgres: discussed and rejected. Redis can
  lose holds on restart or eviction (oversell or stuck keys), and Postgres
  still needs to record which code went where, so the state would be
  duplicated. Postgres `SKIP LOCKED` transactions are fast enough; the
  Redis counter stays the scaling path.

## Schema (engineer-approved shape)

```
vendors            rename of sellers (columns unchanged; constraints/indexes renamed)
offers.vendor_id   rename of seller_id; sales.vendor_id likewise

holds
  _id, public_id text UNIQUE, expires_at, created_at

key_stock          one row per uploaded code
  _id, offer_id → offers, code text, added_at
  state: available | reserved | sold
  hold_id → holds NULL
  UNIQUE (offer_id, code)

orders
  _id, public_id text UNIQUE ("o-" + random), created_at
  buyer_email text NOT NULL
  account text NULL                 plain-text username until Better Auth (engineer)
  access_token_hash bytea UNIQUE    emailed /keys/{token}; only the hash is stored
  method text, subtotal_cents, fee_cents, total_cents int
  status: incomplete | fulfilled | declined   (declined: my call)
  hold_id → holds NULL               the hold this attempt pays from

order_items
  _id, order_id → orders, offer_id → offers, qty, unit_cents

keys               one per unit bought
  _id, public_id text UNIQUE, order_item_id → order_items
  stock_id → key_stock UNIQUE
  state: unrevealed | revealed | refunded
  revealed_at, refunded_at
```

One goose migration (rename + new tables), `make sqlc`, seed updated
(vendors, stock codes, a few empty offers), and SQL-injection e2e cases for
every new input (hold id, order id, token, key id, email, account).
Builder picks enum representation (CHECK text or Postgres enum), indexes
and `ON DELETE` behaviour consistent with existing migrations.

## Concurrency rules

- Taking stock: `SELECT … FOR UPDATE SKIP LOCKED LIMIT qty` on free rows,
  inside one transaction. Free = `available`, or `reserved` with an expired
  hold. `keys.stock_id UNIQUE` is the database backstop.
- Hold (payment page open / qty change): one transaction; re-uses the
  browser's hold (httpOnly cookie) and re-reserves to match the cart;
  extends `expires_at` to now + 15 min. Shortfall per line returned to the
  page.
- Pay: in one transaction, held keys → `sold`, order + items + keys
  created. Expired hold → try to re-reserve; shortfall → back to payment
  with the stock message, no order.
- Provider methods: hold lasts until Approve / Decline (extended while the
  order is incomplete); Decline releases it.
- Order lifecycle (my call): pay creates the order + items as `incomplete`
  linked to the hold. No `keys` rows yet: a key row means a sold unit.
  Settle success → held stock `sold`, `keys` rows created, order
  `fulfilled`, all in one transaction. Card decline or provider Decline →
  order `declined`; card decline keeps the hold (buyer retries with a new
  order on the same hold), provider Decline releases it. Two RPCs: create,
  settle.
- Reveal: `UPDATE keys SET state='revealed', revealed_at=now() WHERE
  public_id=$1 AND state='unrevealed' RETURNING …` + ownership check; code
  returned only from that path (or for already-revealed keys).
- Return: same pattern on `state='unrevealed'` → `refunded`; stock row back
  to `available`; atomic, so reveal and return cannot both win.
- Stock counts (product pages, search filter) go through the existing Redis
  catalog cache; hold / sale / return invalidate that product's entries.
- Ownership before Better Auth (my call): the backend is only reachable
  from the Next.js server, so it trusts the `account` the frontend sends from
  the mock session. `TODO(auth)`: verified identity once Better Auth lands.
  `cv_last_order` stays the order's public id in an httpOnly cookie, as in
  part 2.
- Pool size configurable (`DB_MAX_CONNS`).

## API (gRPC, new `orders` service; names left to the builder)

Hold cart lines → hold id + per-line shortfall; release hold; create order
from hold (method, email, account, amounts computed server-side from offer
prices) → order + plain access token (returned once, for the email link);
settle provider order (approve / decline); get order (by public id + owner
or token); list orders / keys by account; reveal key; return key. Catalog
responses gain per-offer stock (`in_stock` / count) and search excludes
products with no free stock. Frontend prices, fee table and card outcome
rules stay in the frontend as in part 2 unless the builder finds a reason
to move them (totals must be computed server-side from DB prices).

## Frontend

- Payment page: guest email field; hold on render; stock messages per line.
- Completion page: after the human check, scratch cards for the order's
  keys instead of "order ready" only.
- `/{lang}/keys/{token}`: same cards, no login.
- Account Keys / Orders: real data above the mock rows; keys reveal / return
  in place.
- Scratch card: "Key is ready", warning "Revealing the key ends instant
  returns. If the key doesn't work, open a ticket.", Reveal + Return.
  Reveal animates the cover away (respect `prefers-reduced-motion`).
- Offer cards / featured offer: "Out of stock" + disabled buttons.
- Remove `lib/orders/*` in-memory store and nonce once the backend replaces
  them (nonce role taken by the hold / order idempotency; builder decides).

## Tests

Go: migration up/down, sqlc queries, hold/pay/reveal/return state rules,
concurrent holds (N goroutines on M < N keys → exactly M succeed, no
duplicate codes), expired hold reuse, return → stock available, ownership
checks, SQL-injection suite. Frontend: payment stock messages and email
field, scratch card states (ready / revealing / revealed / returned),
return confirm, key page by token, account keys/orders, out-of-stock
offers, status script for `/en/keys/<bad>` → 404.

## Left to the builder

Proto names and message shapes, enum representation, code format
(`XXXXX-XXXXX-XXXXX`), animation details, copy, hold cookie name, how the
frontend wires hold refresh, error mapping to gRPC codes.
