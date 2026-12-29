# University Hub development instructions

- Work from this repository. Create a descriptive feature/, bugfix/ or experiment/ branch for each task. Keep main production-ready and submit changes for review.
- Preserve existing functionality and follow the existing HTML, CSS and JavaScript structure. The main entry points are index.html, script.js and styles.css. Focused modules live in src/. Supabase functions and migrations live in supabase/.
- Keep user data private. Enforce ownership with row-level security and validate access server-side. Never put service-role keys, OAuth secrets, API keys or user data in client code or commits.
- Add a new, dated migration for database changes. Do not edit migrations already applied to production. Describe any required deployment steps and secrets without displaying values.
- Run npm ci, npm run build and git diff --check. Review changed files and test affected flows where possible. State clearly which checks could not be completed.
- Keep experiments isolated. Never force-push shared branches, remove unique work or deploy database changes without checking the intended environment and recovery path.

## Session continuity

Before changes, read PROJECT-SCOPE.md, IMPLEMENTATION-PLAN.md, PROJECT-HISTORY.md and SESSION-HANDOVER.md. Check branch, git status and git worktree list. Preserve existing work. Follow AGENTS.md and DEVELOPMENT-WORKFLOW.md for branch and worktree practices.

Before ending, replace SESSION-HANDOVER.md with completed work, branch/worktree, uncommitted changes, tests, issues and exact next steps. Update the plan when relevant and history only for major milestones with UTC timestamps.
