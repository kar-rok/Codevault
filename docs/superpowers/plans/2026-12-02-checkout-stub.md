# Checkout Stub Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mock purchase funnel end to end: add to cart (modal / buy now), header mini-cart, `/checkout` cart, payment, mock provider, post-payment complete page, orders in Account.

**Architecture:** Frontend only. `lib/cart` (server-only) keeps the guest cart in an httpOnly cookie and the account cart in a `globalThis` map with a TTL; every read re-prices through `getCatalog().getProduct`. `lib/orders` keeps mock orders in memory. Server actions mutate; server components render; client components only for the modal, mini-cart, payment form and complete-page loader.

**Tech Stack:** Next.js 16 App Router (server actions, `cookies()`, `proxy.ts`), React 19, Tailwind, lucide-react, vitest + Testing Library, Biome, bun.

**Spec:** `docs/superpowers/specs/2026-12-02-checkout-stub-design.md`

## Global Constraints

- No backend / proto / DB changes. All money integer EUR cents; format with `formatEur` (`lib/catalog/format.ts`).
- No price is ever stored in a cart (cookie or server). Re-price on every render and on order creation.
- Never store or log card numbers; only the outcome is kept.
- Cart line `{ slug, seller, qty }`; qty 1–10; max 20 lines.
- Guest cookie `cv_cart`: JSON, httpOnly, SameSite=Lax, path `/`, max-age 86400, `secure` in production. Bad JSON / invalid lines dropped.
- Account cart TTL 3 days (259200000 ms), reset on every change. `TODO(cart)`: Redis `EXPIRE`.
- Fees: card / apple / google 4% + 30c; paypal 5% + 35c; banks 49c; crypto 1%; wallet 0. Round half up to cents.
- Test cards: `4242424242424242` success; any other (incl. `4000000000000002`) decline. Spaces ignored.
- Order id `o-` + 6 base36 chars. Status `fulfilled` | `incomplete`.
- `cv_last_order` cookie: httpOnly, SameSite=Lax, path `/`, max-age 3600.
- Copy goes in `i18n/dictionaries/en.json` under a new `checkout` key (plus `cart` for modal/mini-cart). No brand logos: text badge tiles.
- Use own ports only (frontend 3124, throwaway PG 55432). Run `bunx next typegen` after adding pages.
- TODO markers: `TODO(checkout)`, `TODO(stripe)`, `TODO(keys)`, `TODO(cart)`.

## Review Focus

1. Tampered `cv_cart` cookie (non-JSON, qty 999, 500 lines, missing seller, non-string slug) → sanitised silently, page still renders. Test in Task 2.
2. Offer disappears between add and pay (seller removed / product 404) → line "No longer available", excluded from totals, Continue disabled, payment action refuses. Tests in Tasks 3 and 9.
3. Payment action called with an empty or all-unavailable cart (stale tab, double submit) → redirect to `/checkout`, no order created. Test in Task 9.
4. Someone else's order id in `/checkout/complete/{id}` or `/checkout/provider?order=` → redirect to `/checkout`. Test in Task 4 (`canView`) and Task 10.
5. Adding an 11th unit / 21st line → capped, no error. Test in Task 2.

## File map (my calls)

- Shell switch instead of route groups (deviation, my call): moving every page into `(store)` would also strip the header from `[lang]/not-found.tsx`. Instead `proxy.ts` sets `x-pathname` on `/checkout` paths too and `[lang]/layout.tsx` renders `CheckoutHeader` (no footer) when the path starts with `/{lang}/checkout`. Same visible result.

```
lib/catalog/types.ts, grpc-source.ts      + finalCents/originalCents, featuredOffer()
lib/cart/line.ts         pure: CartLine, sanitize, addTo, setQtyIn, removeFrom, mergeLines
lib/cart/store.ts        account cart map + TTL
lib/cart/index.ts        server-only: getCart/addLine/setQty/removeLine/clearCart/mergeGuestCart
lib/cart/price.ts        priceCart
lib/checkout/fees.ts     METHODS, feeCents
lib/orders/store.ts      createOrder/getOrder/setStatus/listOrders/canView
lib/orders/pay.ts        cardOutcome
lib/orders/picks.ts      boughtTogether
app/actions/cart.ts      addToCart/updateQty/removeFromCart  ("use server")
app/actions/pay.ts       payOrder/resolveProvider            ("use server")
components/cart/         AddToCartButton, AddedModal, MiniCart, CartLineRow, Summary
components/checkout/     CheckoutHeader, StepBar, PaymentForm, CompleteFlow
app/[lang]/checkout/     page, payment/page, provider/page, complete/[orderId]/page
```

