# Security and privacy

This document describes the controls in this repository and the operator actions still required. It is not legal advice or proof that a production setting is enabled. The concise code review and verification status is in [SECURITY-ASSESSMENT.md](SECURITY-ASSESSMENT.md).

## Data handled

University Hub may process:

- Account identifiers, email addresses, optional phone numbers, profile names, and sign-in metadata through Supabase Auth.
- Optional academic and career profile fields, sector preferences, budgets, calendar entries, lecture transcripts, and saved workspace-record metadata in Supabase Postgres.
- Private uploaded files in Supabase Storage. The `university-files` bucket is private and the hardening migration caps files at 25 MiB. No active browser upload flow was found in the repository. Temporary lecture audio is not uploaded; the app uses browser speech recognition.
- OAuth access/refresh tokens and user-provided AI API keys in service-role-only tables. Payloads are encrypted with AES-GCM using `OAUTH_ENCRYPTION_KEY`; credentials are not returned to browser clients.
- Presence timestamps used for the moderator activity view, and moderator audit events for member-account actions and announcement changes.

The app's account-deletion flow deletes private storage objects before deleting the account. Most user-owned database rows cascade on account deletion. Published announcements remain, without an account attribution. Moderator audit rows retain the target's opaque UUID; the actor reference becomes null if that account is removed. Audit retention is not yet automated, so operators must define and implement a retention schedule before launch.

## Implemented controls

- Private application tables and Storage objects use owner-scoped RLS. The service-only token and rate-limit tables have no browser-role grants. The audit table has no browser-role grants and RLS enabled.
- The new rate-limit RPC is executable only by `service_role`, validates action/window bounds, and tracks per-user request windows. Edge Functions fail closed if the limit cannot be checked.
- JSON request bodies are parsed as bounded streams for protected/costly endpoints; the limit does not rely on `Content-Length`.
- Moderator role checks remain server-side. Sensitive moderator functions require assurance level `aal2` when the moderator has enrolled an MFA factor. Existing unenrolled moderators are not locked out. Moderator member views, reset requests, account removals, moderator self-deletion, and announcement changes are audited.
- OAuth state remains random, expires after ten minutes, and is consumed once. Provider credentials remain encrypted and stored server-side. Canvas host allowlisting remains enforced.
- CORS responses now grant access only to the configured site origin, the canonical University Hub domains, and local development origins. Untrusted origins receive no `Access-Control-Allow-Origin`.
- Vercel headers add MIME-sniffing protection, frame protection, a restrictive CSP in report-only mode, a referrer policy, a permissions policy, and HSTS. CSP is intentionally report-only until the deployed app is tested against its actual OAuth, Supabase, and speech flows.
- CI is configured for production builds, dependency audits, local Supabase security tests, CodeQL, and Gitleaks. Dependabot checks npm and GitHub Actions dependencies weekly.
- GitHub branch protection now requires pull requests, a strict passing `build` check, and disables force-push/deletion on `develop`; `main` already had equivalent core protections. Neither branch currently requires an approving review.

## MFA enrollment and recovery

Users can enroll an authenticator app from **Profile & settings → Multi-factor authentication**. Enrollment is not forced on existing moderators. Supabase may sign out the user's other active sessions when enrollment is verified. After enrollment, a moderator must verify a current TOTP code in the signed-in session before sensitive moderator actions; an `aal1` session cannot perform those actions.

Save the displayed setup key in a trusted password manager before completing enrollment. The app does not generate backup codes. If all authenticator devices are lost, preserve access to the account and use an established support identity-verification process before an operator removes or resets the user's enrolled factor in Supabase. Confirm the current dashboard's factor-recovery controls and publish a support contact before relying on this procedure. Do not recover an account based only on an unverified email or a request from an unauthenticated person.

### Safe rollout to required moderator MFA

The current code requires `aal2` only for moderators who have enrolled a factor; it does not yet require every moderator to enroll. Before enforcing MFA for all moderators:

1. Confirm TOTP enrollment and operator-assisted recovery in the Supabase project, publish the support contact, and notify all existing moderators of the rollout.
2. Give existing moderators time to enroll, verify their factor, and safely store the setup key. Track completion without collecting the secrets.
3. Confirm every active moderator has enrolled and that the recovery process has been rehearsed with an authorized operator.
4. In a reviewed release, change the moderator guard to require `aal2` for every sensitive action and require enrollment before granting moderator roles to new accounts. Run the synthetic MFA tests before deployment.
5. Keep recovery identity-verified and audited; do not add an unaudited MFA bypass as a break-glass path.

## Rate limits and abuse controls

The database-backed limits are per authenticated user, not per IP or per installation. Current limits are 15 assistant chat requests/minute, 20 workspace searches/minute, 20 calendar syncs/minute, 5 AI-provider configuration requests/hour, 10 OAuth starts and disconnects/minute, 10 budget reminder requests/day, 60 presence updates/minute, 1 account deletion/hour, 20 moderator activity reads/minute, 5 moderator reset requests/hour, and 3 moderator member deletions/hour. These are conservative starting values and should be tuned using real operational telemetry.

Configure Supabase Auth rate limits and CAPTCHA where available, leaked-password protection, email confirmation, and custom SMTP. Add provider-side spending alerts and limits for OpenAI/Anthropic, Resend, and any local model host. Database rate limiting does not replace provider quotas, global concurrency controls, edge/WAF protections, or abuse monitoring. Keep all service-role and provider secrets in Supabase/Vercel secret stores, never in `VITE_` variables, logs, or repository files.

