# Student platform implementation plan

## Architecture baseline

- Frontend: single-page Vite app (`index.html`, `script.js`, feature modules under `src/`), deployed on Vercel.
- Authentication and data: Supabase Auth, Postgres, Row Level Security, private Storage, and Deno Edge Functions.
- Existing user data: `profiles`, `workspace_records`, private lecture notes, budgeting, connections, and encrypted provider credentials. Keep these tables and their policies intact; introduce separate feature tables and additive migrations.
- Existing integrations: Google, Microsoft, and Canvas OAuth are read-only for the current Calendar feature. No opportunity/deal source integrations or scheduled discovery workers exist yet.
- CI/automation: no repository scheduled worker or source monitoring configuration is present. The frontend is a static build and cannot perform background discovery by itself.

## Delivery order

Each phase is an independently deployable increment. An API, feed, or worker is called operational only after its credentials, schedule, monitoring, and failure behavior are configured and verified.

1. **Student profile and preferences — in progress.** Add optional, editable academic/career details and ranked, excluded, or custom sector interests with per-user RLS. Keep right-to-work information optional and discourage identity-document details.
2. **Shared data foundations.** Add separate shared employer, source, opportunity, deal, verification, status-history, and user bookmark/application tables. Normalize URLs and source IDs for duplicate control. Publicly sourced records are separated from user notes and application progress. Add moderator/admin roles and write paths only after authorization is defined.
3. **Compliant discovery and verification.** Build a source registry for official APIs, permitted feeds, and explicitly authorized endpoints. Begin with a small set of approved sources; retain source URLs, retrieval/verification timestamps, confidence, and unknown values. Do not scrape restricted job boards or manufacture listings. Add database-backed jobs, retries/backoff, rate limits, idempotency, and run logs.
4. **Opportunity browser and application tracker.** Ship search, filtering, archive/status history, saved opportunities, and a private application tracker. Keep employer status separate from a user's application status. Add explainable eligibility/matching only after profile and opportunity data are available.
5. **Deals and free resources.** Add a separately verified shared deals catalog, expiry/recheck lifecycle, bookmarks, user-reported issues, and user-entered redeemed savings. Add compliant sources before claiming recurring deal discovery.
6. **Documents and CV support.** Extend private Storage with per-user paths, size/type controls, short-lived signed URLs, document metadata/versioning, and account deletion/export coverage. Add malware scanning and optional CV extraction only after a trusted scanning/parsing service and explicit consent are configured.
7. **Housing and unified calendar.** Add private tenancy/payment/reminder records and combine them with opportunities, deals, and existing Canvas/calendar events. Preserve the existing read-only Google/Outlook connector behavior; calendar export is separate from changing external calendars.
8. **Notifications and reports.** Add user-configured notification preferences, deduplication, quiet hours, daily/weekly summaries, and email delivery. Generate reports from persisted verified data and disclose failed or incomplete runs.
9. **Operations and release readiness.** Add restricted automation health/source review tools, scheduled-worker alerts, backup/restore and export checks, accessibility/mobile QA, migration/RLS tests, dependency checks, and deployment runbooks.

## First increment in this change

Implement phase 1 only: private student profile fields and ranked/excluded/custom sector preferences. This is the data foundation for later matching, but does not yet discover opportunities, discounts, or run any scheduled automation.

## Production and privacy gates

- Apply new SQL migrations to Supabase before relying on the added profile screens.
- No personal profile or document data is shared across users. Shared opportunity/deal records must not include user profile fields.
- The repository does not yet contain approved job/deal feeds, third-party API credentials, a queue worker, or a schedule. Do not advertise hourly or daily discovery until these are configured and observed succeeding.
- Treat user-entered data and fetched source pages as untrusted. Never submit applications, contact recruiters, or publish private files automatically.
- Keep right-to-work and compensation fields optional. Collect no passport, identity-document, or bank-account data for matching.