---

### Task 1: Numeric prices and featured offer

**Files:** Modify `lib/catalog/types.ts`, `lib/catalog/grpc-source.ts`; Create `lib/catalog/featured.ts`; Test `lib/catalog/grpc-source.test.ts`, `lib/catalog/featured.test.ts`. Update fixtures that build `OfferView` (grep `sellerName:` in tests).

**Interfaces:** Produces `OfferView.finalCents: number`, `OfferView.originalCents: number`; `featuredOffer(page: ProductPageView): OfferView | null` (first recommended, else cheapest of `others` by `finalCents`, else null).

- [ ] Test: `toOffer` mapping in grpc-source test asserts `finalCents === 1018`, `originalCents` equal to proto values.
- [ ] Test `featured.test.ts`: recommended non-empty → `recommended[0]`; empty recommended → lowest `finalCents` in others; both empty → `null`.
- [ ] Run `bunx vitest run src/lib/catalog` → FAIL.
- [ ] Implement; make `FeaturedOffer` call site (product page) use `featuredOffer` if it duplicates that logic.
- [ ] `bunx vitest run src/lib/catalog && bunx tsc --noEmit` → PASS.
- [ ] Commit `feat(frontend/catalog): expose offer cents and featured offer`.

### Task 2: Cart lines, cookie and account store

**Files:** Create `lib/cart/line.ts`, `lib/cart/store.ts`, `lib/cart/index.ts`; Tests `lib/cart/line.test.ts`, `lib/cart/store.test.ts`, `lib/cart/index.test.ts` (mock `next/headers` cookies and `@/lib/auth/session`).

**Interfaces:**
- `type CartLine = { slug: string; seller: string; qty: number }`; `MAX_QTY = 10`, `MAX_LINES = 20`, `CART_COOKIE = "cv_cart"`.
- `sanitize(raw: unknown): CartLine[]` (drops invalid, clamps qty, merges duplicates, truncates to 20); `parseCookie(v?: string): CartLine[]`.
- `addTo(lines, slug, seller, qty=1)`, `setQtyIn(lines, slug, seller, qty)` (qty < 1 removes), `removeFrom(lines, slug, seller)`, `mergeLines(a, b)` — all pure, return new arrays, respect caps.
- store: `getAccountCart(user: string, now = Date.now()): CartLine[]` (expired → `[]` and deleted), `setAccountCart(user, lines, now = Date.now())`, `ACCOUNT_TTL_MS = 259_200_000`.
- index (server-only): `getCart(): Promise<CartLine[]>`, `addLine(slug, seller)`, `setQty(slug, seller, qty)`, `removeLine(slug, seller)`, `clearCart()`, `mergeGuestCart(username: string, cookieValue?: string): void`. Session present → account store; else cookie with options from Global Constraints.

- [ ] Tests (line): bad JSON → `[]`; `[{slug:"a",seller:"s",qty:999}]` → qty 10; 25 distinct lines → 20; missing seller / numeric slug dropped; `addTo` existing line increments and caps at 10; 21st line ignored; `setQtyIn(...,0)` removes; `mergeLines` adds quantities capped.
- [ ] Tests (store): set at t0, read at t0+3d−1 → lines; read at t0+3d+1 → `[]`; set again at t0+2d resets so read at t0+4d → lines.
- [ ] Tests (index): guest `addLine` writes cookie `cv_cart` with `httpOnly`, `sameSite:"lax"`, `maxAge:86400`; logged-in `addLine` leaves cookie untouched and store has line; `mergeGuestCart("u", cookie)` merges into store.
- [ ] Run → FAIL. Implement. Run `bunx vitest run src/lib/cart` → PASS.
- [ ] Commit `feat(frontend/cart): add cookie and account cart store`.

### Task 3: Pricing and fees

**Files:** Create `lib/cart/price.ts`, `lib/checkout/fees.ts`; Tests alongside.

