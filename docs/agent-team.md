# UniversityHub Specialist Agent Team

This repository defines a persistent, project-scoped team of specialised AI agents for **Google Antigravity** under `.agents/agents/`, supported by a shared coordination skill at `.agents/skills/universityhub-team-workflow/SKILL.md`.

All role definitions are plain Markdown with YAML frontmatter so they work natively in Antigravity and remain readable and reusable in GitHub Copilot and manual workflows.

## Agent roster and permissions

| Agent (`name`) | File | Primary responsibility | Permissions |
| :--- | :--- | :--- | :--- |
| **Lead Engineer** (`lead-engineer`) | `.agents/agents/lead-engineer.md` | Architecture, task planning, file-ownership boundaries, multi-agent coordination, project continuity | Read/write, commands, subagent delegation (`invoke_subagent`, `manage_subagents`, `ask_question`) |
| **Frontend Designer** (`frontend-designer`) | `.agents/agents/frontend-designer.md` | Responsive UI (`320px–1720px`), `u·hub` branding, navigation, widgets, accessibility, browser checks | Read/write, commands, subagent delegation (`browser` for live UI checks) |
| **Backend & Supabase Engineer** (`backend-supabase-engineer`) | `.agents/agents/backend-supabase-engineer.md` | Postgres schema, dated SQL migrations, RLS, Storage policies, Auth/RBAC, Deno Edge Functions | Read/write, commands |
| **Security & Privacy Reviewer** (`security-privacy-reviewer`) | `.agents/agents/security-privacy-reviewer.md` | Independent audit of auth, RLS, `SECURITY DEFINER` RPCs, OAuth, XSS, secrets, UK GDPR/privacy | **Strictly read-only** (`read_file`/`view_file`, search/list, `send_message` only — no write tools, no `run_command`) |
| **Student Features Engineer** (`student-features-engineer`) | `.agents/agents/student-features-engineer.md` | Budgeting, calendar planning, Web Speech lecture notes, student profile, onboarding, workspace records | Read/write, commands |
| **Career Discovery Engineer** (`career-discovery-engineer`) | `.agents/agents/career-discovery-engineer.md` | Work Experience Finder & staged roadmap (`docs/student-platform-roadmap.md`): verified sources, filters, saved applications, opt-in alerts | Read/write, commands |
| **Integration Engineer** (`integration-engineer`) | `.agents/agents/integration-engineer.md` | Google, Microsoft, Canvas, portal shortcuts, AI provider keys, Resend alerts, OAuth state/encryption/refresh/revocation, setup docs | Read/write, commands |
| **Testing & Quality Engineer** (`testing-quality-engineer`) | `.agents/agents/testing-quality-engineer.md` | Builds, diff checks, regression tests with synthetic data, account isolation, desktop/mobile QA, honest verification reports | Read/write, commands, subagent delegation (`browser` for layout checks) |
| **Release Manager** (`release-manager`) | `.agents/agents/release-manager.md` | Branch/worktree hygiene, secret checks, deployment checklists, handover/plan/history updates, PRs into `develop` | Read/write, commands |

> **Workspace Trust note**: In Antigravity, workspace-scoped custom agents under `.agents/agents/` are active only when the repository folder is trusted (Restricted Mode blocks executable workspace customizations). Passive rules and skills still load.

## Standard coordination workflow

For substantial or cross-cutting work, follow this sequence:

```text
1. lead-engineer               -> Inspect docs/git state, plan scope & file ownership
2. Specialist agent(s)         -> Implement change on feature/, bugfix/, or experiment/ branch
3. security-privacy-reviewer   -> Independent read-only review of sensitive changes
4. testing-quality-engineer    -> Run npm ci / npm run build / git diff --check / tests / layout QA
5. release-manager             -> Verify git hygiene, deployment notes, handover docs, PR into develop
```

### When to run agents in parallel

- **Safe to parallelise**:
  - Read-only exploration or security auditing alongside non-overlapping planning.
  - Two specialists working on completely disjoint files with an agreed interface (or in separate Git worktrees created from `develop` per `DEVELOPMENT-WORKFLOW.md`).
- **Keep sequential**:
  - Any edits that touch shared entry points (`index.html`, `script.js`, `styles.css`, `supabase/config.toml`, `README.md`, `SESSION-HANDOVER.md`).
  - Independent security review after implementation completes.
  - Final testing and release preparation after all review fixes are applied.

## How to invoke each agent

### 1. Delegating as a subagent in Antigravity (recommended for multi-step work)

Ask the active session (or `lead-engineer`) to delegate to a specialist by name. Antigravity discovers every `.agents/agents/<name>.md` file automatically and exposes it to `invoke_subagent` using its YAML `name`:

- `lead-engineer`
- `frontend-designer`
- `backend-supabase-engineer`
- `security-privacy-reviewer`
- `student-features-engineer`
- `career-discovery-engineer`
- `integration-engineer`
- `testing-quality-engineer`
- `release-manager`

Example prompts in Antigravity chat:
- *"Use `lead-engineer` to plan Phase 2 shared opportunity tables and coordinate `backend-supabase-engineer` and `security-privacy-reviewer`."*
- *"Ask `security-privacy-reviewer` to independently audit `supabase/migrations/` and `supabase/functions/calendar-events/index.ts`."*
- *"Have `testing-quality-engineer` verify the build and check mobile and desktop layouts for the Budget page."*
- *"Ask `release-manager` to check our branch, update `SESSION-HANDOVER.md`, and prepare a PR into `develop`."*

### 2. Starting a session directly as a specialist in Antigravity

Every agent sets `mainAgent: true` in its frontmatter, so you can select any role directly from the Antigravity agent selector in the UI, or via the Antigravity CLI when installed:

```sh
agy --agent lead-engineer
agy --agent security-privacy-reviewer
```

### 3. Manual role invocation (GitHub Copilot or environments without custom subagents)

If you are working in GitHub Copilot or an environment where Antigravity custom subagents are unavailable, reference the role file directly in your prompt:

- *"Follow `.agents/agents/security-privacy-reviewer.md` strictly in read-only mode and review the changes in `supabase/functions/`."*
- *"Act according to `.agents/agents/student-features-engineer.md` and `.agents/skills/universityhub-team-workflow/SKILL.md` to update the budget recurring-cost calculation."*

## Project protection and approval rules

Every agent enforces the repository safety boundaries from `AGENTS.md`, `DEVELOPMENT-WORKFLOW.md`, and `PROJECT-SCOPE.md`:

- **Branches**: Integrate via `develop` using `feature/`, `bugfix/`, or `experiment/` branches. Keep `main` protected. Never force-push shared branches or merge into `main` without explicit approval.
- **Secrets & privacy**: Never commit `.env.local`, API keys, OAuth secrets, `service_role` keys, passwords, or real user data.
- **Migrations**: Never edit migrations already applied to production; add new UTC-timestamped migrations under `supabase/migrations/`.
- **Production & external side effects**: Never run destructive production database operations, deploy to production, send live emails/SMS, or incur paid API costs without explicit user approval.
- **Work preservation**: Never overwrite uncommitted work or discard worktrees with unmerged commits.
- **Evidence**: Never declare a feature complete or secure without stating the exact checks executed and what remains unverified.
