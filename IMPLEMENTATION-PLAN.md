# Implementation plan

## Completed

- Authentication, private workspace data and account management.
- Budgeting, lecture notes, calendar planning and service connection foundations.
- Private student career profile and preferences.
- GitHub build checks, development workflow and recovery documentation.

## Security hardening status

The `feature/security-hardening-develop` branch contains an additive security migration, conditional moderator MFA enforcement and enrollment UI, audit logging, server-side per-user rate limits, bounded request parsing, Vercel security headers, local Supabase security tests, CodeQL/Gitleaks/Dependabot checks, and security/privacy documentation. This branch is not deployed.

Before delivery, complete `npm ci`, the production build and dependency audit, the local Supabase migration/RLS/Edge Function tests, workflow validation, and a full diff review. Production migration, function deployment, Vercel deployment, dashboard changes, and merge remain separate approvals. CSP is intentionally report-only until production flows are observed.

## Current priorities

1. Finish isolated verification and review the security-hardening branch before opening the pull request to `develop`.
2. Verify provider connections and private account flows using authorised test accounts. This depends on provider credentials, redirect configuration and a test Supabase project.
3. Review the staged student platform roadmap before implementing discovery features. Catalogue access and privacy review come first.

## Next actions

Check the latest SESSION-HANDOVER.md and Git status. Choose one priority, create a short-lived branch from develop, and verify the affected behaviour. Review the roadmap and record progress here when priorities change.
