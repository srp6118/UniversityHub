---
name: universityhub-team-workflow
description: >-
  Central coordination workflow for the UniversityHub specialist agent team
  (.agents/agents/). Use when planning substantial features, bug fixes, reviews,
  or releases in UniversityHub to choose the right specialist agents, enforce
  sequential review/test/release gates, prevent conflicting edits, and uphold
  project security and Git guardrails.
---

# UniversityHub Agent Team Coordination Workflow

Use this workflow whenever a task in UniversityHub spans multiple layers, touches authentication/data/privacy/integrations, or benefits from specialist delegation.

Full roster, permissions matrix, and manual invocation instructions live in `docs/agent-team.md`.

## 1. Standard sequence for substantial tasks

Follow this five-stage sequence whenever a change is non-trivial:

1. **Plan (`lead-engineer`)**:
   - Read `AGENTS.md`, `PROJECT-SCOPE.md`, `IMPLEMENTATION-PLAN.md`, `PROJECT-HISTORY.md`, and `SESSION-HANDOVER.md`.
   - Check `git status`, active branch, and `git worktree list`. Preserve all uncommitted work.
   - Ensure work runs on a descriptive `feature/`, `bugfix/`, or `experiment/` branch from `develop`.
   - Produce a bounded plan with explicit file ownership per specialist.
2. **Implement (relevant specialist)**:
   - `frontend-designer`: `index.html`, `styles.css`, branding (`u·hub`), responsive layouts, accessibility, browser checks.
   - `backend-supabase-engineer`: `supabase/migrations/`, `supabase/config.toml`, RLS, Storage policies, Auth/RBAC, core Edge Functions.
   - `student-features-engineer`: budgeting (`src/budget.js`), calendar (`src/calendar.js`), lecture notes (`src/lecture-notes.js`), student profile (`src/student-profile.js`), onboarding, workspace records (`script.js`).
   - `career-discovery-engineer`: Work Experience Finder and staged roadmap (`docs/student-platform-roadmap.md` phases 2–5, 8) using verified sources only.
   - `integration-engineer`: Google, Microsoft, Canvas, portal shortcuts, AI provider keys, Resend reminders, OAuth state/encryption/refresh/revocation, external setup docs.
3. **Independent review (`security-privacy-reviewer` — read-only)**:
   - Mandatory before delivery whenever changes touch authentication, authorisation, moderator controls, SQL migrations, RLS, Storage policies, Edge Functions, OAuth, AI provider keys, HTML/DOM rendering, user PII, or external data sources.
   - Resolve `Critical` and `High` findings before testing sign-off or PR creation.
4. **Verify (`testing-quality-engineer`)**:
   - Run `npm ci` (as appropriate), `npm run build`, `git diff --check`, and any project tests.
   - Add regression tests using synthetic data only. Check desktop and mobile layouts where applicable.
   - Report exact commands, observed pass/fail results, and any unverified flows.
5. **Deliver (`release-manager`)**:
   - Audit branch, diff, secret exclusion, and deployment requirements (migrations, Edge Functions, secret names without values).
   - Update `SESSION-HANDOVER.md` (and `IMPLEMENTATION-PLAN.md` / `PROJECT-HISTORY.md` when applicable) using UTC timestamps.
   - Commit only intended files and prepare or open a pull request into **`develop`**.

For small, single-area tasks (e.g., a minor styling fix or single doc update), invoke the matching specialist directly and still run build/diff checks before finishing.

## 2. Parallel execution and conflict prevention

- **Allowed in parallel**:
  - Read-only research or independent reviews alongside planning.
  - Specialists editing **strictly disjoint files** on well-defined interfaces, or working in **separate Git worktrees** (see `DEVELOPMENT-WORKFLOW.md`).
- **Forbidden in parallel**:
  - Two write-capable agents editing the same file simultaneously (especially shared entry points like `index.html`, `script.js`, `styles.css`, or `supabase/config.toml`).
  - Running `testing-quality-engineer` or `release-manager` before implementation edits have settled.

## 3. Project protection gates

All agents must uphold these rules without exception:

- Integration branch is `develop`; `main` is protected and triggers production deployment. Never force-push shared branches or merge into `main` without explicit user approval.
- Never commit `.env.local`, API keys, tokens, passwords, or real user data.
- Never edit SQL migrations that may already be applied to production; always add a new dated migration.
- Never run destructive production database operations, deploy to production, send live emails/SMS, or incur paid API costs without explicit user approval.
- Never fabricate job/work-experience listings or scrape restricted sources.
- Never claim a feature is complete or secure without observed verification evidence.

## 4. Invoking agents in Antigravity

- **As a subagent (from a coordinator or main session)**: Call `invoke_subagent` with `TypeName` matching the agent's `name` (e.g. `security-privacy-reviewer`, `backend-supabase-engineer`, `testing-quality-engineer`), a concise `Role`, and a prompt specifying exact files, constraints, and expected output.
- **As a primary agent**: Select the agent by name in the Antigravity agent picker (all agents set `mainAgent: true`), or launch with `agy --agent <name>` if using the Antigravity CLI.
- **Manual fallback (Copilot or environments without custom subagents)**: Open `.agents/agents/<name>.md` and instruct the session to follow that role's responsibilities and guardrails (including strictly read-only behaviour for `security-privacy-reviewer`).
