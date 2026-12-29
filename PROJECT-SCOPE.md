# Project scope

UniversityHub is a private student workspace for organising university, work and personal life. It brings planning, budgets, lecture notes and connected services together.

## Architecture

The frontend uses Vite, HTML, CSS and JavaScript. Entry points are index.html, script.js and styles.css, with focused modules in src/. Supabase provides authentication, Postgres with row-level security, Storage and Edge Functions. Vercel hosts the frontend. Database migrations and functions live in supabase/.

## Core requirements

- Preserve sign-in, confirmation, recovery, profile settings and account deletion.
- Preserve private budgeting, calendar planning, lecture notes, student profile, moderation and connected-service workflows.
- Offer a Work Experience discovery page with shared listings from approved public sources, transparent profile-based matching, private application tracking, and explicitly opted-in email alerts.
- Keep user data owner-scoped and verify permissions server-side. Keep credentials out of client code and Git.
- Never display fabricated opportunity details; unknown deadlines, eligibility, compensation, and other source-omitted fields stay unknown.
- Maintain responsive layouts and accessible controls. Check affected flows with appropriate test accounts.

## Boundaries

Provider connections require approved credentials and permissions. Canvas access depends on institutional configuration. Browser speech support and external processing vary by browser. Production database changes, secrets and deployments require separate review and configuration. Never use production data for experiments.

## Future goals

Develop the student platform roadmap in docs/student-platform-roadmap.md in stages. Prioritise safe discovery integrations, useful recommendations and reliable tests after validating access and privacy requirements.