**Interfaces:**
- `type PricedLine = CartLine & { name: string; imageUrl: string|null; platform: Platform; compatible: boolean; available: boolean; unitCents: number; lineCents: number }` (unavailable → cents 0, name = slug if product missing).
- `type PricedCart = { lines: PricedLine[]; count: number; subtotalCents: number; hasUnavailable: boolean; sellers: string[] }` (count/subtotal over available only).
- `priceCart(lines: CartLine[], country: string, catalog = getCatalog()): Promise<PricedCart>` — one `getProduct` per distinct slug; offer found by `sellerName` in recommended ∪ others.
- `type MethodId = "wallet"|"card"|"paypal"|"bank-swedbank"|"bank-seb"|"bank-luminor"|"apple"|"google"|"crypto"`; `METHODS: {id, kind: "wallet"|"card"|"provider", label, subtitle}[]`; `feeCents(method: MethodId, subtotal: number): number`.

- [ ] Tests (price, fake catalog): two lines priced, subtotal = sum of `finalCents*qty`; seller missing → `available:false`, excluded, `hasUnavailable`; product null → same; incompatible product stays available with `compatible:false`; `getProduct` called once for two sellers of one slug.
- [ ] Tests (fees): `feeCents("card",1000)===70`, `("paypal",1000)===85`, `("bank-seb",1000)===49`, `("crypto",1000)===10`, `("wallet",1000)===0`, `("crypto",1050)===11` (half up).
- [ ] Run → FAIL. Implement. Run → PASS. Commit `feat(frontend/checkout): price cart and mock fees`.

### Task 4: Orders, outcomes, picks

**Files:** Create `lib/orders/store.ts`, `lib/orders/pay.ts`, `lib/orders/picks.ts`; Tests alongside.

**Interfaces:**
- `type Order = { id; owner: string|null; lines: {slug; seller; name; qty; unitCents}[]; subtotalCents; feeCents; totalCents; method: MethodId; status: "fulfilled"|"incomplete"; createdAt: string }`.
- `createOrder(input: Omit<Order,"id"|"createdAt">): Order`, `getOrder(id)`, `setStatus(id, status)`, `listOrders(owner: string): Order[]` (newest first), `canView(order, user: string|null, lastOrderId?: string): boolean` (owner match, or guest order whose id equals `lastOrderId`).
- `cardOutcome(number: string): "success"|"decline"` (strip whitespace; only `4242424242424242` succeeds).
- `boughtTogether(cartSlugs: string[], orders: Order[], limit = 3): string[]` — fulfilled orders containing any cart slug; count other slugs; sort count desc then slug asc; exclude cart slugs.

- [ ] Tests: id matches `/^o-[0-9a-z]{6}$/`; `canView` true for owner, false for other user, true for guest with matching last-order id, false without; `cardOutcome("4242 4242 4242 4242")==="success"`, `"4000 0000 0000 0002"` and `"1234"` decline; picks: 5 orders gta+psn20, 3 gta+fs25 → `["psn20","fs25"]`; incomplete orders ignored; cart slugs excluded.
- [ ] Run → FAIL. Implement. Run → PASS. Commit `feat(frontend/orders): add mock orders and payment outcome`.

### Task 5: Cart server actions and login merge

**Files:** Create `app/actions/cart.ts`; Modify `app/api/auth/verify/route.ts`; Tests `app/actions/cart.test.ts`, existing verify test.

**Interfaces:** `addToCart(slug: string, seller: string | null, mode: "modal"|"buy", lang: string): Promise<{ count: number }>` (seller null → `featuredOffer`; unknown offer → no-op; `"buy"` → `redirect(/{lang}/checkout)`); `updateQty(slug, seller, qty): Promise<void>`; `removeFromCart(slug, seller): Promise<void>`; all `revalidatePath("/", "layout")`. Verify route calls `mergeGuestCart(username, cookie)` and deletes `cv_cart` on the response.

- [ ] Tests: seller null adds the featured seller; nonexistent seller doesn't add; `"buy"` calls `redirect("/en/checkout")`; returns total item count; verify sets session and expires `cv_cart` and account cart has the guest lines.
- [ ] Run → FAIL. Implement. Run → PASS. Commit `feat(frontend/cart): add cart actions and merge on login`.

