# UniversityHub coding instructions

Before editing, read PROJECT-SCOPE.md, IMPLEMENTATION-PLAN.md, PROJECT-HISTORY.md and SESSION-HANDOVER.md. Check git status, the current branch and git worktree list. Preserve existing uncommitted work and ask before destructive changes.

Use develop for integration and short-lived feature/, bugfix/ or experiment/ branches. Keep main stable and use reviewed pull requests. Never force-push shared branches. See DEVELOPMENT-WORKFLOW.md for worktree and recovery guidance.

Preserve private data and enforce ownership in Supabase. Never commit credentials or personal data. Add dated migrations for database changes and review deployment requirements.

Run npm ci, npm run build and git diff --check as appropriate. Test affected flows where possible and report limitations.

At session end, replace SESSION-HANDOVER.md with completed work, branch and worktree, uncommitted changes, tests, outstanding issues and exact next steps. Update IMPLEMENTATION-PLAN.md when priorities change and PROJECT-HISTORY.md with a concise UTC entry for major milestones. Commit shared documentation on the working branch when appropriate.

## Specialised agent team

Project-scoped Antigravity agent definitions live in `.agents/agents/` and the shared coordination workflow lives in `.agents/skills/universityhub-team-workflow/SKILL.md` (with full documentation in `docs/agent-team.md`).

For substantial tasks, follow the coordinated sequence: `lead-engineer` plans and assigns file ownership -> relevant specialist (`frontend-designer`, `backend-supabase-engineer`, `student-features-engineer`, `career-discovery-engineer`, or `integration-engineer`) implements -> `security-privacy-reviewer` (strictly read-only) independently audits sensitive changes -> `testing-quality-engineer` verifies builds, tests and layouts -> `release-manager` audits Git hygiene, deployment notes, handover docs and PR readiness into `develop`.

Use parallel agents only for genuinely independent tasks or separate Git worktrees; never edit the same files concurrently. Never deploy to production, run destructive production database operations, send live emails/SMS or incur paid API costs without explicit approval. Require observed verification evidence before claiming any feature is complete or secure.
