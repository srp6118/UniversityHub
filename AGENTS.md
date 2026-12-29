# UniversityHub coding instructions

Before editing, read PROJECT-SCOPE.md, IMPLEMENTATION-PLAN.md, PROJECT-HISTORY.md and SESSION-HANDOVER.md. Check git status, the current branch and git worktree list. Preserve existing uncommitted work and ask before destructive changes.

Use develop for integration and short-lived feature/, bugfix/ or experiment/ branches. Keep main stable and use reviewed pull requests. Never force-push shared branches. See DEVELOPMENT-WORKFLOW.md for worktree and recovery guidance.

Preserve private data and enforce ownership in Supabase. Never commit credentials or personal data. Add dated migrations for database changes and review deployment requirements.

Run npm ci, npm run build and git diff --check as appropriate. Test affected flows where possible and report limitations.

At session end, replace SESSION-HANDOVER.md with completed work, branch and worktree, uncommitted changes, tests, outstanding issues and exact next steps. Update IMPLEMENTATION-PLAN.md when priorities change and PROJECT-HISTORY.md with a concise UTC entry for major milestones. Commit shared documentation on the working branch when appropriate.
