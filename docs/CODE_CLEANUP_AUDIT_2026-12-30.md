# Myanmar Bee code cleanup audit — 2026-12-30

## Scope and safety

This cleanup is limited to confirmed unused frontend helper functions. It does not alter application behavior, database schema, production data, authentication, payment logic, KYC, marketplace workflows, or release version numbers.

## Removed from index.html

- `hashPasswordSimple(pw)`: the function had only its own declaration in the complete current frontend source; no call sites or references were found.
- `clearNotifications()`: the function had only its own declaration in the complete current frontend source; no call sites or references were found.

Both were removed from the maintenance branch. Their names are checked by the new cleanup validation workflow to prevent accidental reintroduction.

## Supabase audit

- All 11 active Edge Functions were checked against the frontend. The application invokes the active functions, including `owner-set-admin-role`; none was removed.
- Database functions include trigger handlers, RLS policy helpers, and RPCs used by Edge Functions. Zero values in `pg_stat_user_functions.calls` are not sufficient evidence that a function is unused (statistics may be disabled or reset), so no production SQL function, trigger, policy, table, or migration was dropped.
- `has_admin_permission` is referenced by multiple RLS policies.
- Membership activation, KYC enforcement, payment audit, Gmail duplicate protection, role management, and marketplace trade routines remain in place.
- No production Supabase schema or data changes were made by this cleanup.

## Retained files pending deployment-path proof

- `dist/index.html` and `dist/version.json`: the copy is stale (version 4.2.0) and is not used by the current Android APK workflow, but the repository does not contain enough Cloudflare/Pages deployment configuration to prove that no external deployment uses `dist/`. Retained to avoid breaking a possible download/hosting deployment.
- `myanmar-bee-apk-builder.zip`: not referenced by the current APK workflow, but retained as a possible historical backup artifact.
- `worker.js`, `download-site/`, `assets/`, and all Supabase migration/function files were retained because they are part of download hosting, app assets, or backend functionality.

## Validation

- Added `.github/workflows/validate-frontend-cleanup.yml` to check inline JavaScript syntax and ensure critical backend integration names remain present.
- The corrected validation workflow completed successfully on the maintenance branch.
- A successful static syntax check is not an end-to-end Android login/payment/update test.
