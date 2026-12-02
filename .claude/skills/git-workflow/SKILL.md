---
name: git-workflow
description: Git and GitHub workflow for this monorepo — branches, semantic commits, issues, PRs, squashing, and closing issues. Use this skill whenever about to commit, push, merge, create a branch, squash, open an issue or PR, or close an issue in this repo. Do not load it for ordinary code reading or editing.
---

# Git Workflow

## Branches

- **`dev`** — main working branch. Feature work merges here.
- **`prod`** — shipped code. Only updated via PR from `dev`.
- **Work branches** — branched from `dev`, named after the tracking issue:
  ```
  <type>[!]/ISSUE-<ISSUE_ID>
  ```
  `type` ∈ `feat`, `fix`, `refactor`; `!` if breaking. `ISSUE_ID` = GitHub issue number.
  Examples: `feat/ISSUE-42`, `fix/ISSUE-57`, `refactor!/ISSUE-61`

Never commit directly to `dev` or `prod`.

## Lifecycle of a change

1. **Open tracking issue** (`gh issue create`). Body = checklist of planned steps. Tick steps off (`gh issue edit`) as they land, so progress is visible.
2. **Create branch** from up-to-date `dev` using issue number: `git switch dev && git pull && git switch -c feat/ISSUE-<id>`.
3. **Commit in small chunks while building** (before testing). One logical step per commit, semantic format below. Why: small commits make review/rollback easy while work is in flux.
4. **Hand off for testing.** User (context engineer) tests fully. Don't squash before they confirm.
5. **Ask user whether to squash**, even after tests pass — never squash unprompted. On yes, squash into one commit: `git reset --soft $(git merge-base dev HEAD)` then commit once with the feature-level semantic message. Push with `--force-with-lease` (own branch only).
6. **Open PR** into `dev` (`gh pr create --base dev`). Body references issue (`Refs #<id>`) and summarizes change.
   **Before merging**, wait for CI: `gh pr checks <pr> --watch`. Merge only when every check passed. Any red or pending check → don't merge; report it to the user. (GitHub can't enforce this on the private repo, so the rule is ours.)
7. **After PR merges**, close the issue with a comment:
   - `feat` → `Introduced <thing> in PR #<pr>` (new) or `Improved <thing> in PR #<pr>` (enhancing existing)
   - `fix` → `Fixed <thing> in PR #<pr>`
   - `refactor` → `Improved <thing> internals in PR #<pr>`

   `gh issue close <id> --comment "..."`
8. **Delete the work branch** once the PR is merged and the issue is closed, both on origin and locally. Merged branches are just clutter; the merge commit and PR keep the history.
   ```
   git switch dev && git pull
   git push origin --delete <type>/ISSUE-<id>
   git branch -d <type>/ISSUE-<id>   # -d refuses if unmerged: stop and check, never -D
   git fetch --prune
   ```
   Only delete branches you worked on for that issue; never `dev` or `prod`.

Shipping: PR `dev` → `prod` when user requests a release.

Confirm with user before squashing, pushing, opening PRs, merging, or force-pushing — these are visible/hard to reverse.

## Semantic commits

```
<type>(<project>/<area>)[!]: <present-tense summary>
```

- **type:** `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `style`, `chore`, `build`, `ci`
- **project:** `frontend` or `backend` (or `repo` for root-level changes)
- **area:** part of the project being worked on (e.g. `auth`, `orders`, `theme`, `api`)
- **`!`:** only for breaking changes; `!` alone marks it — no `BREAKING CHANGE:` footer
- **summary:** present tense, lowercase, no trailing period — "add", not "added"/"adds"

Examples:
```
feat(backend/orders): add order cancellation endpoint
fix(frontend/theme): correct button hover contrast
refactor(backend/auth)!: rename token claims field
chore(repo/tooling): add claude skills
```