## Browser and deployment security

`vercel.json` sends a `Content-Security-Policy-Report-Only` policy. It is not an enforcement boundary yet and no CSP report collector is configured. After deploying, test sign-in/recovery, Supabase requests and realtime, OAuth returns, Google/Microsoft/Canvas connections, Web Speech, and all page assets in supported browsers. Review browser console violations, then adopt an enforcing `Content-Security-Policy` in a separate reviewed change. Do not weaken the policy broadly to silence reports.

The production site previously returned two-year HSTS but not CSP, frame, MIME-sniffing, referrer, or permissions protections. These repository changes do not affect production until a reviewed Vercel deployment. HSTS retains the observed two-year max-age without `includeSubDomains`; only add that directive after verifying every subdomain is HTTPS-only.

The `university-files` bucket is private and now has a 25 MiB object cap. Its current migration does not set a MIME allowlist because no active upload UI or accepted file formats were found. If uploads are introduced, validate content and size server-side, define an explicit allowlist, keep object paths owner-scoped, and use short-lived signed URLs only when needed.

## Encryption-key rotation

The current token format is versioned (`v1`) AES-GCM, but the deployed function configuration uses one active `OAUTH_ENCRYPTION_KEY`. Replacing that key without re-encrypting existing OAuth and AI-provider payloads will make them unreadable. A rotation therefore requires a reviewed maintenance release that temporarily reads both old and new keys, re-encrypts all payloads server-side, verifies every row, and then removes the old key. Keep encrypted backups of the old key in an approved secrets vault until verification is complete. If a key is exposed, revoke provider grants/keys as appropriate, rotate it through that controlled migration, and review access logs. Do not export plaintext tokens to a workstation or print credentials.

## Privacy, retention, and legal review

Before public operation, document the controller, lawful basis, privacy notice, retention periods, data-subject request process, processor agreements, and international transfer safeguards with qualified UK privacy counsel. Confirm whether the platform is intended for under-18 users; do not assume general adult-consent wording is sufficient for children. Minimise optional profile fields and never request identity-document numbers.

Third parties may include Supabase (authentication, database, storage, and functions), Vercel (hosting), configured email/SMS providers (such as Resend or Twilio), Google, Microsoft, Canvas institutions, and the selected AI provider. The browser's Web Speech implementation may send audio to a browser vendor's recognition service; the app does not upload the recording to University Hub. Study-assistant prompts and bounded workspace summaries, and workspace-search queries/result metadata, are shared with the selected model provider when those features are used. Users should not submit sensitive information they are not comfortable sharing with that provider.

Account deletion does not erase backups immediately. Confirm backup retention and restoration behavior with the Supabase plan in use. Establish a deletion/retention policy for audit events, presence data, failed email reminders, and provider-side copies; verify deletion requests against backups and third-party processors. The current audit table has no automated purge job.

## Incident response and recovery

1. Restrict compromised credentials immediately: revoke affected OAuth grants/API keys, rotate Supabase function secrets, and disable compromised accounts or functions as needed.
2. Preserve relevant Supabase, Vercel, email-provider, and GitHub audit logs before changing configuration. Do not copy tokens or student records into incident tickets.
3. Assess affected data, users, processors, and timeline with the incident lead and privacy counsel. Determine whether ICO or affected-user notification is legally required and meet applicable deadlines.
4. Restore from a known-good Supabase database backup and separately verify Storage recovery; database backups do not necessarily include object contents. Restore to a test project first and check application compatibility before production recovery.
5. Record the incident, containment, recovery point/time, user communications, and follow-up controls in an access-restricted incident record.

Set and test recovery objectives (RPO/RTO), confirm the exact Supabase backup plan and retention, and rehearse a restore before production launch. GitHub should require pull requests and passing checks on protected deployment branches; verify branch protection and required status checks in repository settings.

## Operator release checklist

These are manual release gates; this repository change does not apply production migrations or deploy functions:

1. Review and apply `supabase/migrations/20261229170000_security_hardening.sql` in the isolated development project and run `npm run test:security` with local/test-only credentials.
2. Back up the production database, review the additive migration, apply it through the approved production change process, then deploy the updated Edge Functions. Do not deploy the functions before the new rate-limit RPC/table exists.
3. Deploy the Vercel change and verify response headers and core user flows. Keep CSP report-only until observed violations are reviewed; then schedule an enforcing-policy change.
4. Verify Supabase Auth confirmation, CAPTCHA, leaked-password protection, Auth rate limits, email/SMS provider settings, Edge Function secret access, storage bucket settings, backup retention, and monitoring in the dashboard.
5. Verify GitHub branch protection, the required `build` check, CodeQL and secret-scanning results, Dependabot alerts, and whether the project has enough maintainers to require an approving review.
6. Confirm the privacy notice, processor agreements, under-18 policy, audit retention, incident contacts, and backup recovery plan with the responsible operator and counsel.

Rollback the Vercel release by reverting the frontend/configuration commit and redeploying the prior build. The database migration is additive and is not automatically rolled back; leave its tables/functions in place during application rollback unless a separately reviewed migration is approved. Reverting Edge Functions requires redeploying their previous versions. Never drop audit/rate-limit tables as a routine rollback.
