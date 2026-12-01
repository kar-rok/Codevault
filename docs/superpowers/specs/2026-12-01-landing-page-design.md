# Landing Page (Codevault-style) — Design

## Intent
This is the first visual slice of recreating an Codevault-like store, with the same look, feel and flow as the real codevault.com (see `docs/research/codevault-purchase-flow.md`). This task builds only the **landing page**. It uses placeholder blocks instead of real content, because there is no catalog backend yet. Every other route is a 404. Text goes through Next.js localization, with English only for now.

The visual reference is the approved mockup `.superpowers/brainstorm/634649-1796121183/content/landing-layout-v22.html`, which is git-ignored and local. The values from it are copied below, so this document stands on its own.

## Goals
- A landing page at `/en` that matches the approved mockup, section by section.
- Localization built on Next.js's own pattern: `app/[lang]/`, JSON dictionaries, and `proxy.ts` sending `/` to `/en`.
- Responsive on all screen sizes, from phone (360px) to wide desktop, using the same layout patterns Codevault uses on mobile.
- Codevault's theme: palette, Metropolis font and logo.
- Carousels that page with arrows on desktop and swipe on touch devices.

## Non-goals
- Real products, prices, images, search, cart, auth or any backend call.
- Locales other than `en`, and a language or currency switcher that works (it is displayed only).
- A hero carousel that auto-advances. It may come later.
- Pages other than the landing page and the 404 page.
- Analytics, the cookie banner, SEO beyond basic metadata.

## Anti-goals
- Client JavaScript for anything that doesn't need it. Sections are Server Components; only the carousel controls and the mobile menu are client components.
- Hard-coded user-facing text in components. All copy comes from the dictionary.
- Loading assets from Codevault's servers at runtime, or committing Codevault's real logo. The font is self-hosted; the logo is our own placeholder.
- Placeholder elements that screen readers announce. Skeleton blocks get `aria-hidden`.

## Constraints
- Next.js 16.4 (App Router), React 19.3, Tailwind v4, Bun, Biome and Vitest, all already in `frontend/`.
- Follow the existing `code-conventions` rules: theme tokens in `src/theme/tokens.css`, styling only through tokens, small components.
- Icons come from **Lucide** (`lucide-react`). Brand and payment logos are placeholder boxes for now.
- Responsiveness is verified by **manual testing** across devices and widths, using the checklist below. That is the user's step.

## Approaches (carousel implementation)
1. **Native CSS scroll-snap plus a small client arrows component (chosen).** Each row is an `overflow-x: auto` track with `scroll-snap-type: x mandatory`. Touch swipe works natively. A client component `CarouselControls` scrolls by one viewport-width of items and hides each arrow at its end of the track. No looping.
2. Embla Carousel. It brings loop, autoplay and drag, but adds a dependency and makes every carousel client-rendered.
3. Hand-rolled transform carousel. Swipe, momentum and resize handling would all be reimplemented, so it is the most work and the most bugs.

The user picked approach 1.

## Decided design

### Routing & i18n
- `src/app/[lang]/layout.tsx` (root layout, `<html lang={lang}>`) and `src/app/[lang]/page.tsx`.
- `generateStaticParams` returns `[{ lang: "en" }]`. `dynamicParams = false`, so an unknown locale gives a 404.
- `src/proxy.ts`: a request without a supported locale prefix redirects to `/en<path>`. It skips `_next`, static files and assets. The only locale is `en`, so no negotiation library is needed.
- Dictionaries: `src/i18n/dictionaries/en.json`, plus `src/i18n/dictionaries.ts` (`server-only`), which exports `locales`, `Locale`, `hasLocale(s)` and `getDictionary(locale)`, following the Next docs pattern.
- Any path under `/en/*` other than `/en` renders the styled 404 page through `not-found.tsx` and a catch-all as needed. The 404 page has the header, footer and a "Continue browsing" link back to `/en`; Codevault's 404 copy is "We're pretty sure something went horribly wrong".
- The existing random-number button and its Server Action are removed from the page. The backend RPC and the `src/lib/grpc` client stay.

### Theme tokens (replace current generic tokens)
| Token | Value | Use |
|---|---|---|
| `--bg-1` | `#1f0a4d` | page / odd section bands |
| `--bg-2` | `#2c0e6c` | even section bands |
| `--surface` | `#351183` | header, nav bar |
| `--surface-2` | `#4618ac` | search field, placeholder fills |
| `--card` | `#130630` | product card / tile background |
| `--footer` | `#130630` | footer (darkest) |
| `--primary` | `#fad318` | yellow CTAs (text `#1f0a4d`) |
| `--success` | `#23c299` | card border, discount, cashback, compatible region |
| `--danger` | `#d32252` | incompatible region |
| `--muted` | `#b3aac9` | secondary text, icon strokes |
| `--muted-2` | `#dcd8e6` | nav text |
| `--pay-bar` | `#ffffff` | payment methods bar |

