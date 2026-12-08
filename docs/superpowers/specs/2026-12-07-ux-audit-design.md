# Stream D: UX, access-control and performance audit

Issue #38, branch `feat/ISSUE-38`. Runs last, on the branch that already merges streams A (assets), B (account panel) and C (Stripe checkout).

## Intent

Before the unit ships, a buyer on any device can:
- reach every page they should;
- reach no page or data they shouldn't;
- use the site with a keyboard or screen reader;
- load it fast on a phone.

The user asked for four things: access control, performance, accessibility and mobile, measured with Lighthouse.

Success means:
- every check below passes and is written down with before/after numbers;
- the checks can be run again later with one command.

## Goals

1. **Access control:** every page, API route and server action enforces who may use it, with a test per rule.
2. **No dead ends:** no internal link leads to a 404 or a server error, and the 404 page is styled and translated.
3. **Lighthouse targets on the audited pages**, mobile and desktop:

   | Category | Target |
   |---|---|
   | Accessibility | 100 |
   | Best practices | ≥ 95 |
   | SEO | ≥ 95 (public pages only) |
   | Performance, mobile | ≥ 90 |
   | Performance, desktop | ≥ 95 |

   The payment page is excluded from performance, because Stripe.js is not ours. It still meets the accessibility and best-practices targets.

   **Third-party misses (user decision):** the audit runs with fake Stripe and Turnstile keys, so Stripe.js and the Turnstile widget fail in the browser and log errors. A Lighthouse miss caused only by those two scripts with fake keys is recorded in Results as accepted, with the audit ids it cost. Every other miss must be fixed. The audit is rerun once real test keys exist. In the mobile login flow, the step passes when the form submits and shows the captcha error.
4. **Mobile:**
   - at 360, 390 and 768 px wide, no page scrolls sideways;
   - every tap target is at least 44×44 px (or has the spacing Lighthouse accepts);
   - navigation, cart, checkout, the account sidebar and forms all work by touch.
5. **Accessibility in CI:** axe checks on the main components and pages in the existing vitest suite, so regressions fail CI.
6. **Copy matches behaviour.** Known case: the key return dialog says "You will be refunded {full price}" on every key, but:
   - wallet and Stripe orders get back `ReturnRefundCents(unit)`, the price less its cashback rounded up;
   - mock-bank and guest orders get no wallet money; the key just goes back to stock.

   The dialog must say what will actually happen. The frontend can't work that out (an emailed key link can't tell an account order from a guest one), so the backend computes it: the `Key` proto gains `refund_cents` (what returning this key gives back, 0 for nothing), filled from the same rule `refundToWallet` uses. Proto change, no schema change. The dialog shows the amount, or says the key goes back with no refund when it is 0. Any other copy the audit finds saying something the code doesn't do is fixed the same way.

7. **Guest card returns refund the card (user decision).** Today a guest who paid by card and returns a key gets nothing back: the key only returns to stock. That is a real-money bug from stream C. Fix:
   - **Who gets what:**
     - a guest order paid through Stripe refunds that key's full unit price to the card (guests earn no cashback);
     - account orders keep their wallet credit (`ReturnRefundCents`);
     - mock-bank orders still return nothing.
   - **Recording the refund.** Migration `0010` adds `keys.stripe_refund_id text NULL`. Schema change signed off by the engineer on 2026-12-07; it comes with `make sqlc` and a seed check.
   - **Flow:**
     1. `ReturnKey` marks the key refunded in its transaction and reports `stripe_refund_cents` (> 0 only for a guest Stripe order).
     2. The server action then calls `stripe.refunds.create({ payment_intent, amount, metadata: { key_id } }, { idempotencyKey: "return-<key public id>" })`.
     3. It then calls a new RPC `RecordKeyRefund(key_id, refund_id)`, which sets `stripe_refund_id` once.
   - **Retry:**
     - A refunded guest-Stripe key with no `stripe_refund_id` is a refund still owed.
     - Returning it again (the dialog offers "Retry refund" in that state) repeats steps 2–3.
     - Before creating, the action looks for an existing refund with that `key_id` in its metadata (`refunds.list` on the intent), so a retry after Stripe's 24h idempotency window can't refund twice.
   - **`refund_cents` on `Key`** (goal 6) reports the card amount for these keys, and the dialog says it goes back to the card.
   - **Tests:**
     - backend integration for the amounts per order kind and for the record-once rule;
     - frontend action tests with stripe-mock for refund, retry and no double refund.

