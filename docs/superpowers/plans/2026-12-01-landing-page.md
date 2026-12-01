# Landing Page (Codevault-style) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the placeholder-content Codevault-style landing page at `/en`, with every other route showing a styled 404.

**Architecture:** App Router under `src/app/[lang]/`, where the only locale is `en`, a `server-only` dictionary module, and `src/proxy.ts` redirecting `/` to `/en`. Sections are Server Components fed by a static mock module. Carousels use CSS scroll-snap tracks, with one client `CarouselControls`. `MobileMenu` is the only other client component.

**Tech Stack:** Next.js 16.4, React 19.3, Tailwind v4 tokens, `lucide-react`, Metropolis via `next/font/local`, Vitest + Testing Library, Biome, Bun.

**Spec:** `docs/superpowers/specs/2026-12-01-landing-page-design.md`

## Global Constraints
- All copy comes from `src/i18n/dictionaries/en.json`. No user-facing strings are hard-coded in components; `aria-label`s count as copy too.
- Colours only through tokens in `src/theme/tokens.css`. Use the spec's token table verbatim and dark-only, with no `prefers-color-scheme`.
- Server Components by default. `"use client"` is allowed only in `CarouselControls.tsx` and `MobileMenu.tsx`.
- Skeleton/placeholder blocks get `aria-hidden="true"`.
- No runtime requests to codevault.com. Do not commit the real Codevault logo.
- No horizontal page overflow at ≥320px.
- Breakpoints: desktop ≥1200 (`xl`-like, custom `--breakpoint-desk: 75rem`), tablet 768–1199 (`md`), mobile <768.
- Commits use `<type>(frontend/<area>): <summary>`, on branch `feat/ISSUE-<id>` from `dev`.
- Every task ends green on `bun run lint && bun run test`.

## Review Focus
1. **Proxy loops or catching assets.** `/en`, `/_next/*`, `/favicon.ico` and `/fonts/*` must not redirect, and `/foo` → `/en/foo`. Test this in Task 2.
2. **Deep unknown paths.** `/en/a/b/c` must reach the 404, not a Next error, and `/de` → 404. Test this in Task 2 (catch-all calls `notFound`).
3. **Carousel at track edges or with no overflow.** When all items fit, both arrows are hidden, and they update on resize/scroll. Test this in Task 4.
4. **Touch devices.** Card actions stay visible with no hover slide, and arrows are hidden under `(hover:none)`. Pin with class assertions in Task 5; the rest is manual checklist.
5. **Narrow widths (320px).** The header doesn't overflow and the search sits on its own row. Manual checklist; Task 6 asserts the drawer toggles and Escape closes it.

---

### Task 1: Tokens, fonts, Button variants, remove random-number UI

**Files:**
- Modify: `frontend/src/theme/tokens.css`, `frontend/src/components/ui/Button.tsx`, `frontend/src/components/ui/Button.test.tsx`, `frontend/package.json` (add `lucide-react`)
- Create: `frontend/src/app/fonts/Metropolis-{Regular,SemiBold,ExtraBold}.woff2`, `frontend/src/app/fonts/OFL.txt`, `frontend/src/theme/fonts.ts`
- Delete: `src/components/RandomNumberButton*`, `src/app/actions/random-number*`, `src/app/page.tsx`, `src/app/layout.tsx` (replaced in Task 2)

**Interfaces — Produces:**
- `ButtonProps = ComponentProps<"button"> & { variant?: "primary" | "outline"; size?: "sm" | "md" }`
- `buttonClasses(variant, size): string`, exported so `<Link>`s can look like buttons.
- Tailwind colours: `bg-1 bg-2 surface surface-2 card footer primary success danger muted muted-2 pay-bar`, plus `--color-primary-foreground: #1f0a4d` and `--color-foreground: #fff`.
- `metropolis` (next/font/local, variable `--font-metropolis`), which maps to `--font-sans`. `--font-mono` is Metropolis Monospace if it's found, otherwise Metropolis with `.tabular-nums`. Record the outcome as a ledger ruling.

