# Bun + Next.js Frontend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Minimal Next.js app in `frontend/` on Bun, with Biome, Vitest, Tailwind theme and a themed `Button`.

**Architecture:** Single app scaffolded by `bun create next-app`. Theme tokens defined once in `src/theme/tokens.css` via Tailwind v4 `@theme`; UI primitives in `src/components/ui/` consume tokens through Tailwind utility classes.

**Tech Stack:** Bun, Next.js (App Router, TS), Tailwind CSS v4, Biome, Vitest, React Testing Library, jsdom.

**Spec:** `docs/superpowers/specs/2026-12-01-bun-nextjs-frontend-design.md`

## Global Constraints
- All commands run with Bun (`bun install`, `bun run …`, `bunx`); commit `bun.lock`.
- No ESLint, no Prettier.
- No hardcoded colors/spacing in components — only theme token utilities.
- Commits follow `<type>(frontend/<area>): <present-tense summary>`.

## Review Focus
- `Button` with no `variant` → renders `primary` styles.
- `Button` forwards native props (`type`, `disabled`, `onClick`) to `<button>`.
- Disabled `Button` does not fire `onClick`.
- `bun run build` succeeds (Server Component page imports a primitive with no `"use client"` needed).
- Biome ignores `.next/` and `node_modules/`.

---

### Task 1: Scaffold app + Biome

**Files:** Create `frontend/` (scaffold), `frontend/biome.json`; modify `frontend/package.json`, root `.gitignore`.

- [ ] **Step 1:** `bun create next-app frontend --ts --tailwind --app --src-dir --no-eslint --import-alias "@/*" --use-bun --yes`
- [ ] **Step 2:** `cd frontend && bun add -d @biomejs/biome && bunx biome init`; set `files.includes` to exclude `.next`, `node_modules`; enable formatter + recommended linter.
- [ ] **Step 3:** scripts: `"lint": "biome check ."`, `"format": "biome check --write ."`. Remove any `next lint` script.
- [ ] **Step 4:** Run `bun run format && bun run lint` → exit 0.
- [ ] **Step 5:** Commit `feat(frontend/tooling): scaffold next.js app with bun and biome`.

### Task 2: Vitest

**Files:** Create `frontend/vitest.config.ts`, `frontend/vitest.setup.ts`; modify `package.json`.

- [ ] **Step 1:** `bun add -d vitest @vitejs/plugin-react jsdom @testing-library/react @testing-library/jest-dom @testing-library/user-event vite-tsconfig-paths`
- [ ] **Step 2:** Config: environment `jsdom`, plugins react + tsconfigPaths, `setupFiles: ['./vitest.setup.ts']` importing `@testing-library/jest-dom/vitest`.
- [ ] **Step 3:** Script `"test": "vitest run"`.
- [ ] **Step 4:** Commit `feat(frontend/tooling): add vitest with testing library`.

### Task 3: Theme tokens + Button

**Files:** Create `frontend/src/theme/tokens.css`, `frontend/src/components/ui/Button.tsx`, `frontend/src/components/ui/Button.test.tsx`; modify `frontend/src/app/globals.css`.

**Interfaces:**
- Produces: `Button(props: ButtonProps)`; `type ButtonProps = ComponentProps<'button'> & { variant?: 'primary' | 'secondary'; size?: 'sm' | 'md' }`. Defaults `variant='primary'`, `size='md'`.
- Tokens (`@theme`): `--color-primary`, `--color-primary-foreground`, `--color-secondary`, `--color-secondary-foreground`, `--color-background`, `--color-foreground`, `--radius-control`.

- [ ] **Step 1: Failing tests** in `Button.test.tsx`:
  - `renders children` → `getByRole('button', { name: 'Save' })` exists.
  - `defaults to primary variant` → class contains `bg-primary`.
  - `applies secondary variant` → class contains `bg-secondary`.
  - `forwards native props` → `type="submit"` attribute present.
  - `does not fire onClick when disabled` → `userEvent.click` → mock not called.
- [ ] **Step 2:** `bun run test` → FAIL (module not found).
- [ ] **Step 3:** `tokens.css` with `@theme { … }`; `globals.css` imports it after `@import "tailwindcss"`. `Button` maps variant/size via lookup objects to token utility classes (`bg-primary text-primary-foreground`, `rounded-control`), merges caller `className`.
- [ ] **Step 4:** `bun run test` → 5 pass.
- [ ] **Step 5:** Commit `feat(frontend/theme): add theme tokens and button primitive`.

### Task 4: Home page + verification

**Files:** Modify `frontend/src/app/page.tsx`, `frontend/src/app/layout.tsx`.

- [ ] **Step 1:** Replace starter page with heading + primary and secondary `Button`s; body uses `bg-background text-foreground`. Remove unused starter assets.
- [ ] **Step 2:** `bun run lint && bun run test && bun run build` → all exit 0.
- [ ] **Step 3:** Commit `feat(frontend/home): add themed starter page`.