## Non-goals

- No redesign and no new features. Fixes are the smallest change that meets the target.
- No Lighthouse CI gate. The user chose a one-off audit; only the axe checks run in CI.
- No real Turnstile (needs keys; `TODO(keys)` in `CompleteFlow` stays).
- No backend performance work beyond what a Lighthouse finding directly points to.

## Anti-goals

- **Raising scores by hiding things.** Examples:
  - removing content or features;
  - `aria-hidden` on real controls;
  - suppressing audits;
  - lazy-loading what is above the fold.
- **Touching the user's running dev stack.**
  - Never use ports 3000, 5432, 6379 or 50051.
  - Never `pkill -f`.
  - Stop only the processes and containers the audit started.
- **Adding runtime dependencies.** New dev dependencies only: `vitest-axe` (plus `axe-core` if it is a peer) and `playwright-core` (the library only, no browser download; it drives the installed Chrome). Lighthouse runs through `bunx` and is not added.

## Approaches

1. **Picked: one-off audit with rerunnable scripts, plus axe in CI.**
   - Lighthouse and Playwright run through `bunx` against a local production build.
   - The results go into this spec.
   - Cheap, the scores are honest, and CI stays fast.
2. **Rejected: (1) plus Lighthouse CI in GitHub Actions.** It needs Postgres, the Go backend and seed data in CI, making it slow and flaky; the user declined it.
3. **Rejected: manual audit with no scripts.** It can't be repeated after later changes.

## Design

### Audit stack, on the audit's own ports

- **Postgres:** its own compose project (`docker compose -p cv-audit`) on port 55432. The backend's bootstrap migrates and seeds it on first start.
- **Redis:** in the same compose project on port 56379. The backend refuses `APP_ENV=production` without it, and redeem and support writes need it.
- **Go backend:** `DATABASE_URL`, `GRPC_ADDR=:50151` and `CLIENT_KEYS` (fake value), pointed at that database and Redis.
- **Next.js:**
  - `bun run build`, then `next start -p 3130`, pointed at that backend;
  - production env with dummy non-secret values, like `frontend/scripts/check-status.sh` uses;
  - assets: seeded `image_key`s are all NULL, so covers render as text tiles whatever `ASSET_BASE_URL` is. Set `ASSET_BASE_URL` to an unused local URL so no request goes to the user's dev MinIO.
- **Stripe:** fake `pk_test_`/`sk_test_` values. `next start` runs in production, which ignores `STRIPE_API_BASE` (`stripe-env.ts`), so stripe-mock is not used. The payment page renders with the publishable key; Stripe.js in the browser talks to js.stripe.com and fails with a fake key.
- **One script brings the stack up and tears it down:** `frontend/scripts/audit/stack.sh up|down`. Teardown stops only `cv-audit` containers and the PIDs the script started.

### Signed-in pages

- Production refuses Turnstile test keys, so the audit cannot sign in through the form.
- Instead, the script creates a session directly:
  - it inserts a session row for a seeded user (`u-test-user`), the way the backend integration tests' `testdb.NewSession` does;
  - it hands Lighthouse and Playwright the matching Better Auth session cookie, signed with the audit's `BETTER_AUTH_SECRET`.
- It also makes a second seeded user. The access-control checks need someone else's order and ticket ids.

### 1. Access control

**Inventory first.** List every route under `src/app` (29 pages, 4 route handlers: auth, search, Stripe webhook, transactions export) and every server action in `src/app/actions`. For each, write down who may use it.

**Rules, each pinned by a test.** Use the existing vitest suites or backend integration tests, whichever owns the check.

- **Signed out:**
  - every `/[lang]/account/*` page redirects to `/[lang]/login?next=<path>`;
  - `next` is kept and is same-site only;
  - the account layout and every page that renders data both guard (see `accountContext`); `balance/bonus` only redirects and needs no guard of its own;
  - the route handler `account/balance/transactions/export` answers 401 signed out (it is a download, not a page).
