# Session handover

Updated 2026-12-29 20:29 UTC.

- Current work — Work Experience opportunity discovery is implemented on `feature/opportunity-discovery`, based on `develop`. The change adds a responsive discovery page, explainable profile matching, private saved opportunities/searches/application tracking/alerts, moderated source management, a scheduled ingestion and email worker, and an additive Supabase migration.
- Sources and rollout — Only public Greenhouse, Lever, and Ashby board APIs are supported; no sources are configured, and no listings are fabricated. No migration or function has been deployed, no scheduler or live email is enabled, and production has not been changed. Follow `docs/opportunity-discovery.md` for development setup, tests, operational limits, costs, and rollback.
- Security — The security review reported no confirmed vulnerabilities. Database/RLS, Edge Function, scheduler, and email behavior still need verification against an isolated development Supabase project with synthetic accounts. MFA enforcement remains opt-in until moderator enrolment and recovery are tested.
- Latest functional fixes — “For you” now ranks results using explicitly stated profile fields; scheduled alert searches pass their owner ID through an authorization-checked RPC. Sign-out resets the active tab and sort state.
- Verification — `npm test` (6 passing) and `npm run build` passed before the final reset-state adjustment. Re-run both and `git diff --check` after the latest edits. Supabase local validation is blocked because Docker/Podman and Deno are unavailable.
- Delivery — No commit, push, or pull request exists yet. Review and stage the full diff, run final checks, commit with the required Copilot co-author trailer, push this branch, and open the requested pull request into `develop`. Do not deploy or merge.