Fonts: **Metropolis** at 400, 600 and 800, plus **Metropolis Monospace** for prices. Both are self-hosted woff2 files under `src/app/fonts/` and loaded with `next/font/local`. Metropolis is under the SIL OFL. The builder confirms where the monospace variant comes from; if it isn't available, use Metropolis with `font-variant-numeric: tabular-nums`.

Logo: **placeholder wordmark**, "codevault" in Metropolis Bold plus a simple geometric mark. It is an inline SVG/component, not Codevault's real logo. The user chose this so a public repo has no trademark risk.

### Layout (top → bottom)
All content sits in a centered container with `max-width` around 1200px and wide side padding. Section backgrounds alternate between `--bg-1` and `--bg-2`. Section titles are bold, 800 weight.

1. **Header** (`--surface`, tall, about 2× a normal bar)
   - Contents: placeholder wordmark, search field reading "Search for games, top-ups and more" (40px tall, `--surface-2`), "English EU | EUR" (display only), wishlist and cart icons (Lucide), outline **Log in** button, yellow **Register** button.
   - Below it, a category nav bar: Categories ☰, Cheap Games, Software, eGift Cards, GTA, Giveaway.
2. **Hero carousel:** one full-width banner placeholder with a yellow "Shop now" button and dot indicators. It pages with the same controls as the rows.
3. **Category strip:** a centered carousel spanning the content width, with circular outline arrows at the left and right edges. Seven items share the space evenly, and each arrow click pages a full set of seven. Each item is an outlined icon box with a label under it. Items: Games, Gaming eCards, eGift Cards, E-money, Steam, Steam Gift Cards, PSN, Xbox, FIFA, Fortnite, Amazon, Apple, Mobile games, Spotify, Netflix, Nintendo, DLCs, Pre-orders, Cheap games.
4. **Product rows**, in this order:
   - Recommended for you
   - Top games
   - Best selling eGift Cards
   - Best selling gift cards
   - Upcoming games

   Each row is a carousel showing 5 cards on desktop.
   - The row arrows are semi-transparent white squares (about 40% white) with a black `<` / `>` (Lucide chevrons). They are vertically centered, sit flush on the outer edge of the first and last visible card, and are **visible only while the row is hovered**.
   - Below each row is a centered white-outline **Show all** button.
5. **Genre grid "Categories":** tiles centered with padding. Each tile shows, top to bottom, a count (muted), a round icon and a bold name (Action, Adventure, Indie, Simulation, RPG, Strategy, …). A **Load more** outline button sits under the grid.
6. **Payment bar:** a white full-width strip of payment-logo placeholders, centered.
7. **Footer** (`--footer`): link columns (About Codevault, Buy, Help, Community, Get deals with an email field and Subscribe), with the language/currency and copyright line below.

### Product card (Recommended / Top games / Best selling gift cards / Upcoming)
- `--card` background, 1px `--success` border, rounded and clipped (`overflow:hidden`).
- Image placeholder about 150px tall on desktop.
- **Info panel** below the image, containing:
  - a **platform strip** attached to the top of the panel: full card width, thin (about 3px vertical padding, small bold text), centered logo and name (Steam, PSN, Xbox, Nintendo, Steam Gift Card), `backdrop-filter: blur(6px)`, and a light translucent tint per platform (Steam grey `rgba(120,130,150,.45)`, PSN blue `rgba(60,130,230,.45)`, Xbox green `rgba(60,180,60,.45)`, Nintendo red `rgba(255,80,90,.45)`). The strip sits over the bottom of the image;
  - two title skeleton bars;
  - region label, bold and small: `--success` if compatible, `--danger` if not;
  - old price struck through, plus a `-NN%` discount in `--success` bold;
  - price, large and bold, in monospace;
  - "Cashback: €x" in small bold `--success`, with no outline, directly under the price.
- **Hover (pointer devices):** the card itself does not move. The info panel, together with the platform strip, slides up over the image by the height of the action area and reveals a yellow **Add to cart** button and an outline **View offers** button. Hidden actions take up no layout space (negative margin plus clipping). The panel slides back when the pointer leaves.
- **Touch devices** (`@media (hover: none)`): the actions stay visible all the time and there is no slide.
- Placeholder data is a fixed mock list, so the card stays presentational. Prices show "€00.00", and every third card is marked incompatible to show the red state.

