# Security assessment

**Scope:** Repository review and additive code hardening on `feature/security-hardening-develop`. No production database, Vercel setting, credential, or deployment was changed.

**Date:** 2026-12-29
**Evidence:** Supabase migrations and Edge Functions, browser modules, Vercel configuration, GitHub workflows, and the prior live-header probe documented in the session history.

## Findings

| # | Severity | File | Vulnerability / evidence | Confidence | Status |
|---|---|---|---|---:|---|
| 1 | 🟡 MEDIUM | `vercel.json` | Live response previously lacked CSP, frame, MIME-sniffing, referrer, and permissions headers. Added Report-Only CSP and the missing headers; production remains unchanged until deployed. | 9/10 | Code change prepared; CSP not enforced |
| 2 | 🟡 MEDIUM | `supabase/functions/_shared/oauth.ts` | Sensitive moderator endpoints checked roles but did not check MFA assurance. Added `aal2` step-up enforcement for enrolled moderators, without requiring existing moderators to enroll. | 8/10 | Code change prepared |
| 3 | 🟡 MEDIUM | `supabase/functions/_shared/oauth.ts`, `supabase/migrations/20261229170000_security_hardening.sql` | Costly/authenticated endpoints lacked persistent per-user server-side limits. Added a service-role-only atomic limit RPC and per-endpoint thresholds. | 8/10 | Migration/function changes prepared; not deployed |
| 4 | 🟡 MEDIUM | `supabase/functions/_shared/oauth.ts` | Several handlers trusted `Content-Length` or parsed unbounded JSON bodies. Added streamed body-size enforcement and object-only JSON parsing to protected endpoints. | 8/10 | Code change prepared |
| 5 | ⚪ LOW | `supabase/functions/_shared/oauth.ts` | CORS fallback could emit a configured origin for a request from an unapproved origin. Changed behavior to omit `Access-Control-Allow-Origin` unless the request origin is explicitly allowed. | 8/10 | Code change prepared |
| 6 | ⚪ LOW | `supabase/migrations/20261229170000_security_hardening.sql` | The private `university-files` bucket had no explicit object-size cap. Added a 25 MiB bucket cap; no active upload flow or accepted MIME types were found, so no MIME allowlist was invented. | 8/10 | Migration prepared; not deployed |
| 7 | ⚪ LOW | `supabase/migrations/20261229170000_security_hardening.sql` | Moderator actions lacked a private audit trail. Added service-role-only audit storage and announcement-change audit trigger; moderator account/member operations write audit events. | 8/10 | Migration/function changes prepared; not deployed |

No confirmed critical or high-severity vulnerability was established in this review. Existing protections observed include owner-scoped RLS on private profile, workspace, budget, lecture-note, student-profile, and Storage records; service-only OAuth and AI credential tables; `security_invoker` budget views; server-side moderator role checks; one-time OAuth state; AES-GCM token storage; and exact Canvas hostname allowlisting.

## Verification

Automated coverage has been added for synthetic two-account RLS, attempted cross-account writes/deletes, anonymous access, private Storage, moderator self-elevation, token-table access, audit privacy, rate-limit permissions, protected Edge Function authentication, CORS, and Vercel headers. The Supabase suite is deliberately restricted to an explicitly enabled loopback test project; it must never be pointed at production.

The frontend build, full dependency audit, static header and CORS tests, and diff whitespace check passed. Hosted GitHub Actions started an isolated Supabase stack, applied the migration, and passed the synthetic-account RLS, Storage, moderator/MFA, rate-limit, and Edge Function authentication tests. Those integration tests were skipped locally because Docker/Podman is unavailable. Production headers were previously observed without the new protections; this branch does not change them.

## Remaining risks and manual checks

- Report-only CSP does not block script execution yet and has no report collector. Deploy, exercise all supported flows, review violations, then enforce CSP separately.
- Moderator MFA remains conditional until existing moderators complete the documented staged enrollment rollout; unenrolled moderators are not yet required to use `aal2`.
- Per-user rate limits do not provide IP/global throttling, concurrency caps, or provider spending controls. Configure Supabase Auth rate limits/CAPTCHA, leaked-password protection, and provider cost alerts.
- MFA factor recovery is operator-assisted after identity verification; the app does not issue backup codes. Confirm Supabase dashboard recovery controls and publish a support route.
- Audit-event retention is not automated. Set a documented period and implement/verify purge and backup handling before production launch.
- Verify Supabase backups (including Storage object recovery), Vercel deployment headers, production secrets, and provider revocation in their dashboards. `develop` now requires a PR and strict `build` check; neither `develop` nor `main` requires an approving review.
- UK GDPR lawful basis, privacy notice, processor terms/transfers, retention periods, and under-18 protections require operator and legal review.
