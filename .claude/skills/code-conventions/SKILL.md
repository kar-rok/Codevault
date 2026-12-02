---
name: code-conventions
description: Code style, comment, and React theming conventions for this monorepo (Next.js frontend + Go backend). Use this skill whenever writing, editing, refactoring, or reviewing code in this repo, creating or styling React components — even for small edits.
---

# Code Conventions

## Comments & code semantics

Code explains itself; comments are a last resort.

- **Names carry meaning.** Function and variable names should state what they do (`calculateOrderTotal`, not `calc`). If a comment is needed to explain *what* code does, rename or restructure instead.
- **Comment only the non-obvious *why*:** workarounds, business rules, surprising constraints. Never narrate *what* the next line does.
- **No big blocks inside a function.** When a function grows multiple logical steps, extract each into a well-named helper. A function body should read like a summary of steps.
- **Shared logic → utility module.** Helpers useful beyond one file move to a utility package/module (Go: `internal/<area>util` or a fitting package; Next.js: `src/lib/`), instead of being duplicated.
- Why: small named functions are self-documenting, testable, and reusable; comments rot, names get refactored with the code.

Example — before:
```go
func HandleOrder(w http.ResponseWriter, r *http.Request) {
    // parse body
    ...20 lines...
    // validate
    ...15 lines...
    // save
    ...10 lines...
}
```
After:
```go
func HandleOrder(w http.ResponseWriter, r *http.Request) {
    order, err := parseOrder(r)
    if err != nil { writeError(w, err); return }
    if err := validateOrder(order); err != nil { writeError(w, err); return }
    saved, err := orderService.Save(r.Context(), order)
    if err != nil { writeError(w, err); return }
    writeJSON(w, http.StatusCreated, saved)
}
```

## Go semantics

Follow Effective Go. Before writing or reviewing Go code, read `references/go.md` (naming, errors, receivers, interfaces, concurrency). Run `gofmt` and `go vet` on changes.

## React: theme-based components

Every visual element comes from a shared theme so the whole site looks unified.

- **Design tokens in one place** (colors, spacing, typography, radii, shadows, breakpoints) — e.g. `src/theme/`. Never hardcode hex values, px spacing, or font sizes in components.
- **Base UI primitives** (`Button`, `Input`, `Card`, `Text`, `Modal`, …) live in a shared components dir (e.g. `src/components/ui/`) and consume theme tokens. Variants (`primary`, `secondary`, `size="sm"`) are props on the primitive, not one-off styled copies.
- **Feature components compose primitives.** A page needing a button uses the themed `Button`; it doesn't style a raw `<button>`.
- New visual need → extend the theme or add a variant to the primitive, then use it. Don't fork styles locally.
- Follow whatever theming mechanism the repo already uses (CSS variables, styled-components ThemeProvider, Tailwind config, etc.); check before introducing one.
- Why: one change to a token or primitive updates the entire site consistently.

## React tooling

- **Biome** for linting and formatting (`biome check --write`). No ESLint/Prettier — one tool, one config (`biome.json`). Fix lint errors rather than suppressing; if a suppression is truly needed, use `// biome-ignore <rule>: <reason>`.
- **Vitest** for tests (`vitest run`). Co-locate tests as `Component.test.tsx` next to the source. Test behavior through rendered output (React Testing Library), not implementation details.
- Run Biome and Vitest before handing work off for testing.