### eGift brand tiles (Best selling eGift Cards)
Image-only tiles: `--card` background, no border, no text, no hover change.

### Responsiveness
| Breakpoint | Header | Product rows | Category strip | Genre grid |
|---|---|---|---|---|
| ≥1200 | full (search inline, nav bar) | 5 per view | 7 per page | 6 cols |
| 768–1199 | search inline, nav scrolls horizontally | 3–4 per view | 5 per page | 4 cols |
| <768 | logo + icons + hamburger (opens a drawer holding the nav, Log in and Register); search on its own full-width row | ~2.2 per view (peeking next card), swipe, arrows hidden | swipe, arrows hidden | 2–3 cols |
- Carousels use native scroll-snap everywhere. The arrows are a progressive enhancement for pointer devices only.
- No horizontal page overflow at any width from 320px up.

### Components (all Server Components unless marked)
`SiteHeader`, `MobileMenu` (client), `CategoryNav`, `HeroCarousel`, `CategoryStrip`, `Carousel` (track) + `CarouselControls` (client), `ProductRow`, `ProductCard`, `PlatformStrip`, `BrandTile`, `GenreGrid`, `PaymentBar`, `SiteFooter`, `SectionBand` (alternating background + container).

### Testing
- Vitest:
  - `hasLocale` and `getDictionary("en")`.
  - The page renders every section title from the dictionary.
  - `ProductCard` renders the region in its compatible/incompatible state and the cashback text.
  - `CarouselControls` scrolls the track by one page and disables/hides each arrow at its end.
  - Unknown locale → `notFound`.
- `bun run lint && bun run test && bun run build` all pass.
- **Manual (user):**
  - Chrome and Firefox desktop at 1440, 1280, 1024 and 768px.
  - Mobile at 390 and 360px, using device emulation plus a real phone.
  - Checks: swipe on carousels, arrows only on hover, card hover slide (desktop) and always-visible actions (touch), no horizontal page scroll, the mobile drawer opens and closes, `/` → `/en`, and `/en/anything` → 404.

## Calls made after builder check (author's call, user may override)
- **Dark-only theme.** Codevault has no light mode. Drop the `prefers-color-scheme` override; tokens.css holds one palette.
- **Scrap the random-number frontend.** Delete `components/RandomNumberButton*` and `app/actions/random-number*` with their tests. Keep `src/lib/grpc` and the backend RPC.
- **Rework `ui/Button`** into variants `primary` (yellow) and `outline` (white 1px), on the new tokens. Update its tests.
- **Links and buttons:**
  - Nav, category, genre, footer and "Show all" are real `<Link>`s to `/en/<slug>`, which land on the 404 as intended.
  - "Load more", "Add to cart", "View offers", hero dots and search are inert, with no client state.
  - Subscribe is a `<form>` with no action that does nothing on submit.
  - Client components stay limited to `CarouselControls` and `MobileMenu`.

## Left to the builder
- Exact pixel spacing and type scale, beyond the values above, judged against the mockup.
- Whether the catch-all 404 uses `[...rest]` or relies on `not-found.tsx` alone.
- Placeholder list contents and counts.
- The Lucide icon chosen for each slot.

## Revisions after build (user feedback)
- Genre tiles: bright (`--surface-2`), dark hover (`--card`), drop shadow, ~30% of original size (8 cols desktop).
- Header auth: plain text "👤 Log in | Register", no button backgrounds.
- Page gutters: `max(1rem, 15vw - 2rem)` (`page-x` utility) replace the 1200px container; content stays centred and margins grow with resolution.
- Search: inline only ≥1200px; focusing it turns the field dark with a white border, drops Recent/Trending suggestions below it, and dims the page (click backdrop/Esc closes). Below that, a search icon next to the cart opens a full-screen overlay (back arrow, input, X clears then closes, Recent searches with remove, Trending searches). `SearchOverlay` is a third client component.
- Search state (open, query, recents) is shared by inline and full-screen variants via `SearchProvider`; CSS picks the visible one, so resizing across 1200px keeps search open in the other form.
- Layout tokens: `--container` (70.625rem ≈ 1130px) and `--gutter` (8px below 80rem, centred above) in tokens.css; `page-x` = `padding-inline: var(--gutter)`, used by header and sections alike.
- Header mode (desktop vs mobile) lives in `HeaderModeProvider` (`layout/HeaderMode.tsx`, client) + `header-mode` utility; search only reports whether it fits. Mobile mode: tighter rows, 12px gutter, sticky with `--header-line` underneath.
- Remaining raw colours are tokens: `--header-line`, `--arrow-bg`, `--arrow-fg`, `--backdrop`, `--shadow`.
