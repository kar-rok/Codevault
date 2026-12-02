# Checkout flow stub — design

Part 2 of 3 of the flow stubs (account panel ✓, checkout, key delivery).
Builds on `docs/research/codevault-purchase-flow.md` and the account stub
(`2026-12-02-account-stub-design.md`). Issue #26.

## Intent

Product pages have "Add to cart" / "Buy now" buttons that do nothing, and
the header cart icon points at a missing `/en/cart`. Stub the whole purchase
funnel end to end, mirroring the reference store's screens (screenshots the
engineer supplied), so Stripe, real orders and key reveal later swap in
behind the same shape. Everything is mock; the shape is real.

## Goals

- **Add to cart** (featured offer, offer cards, product cards) adds that
  seller's offer, qty 1, and opens the **"Added to cart" modal**: cart icon
  with green check, "Added to cart", "You have **N items** in your cart",
  buttons **Continue shopping** (yellow, closes) and **View cart** (outline,
  → `/checkout`).
- **Buy now** adds the offer and goes straight to `/checkout`.
- **Header cart icon** opens a **mini-cart** dropdown "My shopping cart"
  (close ×): lines (image, name, seller, qty, price), total, **View cart**.
  Empty: info icon, "Your shopping cart is empty", "It seems you haven't
  chosen your products yet". Icon shows an item-count badge when non-empty.
- **Checkout shell** (all `/checkout*` pages): distraction-free header —
  logo, 3-step bar **Cart → Payment → Get your product** (done steps get a
  check, current is highlighted), locale; no search, category nav or footer.
- **`/{lang}/checkout` — cart.** "My cart": per line Sold by {seller},
  product name, "Digital product", qty − n +, line price, cashback line,
  wishlist and remove icons. **Summary**: "Proceed to checkout" (yellow),
  "N products" sum, Service fee "--" (?), **Total**, cashback; "Got discount
  code?" fold-out. Empty cart: info icon, "Your cart is empty", subtitle,
  "Back to Homepage".
- **`/{lang}/checkout/payment`.** Left: payment methods as radio rows (logo
  tile, name, subtitle): Codevault Wallet (balance €0.00, disabled), Credit
  or debit card, PayPal, a few banks, Apple Pay, Google Pay, Crypto. Picking
  card expands the **card form** (card number, cardholder's name, exp. date,
  CVC; "Your payment is secure"). Right: order summary (lines with qty
  controls), Sub-total, Service fee (filled once a method is picked),
  **Total**, "Payment collected on behalf of {seller}" (or "multiple
  sellers"), **Continue** (disabled until a method is chosen and, for card,
  the form is filled), terms text.
- **Mock payment outcome** (engineer: Stripe-style test mode):
  - Card `4242 4242 4242 4242` → success; `4000 0000 0000 0002` → decline;
    any other number → decline.
  - Every other method → **fake provider page** (`/checkout/provider`,
    neutral "Mock payment provider", amount, **Approve** / **Decline**).
  - Decline → back to `/checkout/payment` with the dismissible **"Invalid
    credit card data"** box (or "Payment was declined" for non-card), cart
    kept.
  - Success → **`/checkout/complete/{orderId}`**: "This may take a while…"
    loader, then "Arranging the products…" / "We are carefully packing your
    products for the delivery.", then **"Get your product"**: "Safety first,
    are you a real human being?" with a **mock Turnstile** box ("Verifying…"
    → check), then "Your order is ready" + link to **Keys library**. "Having
    issues? Create ticket" box (link to account Tickets). Cart is emptied.
- **"Inspired by your picks" (engineer)**: below the cart, up to **3
  products frequently bought together** with what's in the cart. For every
  fulfilled order that contains any cart product, count the *other* products
  in it; show the top 3 by count, excluding products already in the cart
  (e.g. 5 orders pair GTA 6 with PSN Card $20, 3 pair it with FS 2025 → PSN
  Card ranks first). Cards reuse `ProductCard`. Stub reads the in-memory
  mock orders; when fewer than 3 come out (fresh server), fill from the
  landing `recommended` row from `getLanding` (my call), skipping cart items. Hidden if
  still empty. `TODO(checkout)`: same query in SQL over the orders table.
- **Orders**: each payment attempt creates a new mock order (decline →
  `incomplete`; provider orders are `incomplete` until Approve flips them to
  `fulfilled`; several incomplete orders per cart are fine), a mock order (lines, totals,
  method, status `fulfilled` | `incomplete`). Logged-in users see their mock
  orders at the top of **Account → Orders** (above the static mock rows).

## Non-goals

- Real payments (Stripe), real key reveal / Turnstile (part 3), real email
  receipt. `TODO(checkout)` / `TODO(stripe)` / `TODO(keys)` markers.
- Discount codes working: fold-out with input, **Apply disabled**,
  `TODO(checkout)` (seed has a `WELCOME10` code sale with no query yet).
- Trustpilot, donation box, wishlist action (icons render, do nothing yet).
- Backend / proto / database changes.

## Anti-goals