- **Checkout:**
  - the `payment` and `provider` pages handle an empty cart or a foreign order by redirecting to the cart;
  - `complete/[orderId]` for an order this browser or user can't see redirects to the cart, as it does today and as `test:status` expects (307). It must never render that order. Signed-in users seeing the mock past orders (`mockOrderView`) there is by design.
- **Another user's data returns the 404 page, not an error and not 403**, so the response does not confirm that the id exists. This covers:
  - `account/tickets/[id]`;
  - return or reveal of another user's key.
- **`keys/[token]`:** a wrong token shows the 404 page.
- **Demo isolation:**
  - a demo session never sees a real user's orders, wallet, tickets or keys, and vice versa;
  - demo users cannot upload avatars or link OAuth (already tested; confirm the tests still cover it).
- **Server actions:** every action that reads or changes account data refuses a missing session, and acts only on the session user's ids, never on an id taken from the form without an ownership check.
- **API routes:**
  - `/api/search` is public and read-only, and its input is SQLi-tested if new inputs appeared;
  - `/api/stripe/webhook` rejects an unsigned or wrongly signed body (already tested; confirm);
  - `/api/auth/*` is Better Auth's own.
- **Backend:** every user-scoped RPC filters by the user's public id, and no `_id` appears in responses (the reviewer checked this on the merged branch; add a test only where one is missing).

**Gaps.** Any rule that fails becomes a fix with its test.

### 2. Dead links and 404s

- `frontend/scripts/audit/links.ts` crawls the audit build, signed out and signed in:
  - it starts from `/en`, follows every same-origin `<a href>`, and requests each URL once;
  - it skips the 404 test itself, `mailto:` and external links.
- **Pass:**
  - every followed link answers 200 or an intended redirect;
  - every redirect target answers 200;
  - no link answers 4xx or 5xx.
- **The 404 page:** an unknown path renders `[lang]/not-found.tsx` with a 404 status, the site header and footer, and translated copy.
- **Fixes:** dead links found by the crawl are fixed by pointing them at the real page or removing them. Links that are placeholders by design (vendor or help pages with no page yet) go to an existing page or are removed (user decision: placeholders with no page are removed entirely). The spec records which.

### 3. Lighthouse

- Run `bunx lighthouse` with the installed `google-chrome-stable`, in mobile (default) and desktop (`--preset=desktop`) modes.
- **Audited pages (8):**

  | Page | Path |
  |---|---|
  | Home | `/en` |
  | All products | `/en/all` |
  | Category | a seeded `/en/store/<category>` |
  | Product | a seeded `/en/<product>` |
  | Login | `/en/login` |
  | Cart / checkout | `/en/checkout`, with a line in the cart |
  | Account overview | `/en/account` (signed in) |
  | Orders | `/en/account/orders` (signed in) |

- **Payment page** (`/en/checkout/payment`): audited for accessibility and best practices only.
- **Runner:** `frontend/scripts/audit/lighthouse.ts` runs them all and writes JSON reports to `frontend/.audit/` (gitignored). It prints a table of scores against the targets and exits non-zero on a miss.
- **Before/after.** A first run before any fix is the baseline. Both tables go into the "Results" section at the end of this spec.

### 4. Mobile

`frontend/scripts/audit/mobile.ts`:
- uses Playwright via `bunx` (`playwright-core` with `executablePath` set to the installed Chrome; no browser download, no new dependency);
- at 360×740, 390×844 and 768×1024, for every page in the link crawl's list:
  - fails if `document.documentElement.scrollWidth > innerWidth`;
  - saves a full-page screenshot to `frontend/.audit/mobile/`;
- **Flows** at 390 px:
  - open and close the navigation menu;
  - add to cart, open the cart, go to payment;
  - open the account sidebar or menu;
  - fill and submit the login form.

  Each step must be possible by tapping visible controls.
- **Tap targets:** taken from Lighthouse's tap-target audit on mobile.
- **Screenshots:** the builder looks at every one, and fixes anything cut off, overlapping or unreadable even when the overflow check passes.

### 5. Accessibility in CI

