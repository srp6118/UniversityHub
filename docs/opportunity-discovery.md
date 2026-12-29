# Work Experience discovery

## What is available

The Work Experience page is a private opportunity browser, recommendations view, saved-opportunity list, application tracker, saved searches, opt-in email alerts, and moderator source controls. Recommendations use only explicit interests, skills, study year, preferred locations, work arrangements, and listing details; they are explanations, not eligibility decisions.

The catalogue is intentionally empty until a moderator configures an employer board. The current backend supports public Greenhouse, Lever, and Ashby job-board APIs only. It does not scrape career sites or query government, university, or commercial recruitment platforms. It rejects application links outside the corresponding official ATS host. The APIs do not reliably supply application deadlines, duration, eligible study years, or degree requirements, so those remain unknown rather than being inferred. There are no sample listings.

## Database and function rollout

1. Apply `supabase/migrations/20261229192339_opportunity_discovery.sql` to a development Supabase project first. It adds shared catalogue/source tables, private student records and searches, alert preferences, service-only delivery/audit tables, RLS, and restricted RPCs. Existing migrations are not rewritten.
2. Deploy `opportunity-manager`, `opportunity-unsubscribe`, and the updated `calendar-events` Edge Function to development. The first two endpoints verify authorization in their handlers; keep `verify_jwt = false` as declared in `supabase/config.toml` so the job-token route can be handled by the same function. The scheduled route requires a POST body of `{"action":"scheduled"}` and the `x-opportunity-job-token` header.
3. Configure these Edge Function secrets in Supabase, never in Vercel `VITE_` variables or browser code:
   - `OPPORTUNITY_JOB_TOKEN`: high-entropy secret used only by the scheduler.
   - `OPPORTUNITY_UNSUBSCRIBE_SECRET`: at least 32 characters of high-entropy key material used to sign unsubscribe tokens. Keep a protected rotation copy; rotating it invalidates existing email unsubscribe links.
   - `APP_URL`: the exact HTTPS UniversityHub origin.
   - `RESEND_API_KEY`: optional until email alerts are approved and tested.
   - `OPPORTUNITY_ALERT_FROM`: optional verified Resend sender address.
   - `OPPORTUNITY_REQUIRE_MODERATOR_MFA`: leave unset or `false` during enrolment. Set to `true` only after every moderator has enrolled and tested recovery. Moderators with an enrolled factor are already required to verify it for source-management actions. The app does not generate MFA recovery codes or an MFA bypass; document and test the Supabase project-owner recovery procedure and keep more than one trusted project owner before enforcing MFA.
4. Configure a protected scheduler only after development verification. It should POST to `/functions/v1/opportunity-manager` with the job token and JSON action shown above. A Supabase Cron + `pg_net` setup can run every 10–15 minutes; store the URL and token in Vault, never in the cron SQL or repository. Keep one scheduler instance and monitor function logs and `opportunity_source_runs`. Source refreshes are internally spaced at six hours; each tick handles at most 10 sources and 25 due alert preferences.
5. Add sources from Work Experience → Moderator tools using a single official Greenhouse, Lever, or Ashby board URL. Adding a source enables it and attempts an initial refresh. Verify the source and listing sample before adding more.
6. Configure Resend and alert delivery only after sender-domain verification, unsubscribe testing, and a cost/volume review. Alerts are off by default. The backend reserves a maximum of 24 email batches per user and 500 batches across the site in any rolling 24-hour window; a batch contains at most 10 listing links. These are safety ceilings, not delivery guarantees.

Do not apply the migration, deploy the functions, enable the scheduler, or send production email as part of this source change. Use an isolated development Supabase project and synthetic accounts first. The local Supabase CLI is available, but local database validation requires Docker or Podman; no local database runtime is included with this change.

## Refresh, data quality, privacy

The worker calls fixed provider API hosts, rejects redirects, bounds response size and listing count, normalizes untrusted text, validates official application links, deduplicates by provider ID and canonical URL, and records each refresh result. A successful refresh updates the shared catalogue and marks listings missing from a complete source response as closed. A failed refresh records a bounded failure code and exponential retry time while leaving the last known listing data in place. Closed/expired listings are hidden from general discovery but remain available to a student who saved or tracked them.

Shared opportunity listings are read-only to ordinary browser clients. Student saved items, notes, application dates, next actions, searches, and alert preferences are protected by user-scoped RLS. Moderators can see source health and public listing data, not students' private searches, application notes, or alert preferences. Opportunity deadline reminders are included only in the signed-in student's calendar and only after the student enables them. These entries are read-only; they do not create external calendar events.

Deleting an account cascades its private opportunity records, searches, and alert preferences. Shared listings and operational source history are retained. The project does not yet define automated retention or purge periods for source run logs and email delivery history; set and document a retention policy before significant catalogue growth. Review privacy notices and UK GDPR legal bases, retention, subject-access/export handling, and under-18 user requirements before public rollout.

Email uses Resend server-side only. Each notification includes an HMAC-signed unsubscribe link; GET displays a confirmation and POST applies the opt-out. Repeated opportunity deliveries are deduplicated in the database, and email batches use Resend idempotency keys. A user can also turn a saved search's alert frequency off in the app. No AI service receives student profile data for matching.

## Tests and verification

- Run `npm test` for deterministic parser, normalization, deduplication, and matching tests.
- Run `npm run build` and `git diff --check`.
- Before deployment, run the migration and RLS checks against an isolated development Supabase project with two synthetic accounts and a moderator. Verify private reads/writes, anonymous access, service-only source ingestion, the moderator MFA rollout, account deletion, and calendar privacy.
- Test each supported public board with a non-sensitive sample employer source. Verify deadline and eligibility details remain unknown when the public API omits them. Test source failure/backoff and valid empty-board closure before enabling scheduled refresh.
- Test alert opt-in, each scheduling frequency, delivery deduplication, failed-send retry, user email budget, and unsubscribe before using production Resend credentials.

The repository unit tests do not replace database/RLS, Edge Function, scheduler, email, or browser end-to-end tests. A local Supabase stack could not be started where Docker/Podman is unavailable. No provider credentials or real user data are needed for the parser tests.

## Cost and known limits

There is no AI usage or paid opportunity feed in the current implementation. Public ATS API access is used within each provider's published terms and rate limits; confirm those terms before registering sources. Supabase database, Edge Function, Cron, and `pg_net` usage depends on the project's plan and request volume. Resend delivery depends on its current free allowance or paid tier. No fixed monthly cost can be guaranteed without the project's current plan and expected source/user/email volume; check provider pricing and usage dashboards before enabling alerts. The 24-batch-per-user limit is not a global cost cap, so set a project-level email budget/alert and scheduler concurrency cap as well.

The current feed supports only the three ATS vendors listed above and does not provide direct feeds for career fairs, volunteering, university services, or government apprenticeships. Distance-radius filtering is not available because these feeds do not consistently provide normalized coordinates; use location text and work-arrangement filters instead. Add new providers only after confirming API terms, authentication, rate limits, attribution, and data-processing requirements. Avoid scraping sites or bypassing access controls.

## Rollback

1. Disable the scheduler and set all enabled sources to disabled. Turn off alert preferences or remove Resend configuration.
2. Revert the frontend/function deployment to the previous reviewed versions.
3. Keep the additive tables and migration in place until their data is reviewed and a separate, approved cleanup plan exists. Do not drop tables as an automatic rollback; saved student data and audit evidence may be present.
4. For a bad source, disable it first. A moderator may review/remove inaccurate public listings. Preserve refresh/audit records for incident review.
