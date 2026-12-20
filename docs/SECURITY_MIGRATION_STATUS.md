# BFO — Security & Supabase Auth Migration Status

**Date:** 2026-12-21  
**Target project:** `bfo-production` (`bkpwjmkihciwzacxghyj`, Mumbai, PostgreSQL 17.12)  
**Working branch:** `security/supabase-auth-rls`  
**Release status:** NOT production-approved; no app deployment or DNS changes made.

## Executive summary

A live database lockdown step has been completed: Row Level Security (RLS) is enabled on all 26 tables in the `public` schema. No RLS policies have been added yet. This deliberately leaves the tables default-deny for roles that are subject to RLS, rather than installing unsafe generic policies before the app has a verified Supabase Auth identity and tenant context.

The application has **not** yet been migrated from its custom `bfo_session` cookie to Supabase Auth. Treat this report as an implementation status and cutover plan, not a claim that the full auth migration is finished.

## 1. Verified live database state

- Supabase project status: `ACTIVE_HEALTHY`.
- PostgreSQL version: `17.12`.
- Public application tables: 26.
- RLS enabled: 26 (live DDL completed).
- RLS policies: 0 (intentional interim default-deny state).
- Supabase Auth users: 0.
- BFO application users: 5.
- BFO sessions: 1.
- Organisations: 3; memberships: 9.
- Current estimates include 41 invoices, 24 purchases, 17 customers, 25 products, 162 journal entries and 491 journal lines.

### Existing role and API access findings

- `anon` and `authenticated` currently have no `USAGE` on the `public` schema and no table DML grants on the 26 application tables. This is an important additional barrier, separate from RLS.
- `bfo_app` exists but is currently `NOLOGIN`; it is non-superuser and does not have `BYPASSRLS`.
- The SQL administration connection reports `postgres`, which has `BYPASSRLS`. A server connection using this owner/admin role would bypass RLS.
- The production app's actual `DATABASE_URL` and current runtime role have not been independently verified. Do not assume the running application is already subject to RLS.

### RLS status after the live change

RLS has been enabled on:

`users`, `sessions`, `organizations`, `memberships`, `audit_logs`, `customers`, `suppliers`, `products`, `warehouses`, `inventory_levels`, `stock_moves`, `invoices`, `invoice_items`, `payments`, `purchases`, `purchase_items`, `accounts`, `journal_entries`, `journal_lines`, `gstr2b_records`, `gst_filings`, `tasks`, `expenses`, `notifications`, `ocr_usage`, and `counters`.

The Supabase Security Advisor now reports 26 `rls_enabled_no_policy` informational findings. That is expected until the policy set is deployed and tested. Do not dismiss these as fully resolved.

## 2. Why the custom session system cannot simply be switched off

Current source code uses:

- `bfo_session` HTTP-only cookie and a custom `sessions` table;
- password hashes in `public.users.password_hash`;
- direct PostgreSQL access through the `pg` package;
- application-side membership checks and RBAC in `auth.ts`, `api.ts`, and `rbac.ts`.

Supabase Auth does not automatically populate `auth.uid()` for a direct `pg` connection. Every authenticated database transaction must receive a server-verified Supabase subject and apply it transaction-locally before running application SQL. The database connection must use a non-owner, non-`BYPASSRLS` runtime role.

A policy such as `TO authenticated USING (true)` or a blanket `auth.uid() IS NOT NULL` policy is not an acceptable tenant-security model.

## 3. Required Supabase Auth migration

### Identity mapping

1. Add `auth_user_id UUID UNIQUE REFERENCES auth.users(id)` to the BFO user profile table; retain the existing BFO user ID as the application primary key because other tables reference it.
2. Create/verify a controlled mapping between the verified Supabase Auth UUID and the BFO profile.
3. Do not copy old scrypt password hashes into Supabase Auth or silently treat existing users as verified. Require an explicit invitation/password-reset/verification flow for any account retained.
4. Store platform and tenant authorisation in trusted database records (and, only where appropriate, server-managed app metadata). Never use user-editable `user_metadata` for roles, tenant membership, or superadmin decisions.

### Next.js session handling

1. Adopt request-scoped Supabase SSR clients using `@supabase/ssr` and `@supabase/supabase-js`, with exact dependency versions and lockfile updates.
2. Implement cookie refresh in the Next.js request proxy/middleware and copy refreshed cookies and cache-prevention headers through the response.
3. Verify identity on the server with `auth.getClaims()` (or `getUser()` when server confirmation is required); never authorise from unverified cookie contents or `getSession()` alone.
4. Replace custom login/logout/session resolution; keep BFO profile, membership and permission data in the application database.
5. Require email verification for new users. Keep public registration closed or invite-only for initial founder bootstrap; do not let a user self-assign platform roles.

### Direct PostgreSQL and transaction context

1. Ensure every authenticated request obtains its Supabase subject from a verified server-side claim, never from a client-supplied `orgId`, header, form value, or user metadata.
2. Set the Postgres JWT claim context transaction-locally for every request-bound query/transaction, and clear it automatically at commit/rollback. Do not use session-level `SET` on pooled connections.
3. Run application queries as a login-enabled, least-privilege runtime role that is not owner, superuser, or `BYPASSRLS`. The existing `bfo_app` role is not ready for runtime until its login credential is securely provisioned and verified.
4. Keep migration/administration credentials separate from runtime credentials and outside browser bundles, Git, logs and chat.
5. Keep Data API table grants revoked if the application continues using direct `pg`; if the Data API is later used, explicitly grant only required roles and rely on the policies below.

