# Production security hardening — 2026-12-30

## Deployed to Supabase production

The following Supabase migrations were applied directly to project `ehqrcbyqvignoijowiet`:

- `security_membership_escrow_hardening_20261230`
- `atomic_marketplace_trade_workflows_20261230`
- `close_membership_trigger_rpc_surface_20261230`
- `complete_foreign_key_index_coverage_20261230`

Changes include:
- Admin demotion now revokes all delegated categories and writes an audit record.
- Finance permissions require both the `admin` role and an Owner-granted `finance` category.
- Payment, refund, subscription, device, login-audit, trade and payout read policies use role-aware checks.
- Manual payment approval is a single database transaction with idempotency and transaction-reference checks.
- Marketplace trade creation, cancellation, shipping/delivery/dispute transitions, and seller payout are server-side transactional RPC workflows.
- A paid membership order now attempts to activate a subscription only when exactly one active plan matches its amount/currency, or an explicit valid `plan_id` is supplied. No membership plans currently exist in production, so plan configuration is still required before real membership activation can occur.
- Confirmed duplicate indexes were removed and missing foreign-key indexes were added.
- Device source and GPS timestamp/accuracy provenance are recorded. GPS is explicitly marked client-unverified.

## Edge Functions deployed

- `review-manual-payment` v4
- `create-marketplace-trade` v5
- `marketplace-trade-action` v4
- `record-login` v3
- `create-payment-order` v3

All five remain configured with JWT verification enabled.

## Important limitations / remaining setup

- Native Android currently supplies `ANDROID_ID`, which is stronger than a browser-local random ID but is not cryptographic device attestation. Google Play Integrity verification is not configured; do not treat device identity or GPS as tamper-proof.
- Production has zero rows in `membership_plans`; the membership activation trigger is installed but cannot activate a subscription until the Owner configures actual plan amounts, currencies and billing periods.
- Supabase leaked-password protection remains disabled and must be enabled in Auth settings.
- A successful deployment is not the same as a live end-to-end user test. Payment approval, payout and device login still need controlled test accounts and a real Android-device test.
