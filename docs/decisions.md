# What was cut, and how the work was done

Codevault is a mock store built for an internship. This document covers two
things: what was left out or turned down, and why; and how the engineer worked
with Claude Code. The full exchange is in [CONVERSATION.md](../CONVERSATION.md),
and each feature's design is in [superpowers/specs](superpowers/specs).

## How the engineer worked

- **Rules first.** Before any app code existed, the engineer wrote the
  project's working rules as Claude Code skills in `.claude/skills`:
  - workflow;
  - code conventions;
  - git (branches, semantic commits, squash, close messages);
  - database (sign-off, migrations, SQL-injection tests);
  - gRPC/protobuf.

  Vercel's React skills and buf's protobuf skill were vendored alongside them.
- **One loop per feature.** For each feature:
  - The engineer described what they wanted, often with screenshots of a real
    key store taken as reference.
  - Claude asked questions and proposed approaches. The engineer picked one
    and approved a written design.
  - Claude wrote a plan and built it with tests, either directly or through
    subagents, with a review per task.
- **Hands-on testing.** Before anything merged, the engineer tested it in the
  browser, and later on a Samsung S25 FE. They sent bug reports and
  screenshots back, and squash, PR and merge happened only on their word.
- **Sign-offs kept with the engineer:**
  - every schema change and migration (0001–0014);
  - scope (what counts as mock and what has to be real);
  - service choices and hosting;
  - every trade-off listed below.
- **Pixel-level direction.** Most of the visual design came from short
  instructions:
  - "~70% smaller";
  - "35–40% less padding";
  - "shrink ~20% more before switching to mobile";
  - side-by-side screenshots of the reference site at specific widths.
- **Outside input.** A friend of the engineer suggested the frontend web
  development libraries and tips. For example, sharp for images, and the hint
  that the slow cart was "a React hooks issue", which led to `useOptimistic`.
- **Lessons recorded.** The engineer lost an hour to a backend URL spelled
  "coolvault" instead of "codevault". It is now the first entry in the
  troubleshooting section of [deploy.md](deploy.md).

## What was cut or turned down

### Scope

| Cut | Why |
|---|---|
| CMS and back-office logic: vendor stock management, reselling refunded keys, refund accounting | The flows are a mock of a buyer getting a key. The engineer ruled the back office out of scope. |
| Real money | Stripe runs in test mode only, and live keys are refused. |
| Baltic bank links (Swedbank, SEB, Luminor) | Stripe has no Baltic bank links, so they stay mock. Mock-bank orders move no wallet money, earn no cashback and get no return refund. |
| Passwords | Login is magic link only, following the reference site's move to passwordless. GitHub and Google sign-in and TOTP 2FA came later. |
| A separate `my.<domain>` account host | Not worth it for a mock. The account panel lives under `/{lang}/account`. |
| Wishlist | The only `TODO` left. It was never needed for the buyer flow. |
| Localisation beyond English | Routing is `/{lang}/…`, but only `en` ships. |
| Placeholder nav, footer and genre links | Removed entirely rather than left pointing nowhere. |
| Unlimited real emails | A cap of 10 real sign-in emails a month, site-wide, protects the Resend quota. `test@codevault` signs in with no email at all. An earlier idea of 1 email a month was dropped as too tight. |

### Technology turned down

| Rejected | Picked | Why |
|---|---|---|
| Elasticsearch | Fuse.js on the Next.js server | Too heavy for about 150 mock products. Fuse scores in memory, with per-word matching so that stray letters can't match. |
| better-auth-go (found by the engineer) | Official TypeScript Better Auth, with an adapter over the backend's gRPC | No magic link, HTTP instead of gRPC, a single maintainer and created in July 2026, and its own SQL instead of sqlc. |
| REST between frontend and backend | Pure gRPC with a buf contract | A typed contract shared by both sides, checked for breaking changes in CI. |
| Runtime IGDB calls on page views | Backfill on backend start, covers copied to R2 | Live data makes no sense without a CMS. Copies also survive IGDB's 30-day removal of replaced images. The first one-off import script was later replaced by the backfill, so that a fresh prod database fills itself. |
| Next.js `cacheComponents` / partial prerendering | Disabled | They send a 200 status before `notFound()` runs, which breaks correct 404 and 500 codes. |
| `loading.tsx` on every route | Only on account pages and the checkout cart | Elsewhere it turned redirects and 404s into 200s. Other pages show a client-side skeleton from the link click instead. |
| A lighter add-to-cart lookup | Kept the product-page fetch | It needs a backend change that the phone-polish issue ruled out. The optimistic badge already makes it feel instant. |
| Vercel skills for React Native, deploy, CLI, optimize and writing | Not vendored | Not relevant to a Next.js web app. |
| Fully free-tier hosting | Vercel free tier for the frontend; backend, Postgres and Redis self-hosted on Coolify | The public URL is free tier. The backend needs Postgres and Redis next to it. A known trade-off, explained in the README. |

### Accepted limits

- Lighthouse misses caused only by fake Stripe or Turnstile keys in the audit
  stack were accepted and recorded.
- One IP can use up the monthly email cap within an hour. The demo account
  still works after that.
- Better Auth's `/revoke-other-sessions` does nothing for any account, so the
  app doesn't use it.
- Sold-out offers show red text on purple at a 3.72:1 contrast ratio, below
  the 4.5:1 that WCAG AA asks for normal text.
- Production re-seeds itself when the seed changes. This is acceptable only
  because every record is mock, and it must never be done to a real
  production database.

### Process shortcuts

- The phone-polish work (#41) was merged to `dev` and `prod` without waiting
  for GitHub CI, by the engineer's call, because time was short. The full
  test suite ran locally first.
- The repository was renamed from its first, reference-site-derived name to
  the generic "Codevault", with a full history rewrite. It stays private until
  the project is finished.