- **Locked-in prices.** Neither cookie nor server cart stores a price.
  Every render (mini-cart, cart, payment, order creation) re-fetches current
  prices. A line whose offer disappeared shows "No longer available", is
  excluded from totals and blocks Continue until removed (engineer: refetch,
  never hard-lock).
- Trusting the browser for amounts: totals and the order are computed on the
  server from the backend's prices.
- Card numbers stored or logged anywhere (only the outcome is kept).
- A cart that works only with JavaScript for adding is acceptable; reading
  the cart pages must not depend on client state (server-rendered).

## Approaches

- **A. Next.js cookie cart + server store (picked by engineer).**
  Logged out: cart lives in a cookie. Logged in: cart lives server-side per
  account with a TTL. Next.js server actions mutate it; pages re-price via
  the existing catalog `getProduct`. Later the account cart moves to
  **Redis with TTL** (engineer: not permanent in the DB).
- B. Browser storage only. Rejected: header count flickers in after load;
  server never sees the cart.
- C. Backend cart (Redis/Postgres + proto). Rejected for the stub:
  throwaway proto/tables.

## Design

- **Cart line** = `{ slug, seller, qty }` (offer identity = product slug +
  seller name; seller names are unique). qty 1–10 (my call), max 20 lines
  (my call; keeps the cookie small).
- **Guest cart**: cookie `cv_cart`, JSON lines, httpOnly, SameSite=Lax,
  path `/`, **1-day max-age** (engineer). Parsed defensively: bad JSON or
  invalid lines are dropped.
- **Account cart**: in-memory store on `globalThis` (like the auth store),
  keyed by username, **TTL 3 days, reset on every change** (engineer: "a
  few days"). On login (magic-link verify) the guest cookie merges into the
  account cart (quantities add, capped) and the cookie is cleared. Magic-link
  verify is the only way a session starts (no password login exists).
  `TODO(cart)`: move to Redis `EXPIRE`.
- **`lib/cart`** (server-only): `getCart()`, `addLine`, `setQty`,
  `removeLine`, `clearCart`, `mergeGuestCart(username)`; `priceCart(lines,
  country)` → priced lines + subtotal, using `getCatalog().getProduct`
  per distinct slug (backend already caches).
- **Region-incompatible products (engineer)**: can be added and bought; the
  cart, mini-cart and payment lines show a red "Can't activate in your
  region" note. Not counted as unavailable.
- **Numeric prices (my call)**: the catalog mapper (`grpc-source.ts`) also
  exposes `finalCents` / `originalCents` on `OfferView` (proto already has
  cents; frontend-only change). All maths in integer EUR cents; currency is
  always EUR. No parsing of formatted strings.
- **Product-card Add to cart (my call)**: cards have no seller, so the
  server action fetches the product and adds its **featured offer** (first
  recommended, else cheapest other) — the same offer the product page shows.
- **Mutations** via server actions (`addToCart(slug, seller, mode:
  "modal" | "buy")`, `updateQty`, `removeFromCart`); pages re-render.
- **Service fee (mock, my call)**: none until a method is picked; card,
  Apple Pay, Google Pay: 4% + €0.30; PayPal: 5% + €0.35; banks: €0.49;
  crypto: 1%; wallet: €0. Shown as "--" before a method is chosen.
- **Orders**: in-memory on `globalThis`: id (`o-` + 6 random base36), owner
  (username or `null` for guests), lines with prices at purchase time,
  subtotal, fee, total, method, status, createdAt. `TODO(checkout)`:
  Postgres orders table (schema needs engineer sign-off, part of the later
  keys/vendor schema work).
- **Payment submit**: server action reads method (+ card number for card),
  re-prices the cart, creates the order, decides outcome, redirects:
  success → `/checkout/complete/{id}`, decline → `/checkout/payment?error=card|declined`,
  provider methods → `/checkout/provider?order={id}`. Provider Approve /
  Decline is another server action that flips the order's status.
- **Complete page** checks the order exists and is `fulfilled`, else
  redirects to the cart. Guest order pages are reachable only by the
  browser that paid (order id kept in a short-lived httpOnly cookie,
  `cv_last_order`), logged-in ones by owner.
- **Header**: cart icon becomes a button opening `MiniCart` (client), fed
  server-priced cart data from the layout.
- **Checkout shell**: a route group so `/checkout*` uses its own header and
  no footer/category nav.

## Tests

lib/cart (cookie parse/serialise, caps, TTL expiry, merge on login),
pricing (missing offer → unavailable, totals), fee table, payment outcomes
(4242 success, 0002 decline, other decline, provider approve/decline),
order visibility (owner / last-order cookie), pages: modal, mini-cart empty
and filled, cart page lines/empty, payment form gating Continue, decline
banner, complete page steps, account Orders shows new order. Status script:
`/en/checkout` 200, `/en/checkout/payment` with empty cart → redirect to
cart, `/en/checkout/complete/x` → redirect.

## Left to the builder

Copy, icons, logo tiles (text badges, no brand logos), loader timings,
component split, mock bank list.
