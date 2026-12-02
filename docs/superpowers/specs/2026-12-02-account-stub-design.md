# Account panel stub with mock magic-link login — design

Part 1 of 3 of the flow stubs (account panel, then checkout, then key delivery).
Builds on the accounts research in `docs/research/codevault-purchase-flow.md`.

## Intent

The header has "Log in | Register" links that lead nowhere. Stub the whole
account flow end to end so the real pieces (Better Auth, Resend, OAuth) later
swap in behind it: email magic-link login, a guarded account area, and a
logged-in header. Everything is mock; the shape is real.

## Goals

- `/{lang}/login` and `/{lang}/register`: email field, "Send magic link",
  disabled OAuth buttons (Google, Discord, Steam, Apple) marked "coming soon".
- Submitting always shows "Check your inbox" (no account enumeration) and
  prints a magic link to the **server console** (stand-in for the email).
- Opening the link signs in as `test_user` (email = the one entered) and
  redirects to `next` or `/{lang}/account`. Invalid, used or expired link →
  login page with an error.
- Account area `/{lang}/account` mirrors the reference screenshots (engineer),
  in the site's own dark theme: full-height sidebar with icons and collapsible
  groups — My account (Overview, Login history), Balance (Wallet overview),
  Orders, Keys library, Tickets, Settings (My personal info, Connected apps,
  Multi factor authentication). Breadcrumb + uppercase title per page.
  - Overview: Profile card (avatar, username, email, edit), Total balance card
    (gift card + bonus rows, "Wallet overview"), Latest purchases + "View keys library".
  - Orders: search by order ID + table (date, status, title, order ID, payment
    method, total, details). Keys library: search + table (date, order ID,
    product, seller, price, "View keys"). Mock rows.
  - Balance, Tickets ("No open tickets", sort), MFA (disabled "Turn on").
  - Connected apps: Facebook, X, Steam, Google, Twitch, Discord, Apple, disabled
    "Connect" (the OAuth hint). Personal info: Username, Personal details,
    Invoice details, Account verification cards.
  - No Change password: login is magic-link only (engineer).
- Header menu: avatar + username, Favorites, My account, Balance (€0.00),
  Orders, Keys library, Logout.
- Logged-out visits to `/account/*` redirect to `/{lang}/login?next=<path>`.

## Non-goals

- Real email (Resend), Turnstile, Better Auth, OAuth, persistence: `TODO`
  markers at the exact spots.
- Separate account host (the reference store uses `my.<domain>/login`).
  Ideal, but out of scope for this mock project (engineer).
- Backend / proto / database changes.

## Anti-goals

- The response or page revealing whether an email "exists".
- A magic token usable twice or after 5 minutes.
- An open redirect via `next` (only same-site paths under `/{lang}/`).
- Session readable from JavaScript (cookie is httpOnly, SameSite=Lax).

## Approaches

- **A. Next.js only (picked by engineer).** Route handlers + in-memory token
  and session store + cookie, behind one `lib/auth` module that Better Auth
  later replaces (Better Auth also lives in Next.js).
- B. Go gRPC auth stub. Rejected: proto and tables for throwaway code.
- C. Better Auth now with a console email adapter. Rejected: that is the real
  implementation, scheduled later.

## Design

- `lib/auth/` (server-only): `requestMagicLink(email, next) → url` (random
  32-byte token, stored hashed with expiry 5 min (engineer), logs the URL),
  `consumeMagicLink(token) → session id | null` (single use),
  `getSession() → {username, email} | null` (reads cookie), `endSession()`.
  Store on `globalThis` so dev's separate module graphs share it; restart
  logs everyone out.
- Routes: `POST /api/auth/magic-link` (form post: email, lang, next) →
  303 to `/{lang}/login/check`; `GET /api/auth/verify?token=` → set cookie
  `cv_session`, 303 to next; `POST /api/auth/logout` → clear, 303 to `/{lang}`.
  Invalid email → back to the form with an error.
- Pages: `[lang]/login`, `[lang]/register` (shared form), `[lang]/login/check`,
  `[lang]/account/layout.tsx` (guard + sidebar) and pages per section.
- Header reads the session (server) and renders `AccountMenu` (client
  dropdown) or the login links.

## Tests

auth module (single use, expiry, unknown token, session lookup), routes
(redirects, cookie flags, enumeration-safe, `next` sanitised), login page
(OAuth hints disabled), guard redirect, account pages render, header both
states, status script (`/en/login` 200, `/en/account` redirect 307).

## Left to the builder

Copy, icons, sidebar layout, placeholder data, file split.
