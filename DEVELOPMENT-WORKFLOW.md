# Development workflow

## Start a change

Update main and develop with `git fetch origin` and inspect their status. Start a short-lived branch from the current integration branch with `git switch -c feature/your-feature origin/develop`. Use bugfix/ for fixes and experiment/ for exploratory work. If develop is unavailable, start from origin/main and explain that choice in the pull request.

## Build and review

Install dependencies with `npm ci`, start the local site with `npm run dev`, and run `npm run build` and `git diff --check`. Use a separate Supabase development project for database and authentication changes. Never commit .env.local or secrets. Check the affected screens and permissions with appropriate test accounts.

Review `git diff` and `git status` before staging specific files. Commit with a descriptive message and push the branch using `git push -u origin HEAD`. Open a pull request into develop. Review the diff and the GitHub build check. Promote reviewed changes from develop to main with a separate pull request. Main is the production branch and may trigger Vercel deployment.

## Recover

Use `git log -- path/to/file` to find a file version. Inspect it with `git show COMMIT:path/to/file`. On a new recovery branch, use `git restore --source=COMMIT -- path/to/file` and review the result before committing. For a bad merged commit, use `git revert COMMIT` on a new branch and submit a pull request. Merge commits require choosing the correct parent and careful review.

For a full historical checkout, use `git switch --detach COMMIT` in a clean clone. A Git bundle can be cloned with `git clone /path/to/backup.bundle recovery-folder`. Restore uncommitted or ignored files from the private backup separately. Database migrations and production data need their own recovery plan.

## Backups and AI work

Keep private backups outside Git, including uncommitted files and environment configuration. Use the workspace backup script when available. Review Copilot and Antigravity changes before committing and request one bounded task per branch. Keep experiments away from main until reviewed and verified.

Project-level specialist agent definitions live in `.agents/agents/`, with the coordination skill in `.agents/skills/universityhub-team-workflow/SKILL.md` and team handbook in `docs/agent-team.md`. Use `lead-engineer` to plan cross-cutting tasks, route sensitive changes through the read-only `security-privacy-reviewer`, verify with `testing-quality-engineer`, and prepare pull requests into `develop` with `release-manager`. Run parallel agents only on disjoint files or in separate Git worktrees.

## Worktrees

Use the existing development/universityhub checkout for the active session. For independent simultaneous work, create a descriptive sibling worktree from develop, for example `git worktree add -b feature/calendar-review ../calendar-review origin/develop`. Install dependencies inside that worktree with `npm ci`. Record its purpose and branch in the handover.

Inspect with `git worktree list` and `git -C ../calendar-review status`. Commit or safely preserve all work before removing a finished worktree with `git worktree remove ../calendar-review`. Never force removal. Keep its branch until its work is merged or otherwise preserved. One branch cannot normally be checked out in two worktrees at once.

## Session continuity

Read the four shared project files before editing. Update the plan when priorities change, add only major milestones to history, and replace the handover at the end of each session. Use UTC timestamps.
