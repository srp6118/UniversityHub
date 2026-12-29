# Implementation plan

## Completed

- Authentication, private workspace data and account management.
- Budgeting, lecture notes, calendar planning and service connection foundations.
- Private student career profile and preferences.
- GitHub build checks, development workflow and recovery documentation.
- Work Experience UI, official ATS source adapters, separate private tracking/search/alert tables, moderator controls, and scheduled worker implementation on `feature/opportunity-discovery`.

## Current priorities

1. Validate the opportunity migration, RLS, RPCs and Edge Functions on an isolated development Supabase project with synthetic accounts. The local Supabase stack is unavailable without Docker or Podman.
2. Verify supported Greenhouse, Lever and Ashby boards and their terms; configure a protected scheduler only after the development refresh and retry behavior is observed.
3. Test opted-in email delivery, deduplication, unsubscribe and volume limits with a development Resend sender before any production email configuration.
4. Continue isolated tests for existing provider connections, account flows, budgeting and calendar privacy.

## Next actions

Check the latest SESSION-HANDOVER.md and Git status. For Work Experience release, apply the additive migration and deploy the functions to development only, then complete RLS, scheduler and email tests before requesting production approval. See `docs/opportunity-discovery.md` for exact setup, limitations, cost considerations and rollback steps. Keep production database changes and live email disabled until separately approved.