- [ ] **Step 1: Update Button tests.** Replace the secondary test with `it("applies outline variant")`, which expects classes `border` and `border-white`. Keep the primary test, which expects `bg-primary`. Add `it("buttonClasses matches Button")`, which expects `buttonClasses("outline","md")` to contain `border-white`.
- [ ] **Step 2:** `bun run test src/components/ui` → Expected: FAIL (outline unknown).
- [ ] **Step 3:** Implement the variants: `primary` is `bg-primary text-primary-foreground font-bold`, and `outline` is `border border-white text-foreground bg-transparent`. Rewrite tokens.css with the spec table. `bun add lucide-react`. Download the Metropolis OFL woff2 files (from the chrismsimpson/Metropolis GitHub release; convert from otf with `woff2_compress` if that's all you get). Delete the random-number files.
- [ ] **Step 4:** `bun run lint && bun run test` → Expected: PASS. The grpc client test is still green.
- [ ] **Step 5:** Commit `feat(frontend/theme): add codevault tokens, metropolis font and button variants`.

### Task 2: i18n routing, proxy, 404

**Files:**
- Create:
  - `src/i18n/dictionaries.ts`, `src/i18n/dictionaries/en.json`, `src/i18n/dictionaries.test.ts`
  - `src/proxy.ts`, `src/proxy.test.ts`
  - `src/app/[lang]/layout.tsx`, `src/app/[lang]/page.tsx` (temporary stub that renders the `home.recommended` title), `src/app/[lang]/not-found.tsx`, `src/app/[lang]/[...rest]/page.tsx`, `src/app/[lang]/rest.test.tsx`
  - `src/app/not-found.tsx` (global fallback; plain, no layout)

**Interfaces — Produces:**
- `locales = ["en"] as const`, `type Locale = (typeof locales)[number]`, `hasLocale(s: string): s is Locale`, `getDictionary(l: Locale): Promise<Dictionary>`, `type Dictionary = typeof en`.
- `proxy(req: NextRequest): NextResponse | undefined`, and `config.matcher = ["/((?!_next|api|.*\\..*).*)"]`.
- Dictionary keys used later: `header.*` (search, locale, login, register, wishlist, cart, menu, close), `nav[]` `{label, slug}`, `categories[]` `{label, slug}`, `home.{recommended,topGames,eGift,giftCards,upcoming,genres,showAll,loadMore,shopNow}`, `card.{addToCart,viewOffers,cashback,compatible,incompatible}`, `carousel.{prev,next}`, `genres[]` `{label, slug, count}`, `footer.{columns[{title,links[{label,slug}]}],deals,emailPlaceholder,subscribe,copyright}`, `notFound.{title,body,cta}`.

- [ ] **Step 1: Write tests.**
  - `hasLocale("en")` returns true; `hasLocale("de")` returns false.
  - `(await getDictionary("en")).home.topGames === "Top games"`.
  - Proxy: `/` → 307 to `/en`; `/foo` → `/en/foo`; `/en` and `/en/x` → no redirect (`undefined` or `NextResponse.next`); matcher regex excludes `/_next/static/a.js` and `/favicon.ico`.
  - `rest.test.tsx`: calling the catch-all page throws `NEXT_NOT_FOUND` (mock `next/navigation` `notFound` to throw).
- [ ] **Step 2:** `bun run test` → Expected: FAIL (modules missing).
- [ ] **Step 3:** Implement following `node_modules/next/dist/docs/01-app/02-guides/internationalization.md`. Layout: `generateStaticParams → [{lang:"en"}]`, `dynamicParams = false`, `notFound()` if `!hasLocale`, `<html lang={lang} className={metropolis.variable}>` with body `bg-bg-1 text-foreground`. Catch-all `[...rest]/page.tsx` just calls `notFound()`. `not-found.tsx` shows the dictionary's 404 copy (title "We're pretty sure something went horribly wrong") with a "Continue browsing" `<Link href="/en">` styled via `buttonClasses("primary")`. Header and footer get added to the layout in Task 7.
- [ ] **Step 4:** `bun run lint && bun run test && bun run build` → Expected: PASS; the build lists `/en` as static.
- [ ] **Step 5:** Commit `feat(frontend/i18n): add en locale routing, proxy and 404`.

### Task 3: Mock data + SectionBand + ProductCard + PlatformStrip + BrandTile

**Files:**
- Create:
  - `src/lib/mock/landing.ts`
  - `src/components/landing/SectionBand.tsx`
  - `src/components/landing/ProductCard.tsx`, `ProductCard.test.tsx`
  - `src/components/landing/PlatformStrip.tsx`
  - `src/components/landing/BrandTile.tsx`

**Interfaces — Produces:**
- `type Platform = "steam" | "psn" | "xbox" | "nintendo" | "steamGift"`
- `type MockProduct = { id: string; platform: Platform; compatible: boolean; discount: number }`
- `mockProducts(count: number, seed: number): MockProduct[]`, where every third item (`i % 3 === 2`) is incompatible.
- `SectionBand({ tone: 1 | 2, title?: string, children })` renders `<section>` with `bg-bg-1`/`bg-bg-2` and the inner container `mx-auto max-w-[1200px] px-4 md:px-8`. The title is an `<h2 className="font-extrabold">`.
- `ProductCard({ product, labels: Dictionary["card"], platformLabel: string })`
- `PlatformStrip({ platform, label })`
- `BrandTile()`

- [ ] **Step 1: Write ProductCard tests.**
  - A compatible product renders the `compatible` label with class `text-success`.
  - An incompatible product renders `incompatible` with `text-danger`.
  - Cashback text is present with `text-success`.
  - `-NN%` is rendered.
  - "Add to cart" and "View offers" buttons exist.
  - Skeleton bars have `aria-hidden`.
  - `mockProducts(6,0).filter(p=>!p.compatible).length === 2`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement per spec §Product card.
  - Price "€00.00" in `font-mono tabular-nums text-2xl font-bold`; the price text is mock, not copy.
  - Platform tints go in tokens.css as `--tint-steam`, etc.
  - Hover slide: the card is `group overflow-hidden`. The info panel is `relative transition-transform group-hover:-translate-y-[var(--actions-h)]`, and the actions block has `-mb-[var(--actions-h)]`. Wrap the hover rules in `@media (hover:hover)` through a Tailwind `@custom-variant hover-pointer (@media (hover:hover){&:hover})` (put it in globals.css). Under `(hover:none)` the actions are static and visible.
- [ ] **Step 4:** `bun run lint && bun run test` → PASS.
- [ ] **Step 5:** Commit `feat(frontend/landing): add product card, platform strip and brand tile`.

### Task 4: Carousel + CarouselControls

**Files:**
- Create: `src/components/carousel/Carousel.tsx`, `CarouselControls.tsx`, `CarouselControls.test.tsx`

**Interfaces — Produces:**
- `Carousel({ children, itemClassName, variant: "row" | "strip", labels: Dictionary["carousel"] })` is a server component. It renders a wrapper (`group/row relative`) containing a `<ul>` track (`flex overflow-x-auto snap-x snap-mandatory scrollbar-none`, each child in an `<li className="snap-start shrink-0 {itemClassName}">`) and `<CarouselControls variant labels />`.
- `CarouselControls` (client) finds the track via a ref on the sibling (`wrapperRef.current.querySelector("ul")`).
  - Prev/next call `track.scrollBy({ left: ±track.clientWidth, behavior: "smooth" })`.
  - State `atStart` / `atEnd` is computed from `scrollLeft`, `clientWidth` and `scrollWidth` (1px tolerance). It updates on `scroll` and through a `ResizeObserver`.
  - An arrow is `hidden` when at its end.
  - `row` variant: 40%-white square, black `ChevronLeft`/`ChevronRight`, shown with `opacity-0 group-hover/row:opacity-100` and `hidden` under `(hover:none)` and <768.
  - `strip` variant: circular outline arrows, always visible on pointer devices.

- [ ] **Step 1: Write tests.** In jsdom, stub `scrollWidth`, `clientWidth` and `scrollLeft` via `Object.defineProperty`, and stub `scrollBy` with `vi.fn`.
  - Initially at start → prev absent, next present.
  - Click next → `scrollBy` called with `{left: clientWidth, behavior:"smooth"}`.
  - Set `scrollLeft` to the end and fire `scroll` → next absent.
  - `scrollWidth === clientWidth` → both absent.
  - Buttons have `aria-label`s from the labels.
  - `ResizeObserver` is stubbed globally in `vitest.setup.ts` if missing.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** lint + test → PASS.
- [ ] **Step 5:** Commit `feat(frontend/carousel): add scroll-snap carousel with arrow controls`.

### Task 5: Page sections

**Files:**
- Create in `src/components/landing/`:
  - `HeroCarousel.tsx`
  - `CategoryStrip.tsx`
  - `ProductRow.tsx`
  - `GenreGrid.tsx`
  - `PaymentBar.tsx`
- Replace: `src/app/[lang]/page.tsx`
- Test: `src/app/[lang]/page.test.tsx`

**Interfaces:**
- Consumes `Carousel`, `ProductCard`, `BrandTile`, `SectionBand`, `mockProducts`, `getDictionary` and `buttonClasses`.
- `ProductRow({ title, showAllHref, showAllLabel, tone, kind: "product" | "brand", products, dict })`

Per-section requirements:
- **ProductRow item widths:** `basis-[45%] md:basis-1/4 desk:basis-1/5`, for 2.2 / 4 / 5 per view.
- **Show all:** `<Link>` to `/en/<slug>` styled with `buttonClasses("outline")`, centered below the row.
- **CategoryStrip:** item basis `basis-1/3 md:basis-1/5 desk:basis-1/7`, Lucide icon box + label, each a `<Link href=/en/<slug>>`.
- **GenreGrid:** `grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 desk:grid-cols-6`, with count, round icon and bold name per tile, plus a `Load more` button (`type="button"`, inert).
- **Hero:** placeholder banner, `Shop now` primary button, and inert dots (`aria-hidden`).
- **PaymentBar:** `bg-pay-bar`, a row of `aria-hidden` boxes that wraps.

Band order and tones: Hero(1), Strip(2), Recommended(1), Top games(2), eGift brand(1), Gift cards(2), Upcoming(1), Genres(2).

- [ ] **Step 1: Write the page test.** Render `await Page({ params: Promise.resolve({ lang: "en" }) })`.
  - Each of these is an `h2`: "Recommended for you", "Top games", "Best selling eGift Cards", "Best selling gift cards", "Upcoming games", "Categories".
  - 5 "Show all" links, each with `href` starting `/en/`.
  - The eGift row contains no card text: no "Add to cart" inside that section.
  - Calling with `lang: "de"` throws not-found.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement the sections.
- [ ] **Step 4:** lint + test → PASS.
- [ ] **Step 5:** Commit `feat(frontend/landing): add hero, category strip, product rows and genre grid`.

### Task 6: Header, MobileMenu, CategoryNav, Footer, Logo

**Files:**
- Create:
  - `src/components/layout/SiteHeader.tsx`
  - `MobileMenu.tsx`, `MobileMenu.test.tsx`
  - `CategoryNav.tsx`
  - `SiteFooter.tsx`
  - `Logo.tsx` (inline SVG geometric mark + "codevault" text in Metropolis 800, `aria-label` from the dictionary `header.home`)
- Modify: `src/app/[lang]/layout.tsx` (wrap children with header and footer), `not-found.tsx` (nothing to add, since the layout supplies the chrome)

**Interfaces:**
- `MobileMenu({ labels: Dictionary["header"], nav: Dictionary["nav"] })` (client): a `Menu` button with `aria-expanded`. It opens a `<dialog>`-like drawer (`role="dialog" aria-modal`) holding the nav links plus Log in and Register. A `X` button and Escape close it.

Header layout:
- **Desktop (≥768):** one row with logo, search (`<input type="search">` with a placeholder from the dictionary, no handler), locale text, Heart and ShoppingCart icon links (`aria-label`), Log in (outline link), Register (primary link). Height ~72px, background `bg-surface`. `CategoryNav` sits below it (`overflow-x-auto` on tablet).
- **Mobile (<768):** row 1 holds logo, cart, `MobileMenu`. Row 2 is a full-width search. CategoryNav is hidden.

Footer: `bg-footer`, with the columns grid `grid-cols-2 md:grid-cols-5`. Subscribe is a `<form>` with an email input and a Subscribe button of `type="button"`. Nothing submits, so the page doesn't reload and the footer stays a Server Component; this matches the spec's "does nothing on submit".

- [ ] **Step 1: Write MobileMenu tests.**
  - Closed by default, so the drawer isn't in the document.
  - Clicking menu → dialog visible, links rendered, `aria-expanded="true"`.
  - Escape closes it.
  - The close button closes it.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement and wire into the layout.
- [ ] **Step 4:** `bun run lint && bun run test && bun run build` → PASS.
- [ ] **Step 5:** Commit `feat(frontend/layout): add site header, mobile menu, category nav and footer`.

### Task 7: Manual responsive pass + docs bundle

**Files:**
- Modify: `CONVERSATION.md`
- Add (already on disk): `docs/research/codevault-purchase-flow.md`, the spec and this plan

- [ ] **Step 1:** Start `bun run dev` and check with a browser or devtools emulation at 1440, 1280, 1024, 768, 390, 360 and 320.
  - `document.documentElement.scrollWidth <= innerWidth` at every width.
  - `/` → `/en`, and `/en/x/y` → 404 with the chrome.
  - Fix any overflow as you find it.
- [ ] **Step 2:** Append the landing-page brainstorm and build exchanges to `CONVERSATION.md`.
- [ ] **Step 3:** Commit `docs(repo/research): add codevault flow research, landing spec and plan`.
- [ ] **Step 4:** Hand off to the user for the manual checklist (spec §Testing), covering Chrome and Firefox and a real phone.
