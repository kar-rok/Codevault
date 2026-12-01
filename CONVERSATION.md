# Conversation Log

## User
Heya, save our conversation (i.e my responses and ur replies) to a .MD for now. Init the git repository, and let's start on skill creation

## Claude
Saved conversation to `CONVERSATION.md`, initialized git repo. Starting skill creation.

## User
1. Skill for project working (monorepo: React frontend, Go + REST backend); 2) load any time work starts on either project, also load Caveman (Ultra); if it's a change, invoke superpowers:brainstorming; 3. produces files/code; 4. no tests needed, just setup/working guidelines

## Claude
Created `.claude/skills/monorepo-workflow/SKILL.md`: loads on any repo work, switches to Caveman Ultra, requires brainstorming before changes, plus backend/frontend/cross-project guidelines.

## User
Another skill: comments/code semantics — minimal comments, self-explanatory functions, no big chunks in functions (split into helpers / utility class). React: theme-like structure so all components look unified. Git: semantic commits like `feat(project/thing)!: add x` (present tense, `!` if breaking).

## Claude
Created `.claude/skills/code-conventions/SKILL.md` covering comments/function size, React theme primitives + tokens, and semantic commit format.

## User
No need for `BREAKING CHANGE:` — the `!` already marks it.

## Claude
Updated code-conventions: `!` alone marks breaking changes, no footer.

## User
New git skill (load only for commit/merge/push), move semantic commits into it. Work on `dev`, ship on `prod` via PR. Small commits before testing; after context engineer tests, squash into one. Open issue to track steps, PR when squashed, branch `feat|fix|refactor{!}/ISSUE-<id>`. After merge close issue: "Introduced/Improved" (feat), "Fixed" (fix), "Improved <thing> internals" (refactor) "in PR #N".

## Claude
Created `.claude/skills/git-workflow/SKILL.md` with branching, lifecycle, close messages, and semantic commits (moved out of code-conventions). monorepo-workflow now points to it.

## User
Agent also has to ask me if it should squash commits.

## Claude
git-workflow: step 5 now asks before squashing; squash added to confirm-first list.

## User
commit it

## Claude
Bootstrap commit on `dev` (renamed from master), `prod` branched from it.