- Add the dev dependency `vitest-axe`, register its matcher in `vitest.setup.ts`, and run `axe` on the rendered output of:
  - the header and navigation;
  - the footer;
  - the product card and product page parts;
  - the cart and checkout forms (payment method list, email field);
  - the login form;
  - the account sidebar;
  - one account page per section (orders, balance, settings, tickets);
  - the key card with its return dialog open.
- **Pass:** no violations. Don't disable rules globally. A rule jsdom can't evaluate (for example `color-contrast`) may be turned off for that run only, with a comment; Lighthouse covers contrast in a real browser.

### 6. Running it again

- Audit scripts live in `frontend/scripts/audit/` and stay inside the tsconfig project (Next's build type-checks `**/*.ts`), so they must type-check.
- `frontend/package.json` gets `"audit": "scripts/audit/run.sh"`. That script does, in order:
  1. brings the stack up;
  2. runs the links, mobile and Lighthouse checks;
  3. tears the stack down, even on failure;
  4. exits non-zero if any check failed.
- `.audit/` goes in `frontend/.gitignore`.

## Constraints

- **Next.js 16:** read `node_modules/next/dist/docs/` before changing any Next code.
- **Fixes follow the repo's conventions** (`code-conventions` skill):
  - Tailwind theme tokens;
  - no new colours outside the theme;
  - biome clean;
  - delete `frontend/.vitest/` before lint.
- **Schema:** only migration `0010` (`keys.stripe_refund_id`, goal 7), signed off 2026-12-07. Any other schema change: stop and ask.
- **Tests:**
  - every access-control fix gets a test that fails before it;
  - layout fixes are checked by the mobile script.
- **Git and secrets:**
  - commits on `feat/ISSUE-38` only, format `<type>(<project>/<area>): <summary>`, ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`;
  - no secrets in the repo or logs; the audit env uses obviously fake values.
- **The full suites stay green:**
  - backend unit and integration tests;
  - frontend vitest;
  - tsc;
  - biome;
  - `bun run build`;
  - `test:status`.

## Left to the builder

- Exact seeded slugs for the category and product pages.
- Whether the audit stack serves covers from MinIO or falls back to text tiles (record it).
- How each fix is made, within the anti-goals.
- Splitting the work into commits.

## Results

Audit stack: `frontend/scripts/audit/stack.sh` (compose `cv-audit`, backend `:50151`, `next start -p 3130`). Seeded `image_key`s are all NULL, so every cover renders as a text tile; `ASSET_BASE_URL` points at an unused local port and no request reaches MinIO. Slugs: product `elden-ring-pc-steam-key-global` (vendor PixelVault), category `games`.

### Access-control inventory

Test files are under `frontend/src` unless they start with `backend/`. "Guard" = `accountContext` (redirect to `/[lang]/login?next=<path>` when signed out), in the layout and again in every page.

**Pages (29)**

| Route | Who may use | Enforced where | Test |
|---|---|---|---|
| `/[lang]` (home), `/all`, `/store/[category]`, `/[product]` | anyone | public, read-only | `page.test.tsx` files |
| `/[product]/[...rest]`, `/store/[category]/[...rest]` | nobody (404) | `notFound()` | `rest.test.tsx` |
| `/login`, `/register` | anyone; signed in → `next` | `AuthPage`, `safeNext` | `login/pages.test.tsx` `login next stays same-site` |
| `/login/check` | anyone | static | `login/pages.test.tsx` |
| `/login/2fa` | a pending two-factor challenge; signed in → `next` | page + `two-factor-challenge.ts` | `login/2fa/page.test.tsx` |
| `/checkout` | anyone (own cookie or account cart) | cart from cookie/session | `checkout/checkout.test.tsx` |
| `/checkout/payment` | anyone with a non-empty cart, else → cart | page redirect | `checkout/payment/payment.test.tsx` |
| `/checkout/provider` | the browser/account that owns an incomplete order, else → cart | `viewableOrder` + backend `owns` | `complete.test.tsx` `provider page: only a visible incomplete order` |
| `/checkout/complete/[orderId]` | the order's account or paying browser, else → cart (307); signed-in users also see `mockOrderView` | `viewableOrder` + backend `owns` | `complete.test.tsx` `complete page never renders a foreign order`; `test:status` |
| `/keys/[token]` | holder of the emailed token; wrong token → 404 | `orderByToken` | `keys/keys.test.tsx` `bad token is a 404` |
| `/account` layout + 13 account pages | signed-in user, own data only | guard + backend session user | `account/access.test.tsx` `redirects every account page to login with next when signed out` |
| `/account/balance/bonus` | anyone → cashback (which guards) | redirect only | same test |
| `/account/tickets/[id]` | ticket owner; anyone else → 404 page | guard + backend `GetTicket(user, id)` | `access.test.tsx` `ticket of another user renders notFound`; `backend/internal/support` `TestOtherUsersTicketIsNotFound` |

**Route handlers (4)**

| Route | Who | Enforced where | Test |
|---|---|---|---|
| `/api/auth/[...all]` | Better Auth | Better Auth | `lib/auth/auth.test.ts` |
| `/api/search` | anyone, read-only GET | input length checks, catalog over gRPC | `api/search/route.test.ts`; backend `internal/sqli` (no new inputs) |
| `/api/stripe/webhook` | Stripe only | signature check, POST only | `webhook/route.test.ts` `rejects a payload signed with another secret`, `rejects a missing signature`; `test:status` 405 on GET |
| `/[lang]/account/balance/transactions/export` | signed-in user, own ledger | `getSession` → 401 | `panel.test.tsx` `transactions export answers 401 signed out` |

**Server actions**

| Action | Who | Enforced where | Test |
|---|---|---|---|
| `account.updateNameAction`, `redeemAction`, `createTicketAction`, `replyTicketAction`, `closeTicketAction` | signed-in user | `getSession` in the action (**gap: four lacked it, fixed**), then backend session user | `actions/session-guard.test.ts` `every account action refuses a missing session` |
| `connected-apps.unlinkProviderAction` | signed-in, non-demo user | `getSession` (**gap, fixed**), Better Auth ownership + demo guard | same; `auth.test.ts` `a demo user cannot link a provider` |
| `sessions.revokeDeviceAction` | signed-in user, own other sessions | `revokeDevice` checks the store's list for the user | same; `login-history/page.test.tsx` `refuses foreign or current session ids` |
| `top-up.startTopUp`, `confirmTopUp` | signed-in user; user id from the session, never the form | action | same; `top-up.test.ts` |
| `keys.revealKey`, `returnKey` | key's order owner (account, paying browser or token) | owner built on the server (`keyOwner`), backend `owns` | `actions/keys.access.test.ts` `returning or revealing another user's key is notFound`; `backend/internal/orders` `TestGetOrderOwnership` (return of a foreign key added) |
| `cart.addToCart`, `updateQty`, `removeFromCart` | anyone, own cart | cookie or session cart | `cart.test.ts` |
| `hold.refreshHold` | anyone, own cart | cookie hold id | `pay.test.ts` flows |
| `pay.payOrder`, `startStripePayment`, `resolveProvider`, `payWithWallet`, `finishCheckout` | buyer of the order; wallet needs a session | `viewableOrder`, nonce, backend `owns` | `pay.test.ts` (`signed out → login`, `an order this browser can't see … → cart`) |

**Demo isolation:** each demo sign-in is its own temporary user (`backend/internal/account` `TestProvisionDemoUser`, `TestDeleteDemoUserOnlyDeletesDemoUsers`), so it sees only its own orders, wallet, tickets and keys through the same per-user filters as above. Avatars: `avatar.test.ts` `refuses the shared demo account without touching the bucket`; OAuth linking: `auth.test.ts` `a demo user cannot link a provider`.

**Backend:** every user-scoped RPC reads the user from the session (`session.RequireUser` in wallet and support, `session.UserFrom` + `owns` in orders); anonymous calls are refused (`TestAnonymousCallsRefused`, `TestListOrdersWithoutSessionUnauthenticated`). The only missing integration check was returning someone else's key, added to `TestGetOrderOwnership`.

**Gaps found and fixed:** the name, ticket and unlink actions reached Better Auth or the backend without a session (both refused there, but the actions now refuse first). No page, route or backend gap.

### Baseline (before any fix)

**Lighthouse** (`! = miss`), local production build:

| Page | Mode | Perf | A11y | BP | SEO |
|---|---|---|---|---|---|
| home | mobile | 100 | 96! | 100 | 100 |
| home | desktop | 100 | 96! | 100 | 100 |
| all | mobile | 100 | 100 | 100 | 100 |
| all | desktop | 100 | 100 | 100 | 100 |
| category | mobile | 100 | 94! | 100 | 100 |
| category | desktop | 100 | 94! | 100 | 100 |
| product | mobile | 100 | 96! | 100 | 100 |
| product | desktop | 100 | 96! | 100 | 100 |
| login | mobile | 100 | 100 | 96 | 100 |
| login | desktop | 100 | 100 | 96 | 100 |
| checkout | mobile | 100 | 100 | 100 | 100 |
| checkout | desktop | 100 | 100 | 100 | 100 |
| account | mobile | 100 | 100 | 100 | 100 |
| account | desktop | 100 | 100 | 100 | 100 |
| orders | mobile | 100 | 96! | 100 | 100 |
| orders | desktop | 100 | 96! | 100 | 100 |
| payment | mobile | - | 100 | 73! | - |
| payment | desktop | - | 100 | 73! | - |

Failing audits:
- `color-contrast`: `text-danger` on `bg-card` (3.4:1; product cards' "Can't activate in your region", orders "Payment incomplete"); `text-muted` and `text-success` on the product page's featured-offer panel (3.5–3.6:1).
- `heading-order`: category page jumps from `h1` to the product cards' `h3`.
- login `errors-in-console`: Turnstile `400020` (fake site key; passes the 95 target anyway).
- payment `third-party-cookies` and `inspector-issues`: `m.stripe.com` (Stripe.js); `errors-in-console`: React hydration error #418 — ours, not Stripe's.

**Dead links** (30 distinct, same signed in and out): header `/en/wishlist`; category nav `/en/store/categories`, `/en/store/giveaway`; landing "Show all" `/en/store/{recommended,top-games,gift-cards,upcoming}`; landing genres `/en/store/{action,adventure,indie,simulation,rpg,strategy,casual,racing,sports,shooter,puzzle,horror}`; footer `/en/store/{about,contact,careers,how-to-buy,collections,discounts,faq,ticket,returns,news,giveaways}`. Plus the key card's "Create a ticket" link to `/en/account/support` (not reached by the crawl: only rendered on a revealed key).

**404 page**: `/en/no-such-page/at-all` answers 404 with translated copy, but without the site header and footer.

**Mobile** (a mobile layout viewport widens to fit overflow, so the check compares with the device width and also lists elements cut off at the edge):
- the header's icon group and account menu run past the right edge at 360 and 390 px on every page (signed in: the avatar and cart; signed out: 421 px wide);
- account orders and keys tables widen the page (727/644 px at 360, 983/900 px at 768);
- account settings: the name form's Save button sits outside its card at 360/390 px;
- the 390 px "add to cart → payment" flow timed out tapping once the header overflowed (passed on the first run).
- Screenshots otherwise readable; the payment page's Turnstile/Stripe areas show their fake-key errors.


### After the fix pass

`bun run audit` exits 0: links 167 checked, 0 failed, 404 page ok; mobile 0 failures; Lighthouse 0 misses (`~` = accepted).

| Page | Mode | Perf | A11y | BP | SEO |
|---|---|---|---|---|---|
| home | mobile | 100 | 100 | 100 | 100 |
| home | desktop | 100 | 100 | 100 | 100 |
| all | mobile | 100 | 100 | 100 | 100 |
| all | desktop | 100 | 100 | 100 | 100 |
| category | mobile | 100 | 100 | 100 | 100 |
| category | desktop | 100 | 100 | 100 | 100 |
| product | mobile | 100 | 100 | 100 | 100 |
| product | desktop | 100 | 100 | 100 | 100 |
| login | mobile | 100 | 100 | 96 | 100 |
| login | desktop | 100 | 100 | 96 | 100 |
| checkout | mobile | 100 | 100 | 100 | 100 |
| checkout | desktop | 100 | 100 | 100 | 100 |
| account | mobile | 100 | 100 | 100 | 100 |
| account | desktop | 100 | 100 | 100 | 100 |
| orders | mobile | 100 | 100 | 100 | 100 |
| orders | desktop | 100 | 100 | 100 | 100 |
| payment | mobile | - | 100 | 77~ | - |
| payment | desktop | - | 100 | 77~ | - |

**Fixes:**
- `color-contrast`: `--success` `#23c299` → `#3fe0b6`, `--danger` `#d32252` → `#ff8fab` (danger is only ever a text colour or a 10–15 % tint; both now ≥ 4.5:1 on card and bg-1, success also on surface-2); the featured offer's struck-out price uses `text-muted-2`.
- `heading-order`: `ProductCard` takes `headingLevel`; category and search grids (cards straight under the `h1`) use `h2`, rows under an `h2` keep `h3`.
- payment hydration error #418: the order summary's cart lines rendered their quantity/remove `<form>`s inside the payment `<form>`. Inside a form they are now `formAction` buttons with `formNoValidate` (`CartLineRow inForm`), same actions, no nested forms.
- axe in vitest (`test/axe.ts`, `expectNoAxeViolations`): header (signed in/out), footer, product card, product page, home, category, search, login form, cart, payment, account sidebar + orders, balance, settings, tickets, ticket thread, key card with the return dialog open. `color-contrast` is disabled there (jsdom has no computed colours); Lighthouse covers it.

**Accepted third-party misses** (`ACCEPTED_MISSES` in `scripts/audit/lighthouse.ts`; accepted only if every failing audit is listed *and* every item it reports names `stripe.com`):
- payment, best-practices, `third-party-cookies` and `inspector-issues`: `m.stripe.com/6` sets a third-party cookie (Stripe.js fraud signals, loaded with the fake `pk_test` key).
- `errors-in-console` is listed for payment too but no longer fails once the hydration error was fixed (Stripe's 401s with the fake key don't count).
- login best-practices 96 (Turnstile `400020`, fake site key) is above the 95 target, so not a miss.

**Dead links fixed** (crawl: 0 of 167 fail):
- point at a real page: landing "Show all" → the row's category (`recommended`/`top-games` → `/store/games`, gift cards → `/store/egift-cards`, upcoming → `/store/pre-orders`, unknown CMS rows → `/store/games`); footer "Create a ticket" → `/account/tickets`; key card "Create a ticket" `/account/support` → `/account/tickets`.
- by-design placeholders, removed entirely (user decision): category nav "Categories" and "Giveaway" (desktop nav and mobile menu), the landing genre section with its 12 tiles and "Load more", the other 10 footer links (the footer keeps only Help → "Create a ticket"). Wishlist (no page yet): header heart is a disabled button, account-menu "Favorites" an `aria-disabled` menu item.
- `components/landing/links.test.tsx` reads the seed's categories and fails on any store link to a category that doesn't exist.

**404 page:** `notFound()` thrown outside a Suspense boundary makes Next send its error shell (`<html id="__next_error__">`) with status 404; the client then renders the `[lang]` layout (header, footer) around `[lang]/not-found.tsx`. The response HTML alone has no header, so the audit now checks the 404 page in Chrome (status 404, header, footer, translated "Continue browsing"): ok. Without JavaScript the 404 body is empty; left as is (framework behaviour; a Suspense boundary would turn the status into 200).

**Mobile fixes:**
- header: in mobile mode the wordmark is smaller (`text-xl`, 24 px mark), the header gap 0.5 rem and the icon group gapless, so hamburger, logo, search, wishlist, cart and login/avatar fit 360 px; icons stay 40 px tap targets.
- account tables: the `overflow-x-auto` wrappers are `relative`; the `sr-only` header cell (absolute, no positioned ancestor) escaped the scroller and widened the page.
- settings: name and avatar inputs `min-w-0`, so Save stays inside the card.
- the 390 px add-to-cart → payment flow passes.

**Covers:** the audit seeds products without image keys and points `ASSET_BASE_URL` at a closed port, so every cover renders as its text tile; image size/LCP numbers are for text tiles, not real covers.
