# Student platform implementation plan

## Architecture baseline

- Frontend: single-page Vite app (`index.html`, `script.js`, feature modules under `src/`), deployed on Vercel.
- Authentication and data: Supabase Auth, Postgres, Row Level Security, private Storage, and Deno Edge Functions.
- Existing user data: `profiles`, `workspace_records`, private lecture notes, budgeting, connections, and encrypted provider credentials. Keep these tables and their policies intact; introduce separate feature tables and additive migrations.
- Existing integrations: Google, Microsoft, and Canvas OAuth are read-only for the current Calendar feature. The Work Experience branch adds public Greenhouse, Lever, and Ashby board adapters, but no sources or schedule are enabled by default.
- CI/automation: no repository scheduled worker or source monitoring configuration is present. The frontend is a static build and cannot perform background discovery by itself.

## Delivery order

Each phase is an independently deployable increment. An API, feed, or worker is called operational only after its credentials, schedule, monitoring, and failure behavior are configured and verified.

1. **Student profile and preferences — implemented.** Optional academic/career details and ranked, excluded, or custom sector interests use per-user RLS. Right-to-work information remains optional; the UI discourages identity-document details.
2. **Shared opportunity data foundations — implemented on the Work Experience branch.** Separate public listings/source history from private saved items, searches, alert preferences, and applications. The new additive migration still requires isolated development-database validation and review before production.
3. **Compliant discovery — limited implementation on the Work Experience branch.** Three public ATS APIs are supported; no sources are configured by default. Refresh/backoff, response bounds, deduplication, verification timestamps, and run records are implemented. The scheduled endpoint exists, but an operator must configure and verify a scheduler. Do not scrape restricted job boards or manufacture listings.
4. **Opportunity browser and application tracker — implemented on the Work Experience branch.** Search, filters, saved opportunities, private application tracking, optional calendar reminders, and transparent profile matching are present. Database/RLS and authenticated browser workflows still need isolated integration tests.
5. **Deals and free resources.** Add a separately verified shared deals catalog, expiry/recheck lifecycle, bookmarks, user-reported issues, and user-entered redeemed savings. Add compliant sources before claiming recurring deal discovery.
6. **Documents and CV support.** Extend private Storage with per-user paths, size/type controls, short-lived signed URLs, document metadata/versioning, and account deletion/export coverage. Add malware scanning and optional CV extraction only after a trusted scanning/parsing service and explicit consent are configured.
7. **Housing and unified calendar.** Add private tenancy/payment/reminder records and combine them with opportunities, deals, and existing Canvas/calendar events. Preserve the existing read-only Google/Outlook connector behavior; calendar export is separate from changing external calendars.
8. **Notifications and reports.** Add user-configured notification preferences, deduplication, quiet hours, daily/weekly summaries, and email delivery. Generate reports from persisted verified data and disclose failed or incomplete runs.
9. **Operations and release readiness.** Add restricted automation health/source review tools, scheduled-worker alerts, backup/restore and export checks, accessibility/mobile QA, migration/RLS tests, dependency checks, and deployment runbooks.

## Current release gates

The Work Experience UI and backend are not production-ready until the dated migration and Edge Functions pass development Supabase/RLS testing, scheduler configuration is validated, supported job boards are reviewed for terms and attribution, and alert sending/unsubscribe are tested with synthetic accounts. Production migration, source activation, scheduler setup, and live email remain separate operator-approved steps. See `docs/opportunity-discovery.md`.

## Production and privacy gates

- Apply new SQL migrations to Supabase before relying on the added profile screens.
- No personal profile or document data is shared across users. Shared opportunity/deal records must not include user profile fields.
- The repository contains no configured opportunity sources or scheduler. Do not advertise automatic refresh or email delivery as operational until these are configured and observed succeeding.
- Treat user-entered data and fetched source pages as untrusted. Never submit applications, contact recruiters, or publish private files automatically.
- Keep right-to-work and compensation fields optional. Collect no passport, identity-document, or bank-account data for matching.