### Task 6: Add to cart UI

**Files:** Create `components/cart/AddToCartButton.tsx` (client), `components/cart/AddedModal.tsx`; Modify `FeaturedOffer.tsx`, `OfferCard.tsx`, `ProductCard.tsx`, `en.json`; Test `components/cart/AddToCartButton.test.tsx`.

**Interfaces:** `AddToCartButton({ slug, seller: string|null, mode, lang, labels, className, children })` — calls `addToCart` in a transition; on `"modal"` opens `AddedModal({ count, lang, labels, onClose })`: native `<dialog>` role dialog, title "Added to cart", "You have **N items** in your cart", Continue shopping (primary, closes), View cart (outline link `/{lang}/checkout`). Escape closes.

- [ ] Test (mock action → `{count:2}`): click → dialog with "You have 2 items"; View cart href `/en/checkout`; Continue closes. Buy mode passes `"buy"`.
- [ ] Run → FAIL. Implement; wire Buy (buy) and cart icon (modal) in FeaturedOffer, OfferCard button, ProductCard Add to cart (seller null). Run → PASS, existing product/landing tests green.
- [ ] Commit `feat(frontend/cart): add to cart modal and buy now`.

### Task 7: Header mini-cart

**Files:** Create `components/cart/MiniCart.tsx` (client); Modify `SiteHeader.tsx`, `[lang]/layout.tsx`, `en.json`; Tests `MiniCart.test.tsx`, `SiteHeader.test.tsx`.

**Interfaces:** layout computes `cart = await priceCart(await getCart(), viewerCountry())` and passes `cart: PricedCart` to `SiteHeader` → `MiniCart({ cart, lang, labels })`. Button `aria-expanded`, badge = `cart.count` when > 0; panel "My shopping cart", close ×, lines (image, name, seller, qty, `formatEur(lineCents)`), total, View cart → `/{lang}/checkout`. Empty: "Your shopping cart is empty" + "It seems you haven't chosen your products yet". Escape / outside click close (copy `AccountMenu` pattern).

- [ ] Tests: empty state copy, no badge; filled shows badge "3", line, total, View cart href; Escape closes; unavailable line shows "No longer available"; incompatible shows "Can't activate in your region".
- [ ] Run → FAIL. Implement. Run → PASS. Commit `feat(frontend/cart): add header mini-cart`.

### Task 8: Checkout shell and cart page

**Files:** Modify `proxy.ts` (+test: `/en/checkout` gets `x-pathname`), `[lang]/layout.tsx`; Create `components/checkout/CheckoutHeader.tsx`, `StepBar.tsx`, `components/cart/CartLineRow.tsx`, `Summary.tsx`, `app/[lang]/checkout/page.tsx`; Test `app/[lang]/checkout/checkout.test.tsx`.

**Interfaces:** `StepBar({ step: 1|2|3, labels })` (steps before current get a check, current `aria-current="step"`). `CartLineRow({ line, lang, labels, editable })` qty −/+ forms → `updateQty`, remove → `removeFromCart`, wishlist icon inert. `Summary({ cart, feeCents: number|null, cta, labels })` fee null → "--". Cart page: My cart lines, Summary with Proceed to checkout link `/{lang}/checkout/payment` (disabled when `hasUnavailable`), "Got discount code?" `<details>` input + disabled Apply (`TODO(checkout)`), "Inspired by your picks": `boughtTogether` over `allOrders()` topped up from `getLanding` row `recommended` minus cart slugs, max 3, `ProductCard`, hidden if empty. Empty cart: "Your cart is empty", subtitle, Back to Homepage `/{lang}`. Layout: checkout path → `CheckoutHeader` instead of `SiteHeader`/`CategoryNav`, no footer.

- [ ] Tests: empty cart renders empty state + homepage link; filled cart renders line "Sold by X", qty, total, Proceed href; unavailable line disables Proceed; picks section shows ≤3 cards excluding cart slugs; layout on `/en/checkout` has step bar and no footer.
- [ ] Run → FAIL. Implement; `bunx next typegen`. Run → PASS. Commit `feat(frontend/checkout): add checkout shell and cart page`.

### Task 9: Payment page, form and actions

