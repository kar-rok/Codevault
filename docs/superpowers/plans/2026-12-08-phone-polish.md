# Issue #41: Phone Layout, Banners, Fast Cart, Stricter Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Phones always get the phone layout (with wider margins), the site says it's a mock, checkout gets panels, the hero shows real products, every interaction feels instant, and fuzzy search stops matching scattered letters.

**Architecture:** Frontend only. Phone detection writes `data-device="phone"` on `<html>` (server hint + client fallback) and forces the header compact. Cart and account actions become optimistic, with narrow refreshes. Routes gain `loading.tsx`. Vercel functions are pinned to `fra1` (backend is in Germany). Search keeps Fuse in token mode.

**Tech Stack:** Next.js 16, React 19 (`useOptimistic`, `useTransition`), Tailwind 4 custom variants, Fuse.js 7.5, vitest, Playwright audit.

**Spec:** `docs/superpowers/specs/2026-12-08-phone-polish-design.md` (read it first; its Findings name the files).

## Global Constraints

- Branch `feat/ISSUE-41` only. Commits `<type>(<project>/<area>): <summary>`; the message ends with these two lines:
  - `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
  - `Claude-Session: https://claude.ai/code/session_01KRmQBBiWAcZUAy1qjn6W9B`
  
  Never push, amend or rebase.
- Never touch ports 3000, 5432, 6379, 50051; never `pkill -f`. Audit stack `cv-audit` only.
- No backend, proto or schema changes. No new dependencies.
- Read `frontend/node_modules/next/dist/docs/` before Next changes (loading.js, `refresh`/`updateTag`/`revalidateTag`, `headers`, prefetching).
- Delete `frontend/.vitest/` before lint/tests; biome and tsc clean; follow the `code-conventions` skill. Copy lives in `en.json` (and other locale files kept in sync).
- Exact copy:
  - **Banner:** "Mock site, for education purposes only. Built as homework for an internship: no real payments, keys or personal data."
  - **Login note:** "Try test@codevault: a mock account, nothing is stored."
- Search weights (exact): name 0.8, platform 0.075, region 0.075, keywords 0.05. Use `useTokenSearch: true` and `tokenMatch: 'all'`, and drop `ignoreLocation`.
- Phone `--gutter`: `1rem`.

## Review Focus

1. **Phone in landscape (width ≥ 768 but a phone)** → still phone mode: the server hint applies regardless of width, and the client check uses `Math.min(screen.width, screen.height)`. → Task 1 test `landscape phone stays phone`.
2. **Optimistic add while the server rejects** (out of stock, unknown vendor) → the badge rolls back and the error shows; no phantom count. → Task 4 test `rolls back a rejected add`.
3. **Rapid + clicks on the same line** → the final quantity equals the clicks, capped at `MAX_QTY`, with no lost or double updates. → Task 4 test `five fast increments land on qty+5 capped`.
4. **iPad / Android tablet user agent** → not phone mode, so the fit logic still decides. → Task 1 test `tablet is not a phone`.
5. **Search query of only stop-ish short tokens** (`of`, `a`) or below `MIN_QUERY` → no crash and no "everything" result list. → Task 6 test `short tokens alone return nothing broad`.

---

### Task 1: Phone detection, margins, banner, login note

**Files:** Create `frontend/src/lib/device.ts` (+ test) and `frontend/src/components/layout/PhoneDetect.tsx` (client), `frontend/src/components/layout/MockBanner.tsx`. Modify `src/app/[lang]/layout.tsx`, `src/app/globals.css` (variant `phone`, gutter), `src/components/layout/HeaderMode.tsx` / `SiteHeader.tsx` (force compact on phones), login/register form, `en.json`.

**Interfaces:**
- `isPhoneRequest(h: { get(name: string): string | null }): boolean`: `sec-ch-ua-mobile === "?1"`, or the user agent matches `/Mobi/` or (`/Android/` and not `/Tablet/`); iPad → false.
- `PhoneDetect`: on mount, sets `document.documentElement.dataset.device = "phone"` when `matchMedia("(hover: none) and (pointer: coarse)").matches && Math.min(screen.width, screen.height) < 768`.
- `@custom-variant phone (&:where([data-device="phone"] *))`.