## 4. Tenant-aware RLS policy design

Policies must reflect BFO's actual foreign-key graph:

- `users`: user can read only their linked BFO profile; privileged fields such as `is_superadmin` and `platform_role` are not user-writable.
- `memberships`: users can read their own active memberships; invitations, role changes and revocations require an owner/manager-controlled path, with self-escalation blocked.
- `organizations`: read access requires active membership; updates require a permitted organisation role.
- Direct `org_id` tables (customers, suppliers, products, warehouses, inventory levels, stock moves, invoices, payments, purchases, accounts, journal entries, GST records, tasks, expenses, notifications, audit logs, OCR usage, counters): predicate on verified identity plus active membership in the row's organisation. Apply operation-specific role checks for writes.
- Child tables must derive tenant scope through their parent record: `invoice_items → invoices`, `purchase_items → purchases`, and `journal_lines → journal_entries/accounts`. Never trust a child row's client-supplied parent ID without checking that parent belongs to the same organisation.
- `sessions`: obsolete after the successful Supabase Auth cutover; keep default-deny during transition, then archive/drop only after all routes and deployments stop using it.
- Internal helper functions, if required, belong in a non-exposed schema with fixed/empty search path, fully qualified object references, carefully constrained inputs, and EXECUTE grants only to the required role. Review every privileged function for SECURITY DEFINER bypass risk.

## 5. Security and stability workstream

Prioritised improvements:

1. **Database least privilege:** provision a dedicated login runtime role; no owner credential in app runtime; TLS certificate verification; small, measured pool limits; transaction-pooler compatibility.
2. **Request isolation:** transaction-local JWT claims on every DB operation; connection-pool tests to prove claims never leak between users.
3. **Tenant authorisation:** RLS + app RBAC in depth; test read/insert/update/delete and cross-tenant IDOR for every table and child relation.
4. **Founder bootstrap:** create the sole platform administrator through a one-time server-side invite/bootstrap flow, require verified email and MFA, prevent public self-promotion and disable bootstrap after use.
5. **Sessions and credentials:** Supabase-managed refresh-token rotation/revocation; remove raw custom session token persistence; rotate credentials and review active sessions at cutover.
6. **Abuse protection:** replace process-local rate limiting with shared atomic storage; trust client IP only from known proxy infrastructure; add per-account and per-IP controls.
7. **Audit trail:** append-only privileged audit events with actor, tenant, action, target and timestamp; do not allow normal users to rewrite audit records.
8. **Operational resilience:** backups and restore drills, health/readiness checks, DB timeouts, safe retries/idempotency, error redaction, alerts and tested rollback.
9. **Supply chain and release:** pinned dependencies + lockfile, dependency audit, CI typecheck/test/build/smoke, protected main branch and required status checks.
10. **Product readiness:** keep accounting/GST limitations visible; reconcile accounting fixtures and external accountant review; do not market draft GST workpapers as statutory filing.

## 6. Mandatory validation before production cutover

- Restore a verified backup to a separate database and record table counts and debit/credit balance.
- Run unit, integration, and end-to-end tests against a staging Supabase project.
- Test at least two organisations and users, including non-member and suspended users.
- For every table, test SELECT, INSERT, UPDATE, DELETE, and parent-child isolation as: unauthenticated, authenticated tenant A, authenticated tenant B, owner, manager, staff and accountant as relevant.
- Verify the Postgres runtime role has no `BYPASSRLS`, no superuser, no schema DDL, and only required DML.
- Verify an anonymous request cannot read or mutate any tenant data.
- Verify refresh, logout, revoked sessions, expired tokens, email-confirmation and MFA flows.
- Verify database query context is transaction-local under pool reuse and concurrent users.
- Confirm production environment variables are present and secret; confirm no public service-role/secret key.
- Deploy to a protected preview/staging environment first. Production cutover requires a tested rollback plan and a commercial hosting plan.

## 7. Current release blockers

| Blocker | Status |
|---|---|
| RLS enabled on 26 public tables | Done |
| Tenant-aware policies for all 26 tables | Pending |
| Supabase Auth replaces custom sessions | Pending |
| Verified request JWT → PostgreSQL transaction context | Pending |
| `bfo_app` LOGIN + secure secret provisioning | Pending |
| RLS/tenant regression suite | Pending |
| Production DB backup + restore drill | Not verified for this live project |
| Vercel BFO project | Not created |
| Commercial Vercel plan | Current team is Hobby |
| Founder-only secure Auth bootstrap + MFA | Pending |
| Demo-data cleanup | Not performed; requires backup and explicit scope |
| Domain/DNS changes | Not performed |

## 8. Change log and safety boundaries

- Live Supabase DDL: enabled RLS on the 26 listed `public` tables.
- GitHub: created working branch `security/supabase-auth-rls` from `main`.
- No policy SQL, user deletion, demo-data cleanup, password reset, credential rotation, Vercel project creation, deployment, or DNS change was made.
- This branch is not merged into `main`.