**Files:** Create `components/checkout/PaymentForm.tsx` (client), `app/[lang]/checkout/payment/page.tsx`, `app/actions/pay.ts`; Tests `payment.test.tsx`, `app/actions/pay.test.ts`.

**Interfaces:** Page: empty or all-unavailable cart → `redirect(/{lang}/checkout)`; `?error=card` → dismissible "Invalid credit card data" box, `?error=declined` → "Payment was declined". `PaymentForm({ cart, methods: METHODS, lang, labels })` radio rows (wallet disabled, balance €0.00), card selection expands number / name / exp / CVC + "Your payment is secure"; fee and total update client-side from `feeCents`; "Payment collected on behalf of {seller}" or "multiple sellers"; Continue disabled until method chosen and (card) all 4 fields non-empty, or `hasUnavailable`. `payOrder(formData: FormData)` fields `lang`, `method`, `card` → re-price cart server-side; empty/unavailable → redirect cart, no order; create order (owner = session username or null), set `cv_last_order`; card: success → status fulfilled, `clearCart()`, redirect `/{lang}/checkout/complete/{id}`; decline → incomplete, redirect `?error=card`; provider → incomplete, redirect `/{lang}/checkout/provider?order={id}`. `resolveProvider(formData)` fields `lang`, `order`, `decision: "approve"|"decline"` → `canView` check; approve → fulfilled + `clearCart()` + complete redirect; decline → `/checkout/payment?error=declined`.

- [ ] Tests (page): methods listed, wallet disabled; Continue disabled → pick card → still disabled → fill 4 fields → enabled; pick PayPal → fee "€0.85" for €10 subtotal; error banner per query and dismissible.
- [ ] Tests (actions): 4242 → fulfilled order, cart cleared, redirect complete; 0002 → incomplete, redirect `?error=card`, cart kept; paypal → provider redirect; empty cart → redirect `/en/checkout`, `listOrders` unchanged; approve flips to fulfilled; decline redirects `?error=declined`; card number never appears in the order object (`JSON.stringify(order)` lacks `"4242"`).
- [ ] Run → FAIL. Implement; typegen. Run → PASS. Commit `feat(frontend/checkout): add payment page and mock payment`.

### Task 10: Provider page, complete page, account orders, status

**Files:** Create `app/[lang]/checkout/provider/page.tsx`, `app/[lang]/checkout/complete/[orderId]/page.tsx`, `components/checkout/CompleteFlow.tsx` (client); Modify `app/[lang]/account/orders/page.tsx`, `scripts/check-status.sh`, `en.json`; Tests `complete.test.tsx`, account orders test.

**Interfaces:** Provider page: order must exist, be incomplete and `canView`, else redirect cart; shows "Mock payment provider", amount, Approve / Decline forms → `resolveProvider`. Complete page: order exists, fulfilled, `canView(order, user, cookies cv_last_order)`, else redirect `/{lang}/checkout`; StepBar step 3; `CompleteFlow({ orderId, lang, labels })` phases `waiting` ("This may take a while…") → `arranging` ("Arranging the products…" / "We are carefully packing your products for the delivery.") → `verify` ("Get your product", "Safety first, are you a real human being?", mock Turnstile button "Verifying…" → check) → `ready` ("Your order is ready" + Keys library `/{lang}/account/keys`); timings ~1.5s each (my call); "Having issues? Create ticket" → `/{lang}/account/tickets`. `TODO(keys)`. Account Orders: `listOrders(username)` mapped to `MockOrder` rows above `mockOrders`.

- [ ] Tests: unknown id redirects; other user's order redirects; incomplete redirects; fake timers walk phases to "Your order is ready" with keys link; account orders shows a created order first.
- [ ] Status script: `/en/checkout` 200, `/en/checkout/payment` 307 → `/en/checkout`, `/en/checkout/complete/x` 307.
- [ ] Run → FAIL. Implement; typegen. Full gate: `bunx vitest run && bunx tsc --noEmit && bunx biome check . && PORT=3124 bun run test:status` → all PASS.
- [ ] Commit `feat(frontend/checkout): add provider and completion pages`.

### Final

- [ ] Tick issue #26 checklist; update `CONVERSATION.md`; one fresh reviewer over the branch; fix findings with tests.