- [ ] **Step 1: Failing tests:**
  - `device.test.ts`:
    - hint `?1` → true;
    - the S25 FE Samsung user agent `Mozilla/5.0 (Linux; Android 15; SM-S731B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36` → true;
    - an iPhone user agent → true;
    - an iPad user agent → false (`tablet is not a phone`);
    - an Android tablet user agent without `Mobile` → false;
    - a desktop Chrome user agent → false.
  - `PhoneDetect` test:
    - with coarse pointer and screen 412×915 → attribute set;
    - `landscape phone stays phone` with 915×412 → set;
    - 1024×1366 → not set.
  - Header test: in phone mode the header renders compact even when the probe would fit.
  - Banner on every page, including checkout, with `role="note"`; login and register show the note with `<code>test@codevault</code>`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(frontend/layout): phone detection, mock banner and login note`.

### Task 2: Checkout panels and hero

**Files:** Modify the checkout step pages and components (`components/checkout/*`, `components/cart/Summary.tsx`, `src/app/[lang]/checkout/**`) and `components/landing/HeroCarousel.tsx` (rename to `Hero.tsx` if it no longer carousels). Update `src/app/[lang]/page.tsx` to pass products.

**Interfaces:** `Hero({ products, lang, dict }: { products: ProductView[]; lang: string; dict: Dictionary })`: the first product with `imageKey` is the banner and the next three with covers are tiles; renders `null` when none has a cover.

- [ ] **Step 1: Failing tests:**
  - the hero banner link goes to `productHref` of the first covered product, with name, platform, price and a "View deal" label;
  - three tile links have accessible names equal to the product names;
  - no covered products → nothing rendered;
  - checkout items and summary sit inside panel containers on all three steps (assert a shared `Panel` component or class).
- [ ] **Step 2:** FAIL → **Step 3:** Implement (`CoverImage`, existing tokens; phone: tiles in a horizontal scroll row). **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(frontend/landing): real product hero and checkout panels`.

### Task 3: Loading skeletons, waterfalls, region

**Files:** Create `loading.tsx` for `[lang]` (landing), `[lang]/[product]`, `[lang]/all` and category routes, `[lang]/store`/search, `[lang]/account` (and `orders/[orderId]`), `[lang]/checkout/*`. Create a shared `components/ui/Skeleton.tsx`. Modify `src/app/[lang]/layout.tsx` (wallet balance into the `Promise.all`). Create `frontend/vercel.json` with `{ "regions": ["fra1"] }` (merge if the file exists).

- [ ] **Step 1: Failing test** `routes have loading boundaries`: a vitest test globbing `src/app/[lang]/**/page.tsx` asserts that each of the listed route groups has a `loading.tsx` at or above it.
- [ ] **Step 2:** Implement the skeletons (layout-shaped blocks, `animate-pulse` respecting `motion-reduce`). Fix the layout waterfall, and grep pages for sequential independent `await`s and parallelise them. List each one changed in the Results.
- [ ] **Step 3:** PASS; `bun run build` ok.
- [ ] **Step 4:** Commit `perf(frontend/app): loading skeletons, no waterfalls, functions in fra1`.

### Task 4: Fast cart

**Files:** Modify `src/app/actions/cart.ts`, `components/cart/{AddToCartButton,CartLineRow,MiniCart,Summary}.tsx`, the header cart badge, and the cart/checkout pages that list lines. Create `components/cart/CartState.tsx` (client provider holding the optimistic lines and count).

**Interfaces:**
- `CartStateProvider({ initial: PricedLine[] | CartCount, children })`.
- `useCartState(): { lines, count, add(slug, vendor), setQty(slug, vendor, qty), remove(slug, vendor) }`. Each call applies `useOptimistic` and calls the server action inside `startTransition`.
- The actions return `{ ok: boolean; error?: string; count: number }` instead of revalidating the layout. They refresh only via the Next 16 API chosen from the docs (`refresh()` or a `cart` tag).
- `addToCart` resolves the offer without `getProduct`: reuse an existing lighter catalog call. If none exists without a backend change, keep `getProduct` and note it in the Results.

- [ ] **Step 1: Failing tests:**
  - the badge shows +1 before the action promise resolves;
  - `rolls back a rejected add` (the action returns `ok:false` → the count returns to its old value and the error shows);
  - `five fast increments land on qty+5 capped` (with `MAX_QTY`);
  - remove hides the row immediately;
  - `cart.ts` no longer calls `revalidatePath("/", "layout")` (unit test on the module with mocked `next/cache`).
- [ ] **Step 2:** FAIL → **Step 3:** Implement → **Step 4:** PASS.
- [ ] **Step 5:** Commit `perf(frontend/cart): optimistic cart with narrow refresh`.

### Task 5: Responsiveness pass on the other actions

**Files:**
- `src/app/actions/{pay,account,sessions,connected-apps}.ts`, `src/lib/assets/avatar.ts`;
- the 8 `router.refresh()` callers:
  - `AccountMenu`
  - `PaymentPending`
  - `CompleteFlow`
  - `TwoFactorForm`
  - `LoginForm`
  - `TwoFactorSettings` (×2)
  - `ProfileForms`
- the related account components.

- [ ] **Step 1: Failing tests (one per optimistic action):**
  - revoking a session removes the row before the action resolves;
  - a ticket reply is appended immediately;
  - unlinking a connected app removes it;
  - the 2FA toggle flips;
  - a profile name save shows the new name;
  - key reveal and return show a pending state;
  - pay shows its pending state.
  
  Each rolls back on `ok:false`.
- [ ] **Step 2:** Implement.
  - Narrow every `revalidatePath` to the smallest path or tag that changed.
  - Keep `router.refresh()` only where the session or auth state really changed (login, 2FA, sign-out).
  - Everything else uses `useTransition` pending on the pressed control.
  - List each change and its reason in the Results.
- [ ] **Step 3:** PASS. **Step 4:** Commit `perf(frontend/account): optimistic account actions and narrow refreshes`.

### Task 6: Stricter search

**Files:** `frontend/src/lib/search/search.ts`, `search.test.ts`.

- [ ] **Step 1: Failing test table** (from the spec):

  | Query | Expected |
  |---|---|
  | `areare` | `[]` |
  | `eldn ring` | Elden Ring first |
  | `cyberpnk` | Cyberpunk 2077 first |
  | `sea of` | Sea of Thieves first |
  | `steam` | only Steam products |
  | `gta` | GTA products |
  | `antivirus` | CleanSweep AntiVirus |
  | `xbox gift` | only Xbox gift cards |
  | `%`, `(.*`, `<script>` | no throw |
  | `short tokens alone return nothing broad` (`of`, `a b`) | not the whole catalog |

  Use the seed catalog fixture the existing test uses; extend the fixture with any of these products it lacks.
- [ ] **Step 2:** FAIL → **Step 3:** Set the options (weights exact; tune `threshold` and `MAX_GAP`) → **Step 4:** PASS. Record the final threshold in the Results.
- [ ] **Step 5:** Commit `fix(frontend/search): score fuzzy search per word`.

### Task 7: Audit, timings, results

- [ ] **Step 1:** Add a phone run to `scripts/audit/mobile.ts`:
  - the Samsung user agent at 412×915, `isMobile`, `hasTouch`;
  - root `font-size: 87.5%` injected (Samsung small text).
  
  It asserts `data-device="phone"`, a compact header and no horizontal overflow on the audited pages.
- [ ] **Step 2:** Timings on the audit stack, before (`git stash`-free: measure on `dev` first via a temporary worktree, or record before starting Task 4) and after:
  - add-to-cart click → badge update;
  - quantity +;
  - landing → product client navigation (click → skeleton, click → content).
- [ ] **Step 3:** Full verification:
  - vitest
  - tsc
  - biome
  - `bun run build`
  - `test:status`
  - `bun run audit` exit 0
  - Go untouched, so no Go run is needed unless something there changed

  Then tear down and confirm ports 3130/50151/55432/56379 are free.
- [ ] **Step 4:** Append Results to the spec (timings, changes list, deviations, risks). Commit `docs(repo/frontend): record issue 41 results`.
