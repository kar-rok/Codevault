# Issue #41: phone layout, mock banner, checkout panels, hero, fast cart, stricter search

Branch `feat/ISSUE-41` (from `dev` after #38 shipped). One PR.

## Intent

The user tested prod on a phone (Samsung Internet, S25 FE) and got the desktop layout, an empty hero, and slow cart clicks. The batch also makes it obvious that the site is a mock and a school project, and tightens fuzzy search, where `areare` currently finds "Sea of Thieves" and "CleanSweep AntiVirus".

## Decisions (user, 2026-12-08)

- The phone layout must switch on for any phone ("detect when it's on a mobile phone"), with extra margin around the whole site in phone mode.
- A mock banner, with the internship homework note.
- The login page mentions `test@codevault` as a mock email, and that nothing is stored.
- Checkout gets a background behind the summary pane and the items.
- The hero shows product banners that link to products.
- Cart add, change and remove feel instant (a React hooks issue).
- Find everything else that re-renders more than it must, and use optimistic updates wherever possible ("page responsiveness takes 9 years").
- Keep Fuse, but score per word, more strictly. Weights: **name 0.8, platform 0.075, region 0.075, keywords 0.05**.

## Findings

- **Phone layout:** `HeaderModeProvider` / `SearchInline` choose desktop or phone mode only by measuring whether the search placeholder fits (`Search.tsx` ~line 317). With Samsung's smaller text or screen-zoom settings it fits, so the header goes desktop on a phone. The viewport meta is correct; emulation at default text size shows the phone layout.
- **Hero:** `HeroCarousel.tsx` is a placeholder made of empty boxes.
- **Cart:** the actions (`app/actions/cart.ts`) call `revalidatePath("/", "layout")` on every click, which re-renders the session, wallet, cart and the page's catalog. No UI is optimistic. `addToCart` loads the whole product page to find one offer.
- **Search:** `lib/search/search.ts` runs Fuse with `ignoreLocation` and threshold 0.4 over whole fields, so letters scattered across a title match.

- **Page speed** (measured 2026-12-08 on prod):
  - Time to first byte is 0.35 s (login) to 1.05 s (landing).
  - Vercel runs the functions in `iad1` (US East); the response header shows `arn1::iad1`. Every page makes several gRPC calls to the backend on Coolify.
  - There is no `loading.tsx` anywhere, so a client navigation shows nothing until the server finishes.
  - The root layout fetches the wallet balance only after its `Promise.all`, which is a waterfall.
  - Besides the cart:
    - `pay.ts` revalidates the whole layout;
    - `avatar.ts` revalidates the `[lang]` layout;
    - the account actions revalidate the account layout;
    - eight client components call `router.refresh()`.

## Approaches

- **Phone detection.**
  - **Chosen:** a server hint plus a browser check, which forces phone mode.
  - Rejected: CSS breakpoints only, because they fail with small text or screen zoom.
  - Rejected: user agent only, because it misses phones without the hint and cannot correct itself.
- **Search.**
  - **Chosen:** Fuse word mode (`useTokenSearch`, `tokenMatch: 'all'`), per the user.
  - Rejected: a custom word scorer, which the user turned down.
- **Cart.**
  - **Chosen:** `useOptimistic` plus a narrow refresh.
  - Rejected: keeping the full-layout revalidation and only adding spinners.

## Design

1. **Phone detection.**
   - **Server:** in the root layout, read `Sec-CH-UA-Mobile` (`?1` means phone). Fall back to the user agent containing `Mobi`, or `Android` without `Tablet`. Set `<html data-device="phone">`.
   - **Browser fallback (client):** `matchMedia("(hover: none) and (pointer: coarse)")` and `Math.min(screen.width, screen.height) < 768` set the same attribute on mount.
   - When the device is a phone, `HeaderModeProvider` is forced compact (its existing `compact` prop) and the fit measurement is skipped.
   - A new `phone` custom variant (`&:where([data-device="phone"] *)`) serves phone-only styles.
   - Tablets and desktops keep the current fit logic.
2. **Phone margins:** in phone mode, `--gutter` is `1rem` (today the header's compact mode uses 0.75rem and the body 0.5rem), with more vertical space between landing sections. There is no horizontal overflow at 320–430 px.
3. **Mock banner:** a thin strip above the header on every page, checkout included.
   - Copy (en.json, exact): "Mock site, for education purposes only. Built as homework for an internship: no real payments, keys or personal data."
   - It cannot be dismissed. It is announced as a `role="note"`.
4. **Login note:** under the email field on login and register: "Try test@codevault: a mock account, nothing is stored." `test@codevault` is shown in `<code>`.
5. **Checkout panels:** the items list and the summary sit on card panels (existing surface token, border, rounded corners, padding) on all three checkout steps. They reuse existing tokens; no new colours.
6. **Hero:**
   - A wide banner for the first "recommended" landing product that has a cover: the cover sharp on the right over a blurred copy as the background, then name, platform, price and a "View deal" link to the product page.
   - Three tall cover tiles for the next three products, each a link (accessible name = product name).
   - With fewer than one covered product, the hero is not rendered.
   - On phones: the banner, with the tiles as a horizontal scroll row underneath.
   - No auto-rotation.
7. **Fast cart:**
   - The header cart badge, mini-cart, cart rows and checkout rows use `useOptimistic`: the change shows on click, the action runs in a transition, and a failure rolls back and shows the existing error.
   - The actions stop calling `revalidatePath("/", "layout")`; they refresh only what shows the cart. The builder reads the Next 16 docs (`refresh`, `updateTag`/`revalidateTag`) and picks one.
   - `addToCart` resolves the offer without loading the full product page. The builder may reuse an existing lighter catalog call, but must not change the backend.
8. **Stricter search:**
   - Fuse `useTokenSearch: true`, `tokenMatch: 'all'`.
   - Weights: name 0.8, platform 0.075, region 0.075, keywords 0.05.
   - Remove `ignoreLocation`. Tune `threshold` (and `MAX_GAP`) against the table below.
   - The `searchProducts` signature is unchanged.

9. **Responsiveness pass.**
   - **Revalidation:** audit every `revalidatePath` / `router.refresh()` and narrow each to what changed.
   - **Optimistic updates** where the outcome is predictable:
     - revoking a session removes the row;
     - a ticket reply is appended;
     - unlinking a connected app removes it;
     - a 2FA toggle flips;
     - a profile name save shows the new name;
     - revealing or returning a key shows its pending state;
     - pressing pay shows its pending state.
     
     Everything else shows `useTransition` pending feedback on the control that was pressed.
   - **`loading.tsx` skeletons** (existing tokens, no spinners in the layout) for landing, category, product, search, account sections, checkout steps and order details. Client navigations then show feedback immediately, and Next can prefetch up to the loading boundary.
   - **Waterfalls:** remove server waterfalls (the layout's wallet balance moves into the `Promise.all`; the builder checks every page for sequential awaits that could run in parallel).
   - **Vercel region:** `fra1` (the backend host is in Germany), in a committed `vercel.json`.
   - **Measurement:** before and after, record client navigation (click to the first skeleton and to content) and each optimistic action on the audit stack, and prod time to first byte after deploy.

## Search test table (must pass)

| Query | Expect |
|---|---|
| `areare` | nothing |
| `eldn ring` | Elden Ring first |
| `cyberpnk` | Cyberpunk 2077 first |
| `sea of` | Sea of Thieves first |
| `steam` | Steam products |
| `gta` | GTA products |
| `antivirus` | CleanSweep AntiVirus |
| `xbox gift` | Xbox gift cards, none of the other brands |
| `%`, `(.*`, `<script>` | no throw, nothing or plain-text matches |

## Constraints

- Same hard rules as #38 (ports, commits, no secrets, Next 16 docs first, no schema change, no backend change, no new dependencies).
- **Tests:**
  - Phone detection: hint `?1` → phone; the Samsung S25 FE user agent → phone; an iPad user agent → not a phone; a desktop user agent → not a phone. The browser fallback sets the attribute. The header stays compact in phone mode even when the search placeholder would fit.
  - The banner and login note render.
  - The hero links go to product pages; the hero is not rendered with no covers.
  - Optimistic quantity appears before the action resolves; a failed action rolls back; five fast + clicks end at the right quantity.
  - The search table above.
- **Audit:** an extra phone run with the Samsung user agent at 412 px and small text (e.g. root font-size 87.5%). It asserts phone mode, no overflow and no Lighthouse misses.
- **Responsiveness tests:** each optimistic action shows its result before the action resolves and rolls back on failure; each route group has a `loading.tsx`.
- **Timing:** record the add-to-cart click → badge update time on the audit stack before and after, in the Results.

## Left to the builder

Exact spacing values beyond the gutter, the hero's visual details, the refresh API choice, and the Fuse threshold value.

## Results (2026-12-08)

### Timings

Audit stack, desktop Chrome at 1280 px, guest, median of 5 runs (`scripts/audit/timings.ts`). "Latency" is round-trip latency added to every browser request through Chrome network emulation, standing in for a phone far from the server.

| Interaction | Before, 0 ms | After, 0 ms | Before, 300 ms | After, 300 ms |
|---|---|---|---|---|
| Add to cart → header badge | 56 ms | 17 ms | 327 ms | 10 ms |
| Quantity + → new quantity | 60 ms | 10 ms | 337 ms | 5 ms |
| Landing → product: first feedback (skeleton) | none | 11 ms | none | 12 ms |
| Landing → product: content | 54 ms | 49 ms | 647 ms | 657 ms |

The cart no longer waits for the server. Navigation content still takes one round trip; the skeleton now shows at once instead of nothing.

### Refresh and revalidate changes

| Where | Before | After |
|---|---|---|
| `addToCart` | `revalidatePath("/", "layout")` | nothing (optimistic badge and the returned cart); `refresh()` only when adding from a checkout page |
| `updateQty`, `removeFromCart` | `revalidatePath("/", "layout")` | `refresh()` (current route only) |
| `updateNameAction`, `redeemAction` | `revalidatePath("/[lang]/account", "layout")` | `refresh()` |
| `createTicketAction` | `revalidatePath("/[lang]/account/tickets", "page")` + redirect | unchanged |
| `replyTicketAction`, `closeTicketAction` | `revalidatePath("/[lang]/account/tickets", "layout")` | `refresh()` |
| `revokeDeviceAction` | `revalidatePath(".../login-history", "page")` | `refresh()`; returns `{ ok }` for the optimistic list |
| `unlinkProviderAction` | `revalidatePath(".../connected-apps", "page")` | `refresh()`; returns `{ ok }` for the optimistic row |
| `uploadAvatar` | `revalidatePath("/[lang]", "layout")` + `router.refresh()` in `AvatarForm` | `refresh()` only |
| `finishCheckout` (pay) | `revalidatePath("/", "layout")` | `refresh()` |
| `verifyHuman` | none + `router.refresh()` in `CompleteFlow` | `refresh()` in the action; the client refresh is gone (one round trip fewer) |
| `TwoFactorSettings` | `router.refresh()` | kept (session flag), with an optimistic switch for turning 2FA off |

Kept on purpose: `router.refresh()` in `AccountMenu` (sign-out), `LoginForm`, `TwoFactorForm` (session changes) and `PaymentPending` (polling).

### Search

Fuse with `useTokenSearch: true`, `tokenMatch: "all"`, no `ignoreLocation`, weights name 0.8, platform 0.075, region 0.075, keywords 0.05. Final **threshold 0.3**, `MAX_GAP` 0.6. A query with no word of 3+ letters returns nothing. The spec's table passes on a fixture of the seeded catalog (`frontend/test/search-catalog.ts`). At 0.34 and above, `areare` finds Sea of Thieves again.

### Deviations

- **`loading.tsx` only under `account` and `checkout/(cart)`.** A route `loading.tsx` streams the response with a 200 before the page runs, so redirects, 404s and 500s all came back as 200, which broke `test:status`. Other routes get a client navigation skeleton (`RouteSkeleton` in `SiteShell`) that keeps the status codes. The checkout cart page moved into a `(cart)` route group for this.
- **Phone user agent rule:** `/Mobi/`, and not iPad or Tablet. The spec's "Android and not Tablet" would call an Android tablet without `Mobile` a phone; the plan's test says it is not.
- **New copy:** `cart.error` ("Your cart could not be updated. Try again.") and the pending labels (Saving…, Sending…, Processing…, Revealing…, Returning…); none existed.
- **`addToCart` still loads the product page** to find the offer (no lighter RPC without a backend change), now once per action.
- **Search typos:** one missing letter in a 3-letter word no longer matches (`rng` → ring is 1/3 wrong, above 0.3). The old `eldn rng` test now uses the spec's `eldn ring`. `<script>` finds the three products with the keyword "subscription" (plain-text word `script`).
- **`vercel.json`** sits in `frontend/`, assuming that is the Vercel project root.
- **Phone audit:** asserts phone mode, a compact header, the banner, and no overflow at 412 px with 87.5 % root text. Lighthouse runs at its own mobile settings, not with the Samsung user agent. The phone run skips the payment page with a cart. Each visit there holds the cart's keys, and the seed has five per offer, so one more hold sold out the audited product before Lighthouse ran. The 360/390/768 runs still cover that page.
- **Offer cards wrap:** with the phone gutter (1rem), the product page's offer row was 6 px too wide at 360 px. The price and button now wrap under the vendor when the row does not fit.

### Open risks

- The hero is empty on the audit stack (seeded products have no covers), so the audit does not see it.
- `useOptimistic` keeps optimistic state until every pending action settles. Under a burst of clicks, a failure shows only after the last one finishes.
- A sold-out featured offer shows `text-danger` on the purple panel at 3.72:1 contrast (Lighthouse flags it). This predates the issue; it showed up only when the audit sold the product out.
- The `fra1` region applies only if the Vercel root directory is `frontend/`.

### Verification

- Vitest: 847 passed, 13 skipped.
- `tsc --noEmit`: clean.
- Biome: clean.
- `bun run build`: OK.
- `bun run test:status`: all OK.
- `bun run audit`: exit 0 (links: 182 checked, 0 failed; mobile: 0 failures, phone run included; Lighthouse: 0 misses).
