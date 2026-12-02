# Account Stub Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mock magic-link login (link printed to the server console, opens a `test_user` session), guarded account area stub, logged-in header.

**Architecture:** Frontend only. `lib/auth` holds an in-memory token/session store on `globalThis` behind functions Better Auth will later replace. Route handlers under `app/api/auth/*` do the redirects and set the cookie; pages read `getSession()`.

**Tech Stack:** Next.js 16 (route handlers, `cookies()`, `redirect`), vitest, Biome.

**Spec:** `docs/superpowers/specs/2026-12-02-account-stub-design.md`

## Global Constraints

- Cookie `cv_session`: httpOnly, SameSite=Lax, path `/`, `secure` in production.
- Token: 32 random bytes base64url; stored as SHA-256 hash; TTL 15 min; single use.
- Mock user: username `test_user`, email as entered (trimmed, lowercased).
- Magic-link POST always lands on `/{lang}/login/check` for a valid email (no enumeration).
- `next` accepted only if it starts with `/{lang}/` and not `//`; otherwise `/{lang}/account`.
- `TODO(auth)` markers where Turnstile, Resend, Better Auth, OAuth plug in.
- Commits `<type>(frontend/<area>): <summary>` on `feat/ISSUE-24`.

## Review Focus

1. `next=//evil.com` or `next=https://evil.com` → must not redirect off-site (Task 2).
2. Token reused, expired, or unknown → login with error, no session (Task 1, 2).
3. Account page rendered without a session (direct URL, cookie for a session lost on restart) → redirect to login (Task 4).
4. Header on a page while logged in vs out: no hydration mismatch, logout works without JS-free failure (Task 5).
5. Malformed email / empty form → error, no link logged (Task 2).

---

### Task 1: lib/auth mock store

**Files:** `frontend/src/lib/auth/{store.ts,store.test.ts,session.ts}`.

**Interfaces (Produces):**
- `requestMagicLink(email: string, next: string, origin: string): string` → URL `${origin}/api/auth/verify?token=…`; logs it.
- `consumeMagicLink(token: string, now?: number): { sessionId: string; next: string } | null`.
- `lookupSession(id: string | undefined): { username: string; email: string } | null`; `dropSession(id)`.
- `session.ts`: `getSession()` (reads `cookies()`), `SESSION_COOKIE = "cv_session"`.

- [ ] **Step 1:** Tests: link contains token, logged once; consume → session with test_user + lowercased email; second consume null; after 15 min null; unknown null; lookup unknown null; drop removes.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(frontend/auth): add mock magic link store`.

### Task 2: auth route handlers

**Files:** `frontend/src/app/api/auth/{magic-link,verify,logout}/route.ts` + tests; `lib/auth/next-path.ts` (`safeNext(lang, next)`).

- [ ] **Step 1:** Tests: POST valid email → 303 `/en/login/check`, link logged; bad email → 303 `/en/login?error=email`, nothing logged; unknown lang → 400. GET verify valid → 303 to next, cookie flags; invalid → 303 `/en/login?error=link`. POST logout → cookie cleared, 303 `/en`. `safeNext` table: `/en/account/orders` ok; `//evil.com`, `https://x`, `/fr/x`, `` → `/en/account`.
- [ ] **Step 2–4:** FAIL → implement → PASS + lint/tsc.
- [ ] **Step 5:** Commit `feat(frontend/auth): add mock magic link routes`.

### Task 3: login, register, check-inbox pages

**Files:** `frontend/src/app/[lang]/{login,register}/page.tsx`, `login/check/page.tsx`, `components/auth/LoginForm.tsx` + tests, `en.json` (`auth.*`).

- [ ] **Step 1:** Tests: form posts to `/api/auth/magic-link` with hidden lang/next; email input required type=email; OAuth buttons (Google, Discord, Steam, Apple) disabled with "coming soon"; `?error=email|link` shows message; register shows register title; logged-in visit redirects to account; check page copy.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(frontend/auth): add login and register pages`.

### Task 4: account area

**Files:** `frontend/src/app/[lang]/account/layout.tsx`, pages `page.tsx`, `orders`, `keys`, `login-history`, `settings`, `settings/connected-apps`; `components/account/AccountNav.tsx` + tests; `en.json` (`account.*`); `scripts/check-status.sh`.

- [ ] **Step 1:** Tests: layout without session → `redirect("/en/login?next=/en/account/orders")`; with session renders nav (6 links, current marked `aria-current`); overview shows username/email; orders/keys empty states; connected apps rows with disabled Connect; status `expect 307 /en/account`, `expect 200 /en/login`.
- [ ] **Step 2–4:** FAIL → implement → PASS + build + status.
- [ ] **Step 5:** Commit `feat(frontend/account): add account area stub`.

### Task 5: header account menu

**Files:** `SiteHeader.tsx`, `[lang]/layout.tsx` (pass session), `components/layout/AccountMenu.tsx` + test, `en.json`.

- [ ] **Step 1:** Tests: no session → Log in / Register links; session → button with username opens menu (My account, Orders, Keys library, Logout form POST `/api/auth/logout`); Escape closes.
- [ ] **Step 2–4:** FAIL → implement → PASS + lint/tsc/build/status.
- [ ] **Step 5:** Commit `feat(frontend/account): show account menu when logged in`.
