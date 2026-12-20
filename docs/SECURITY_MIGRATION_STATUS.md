# BFO — Security & Production Readiness Report

**Audit date:** 21 December 2026  
**Supabase:** `bfo-production` · `bkpwjmkihciwzacxghyj` · Mumbai · PostgreSQL 17.12  
**Git branch:** `security/supabase-auth-rls`  
**Release decision:** **NOT APPROVED FOR PRODUCTION** — RLS foundation is implemented and tested; application authentication, runtime credentials, backup/restore and deployment remain incomplete.

## Executive summary

The live database now has RLS enabled on all 26 public application tables, with 98 policies and a tenant-aware identity model. The remaining Security Advisor checks are clean. Policies are restricted to `bfo_app`, not the Supabase Data API roles. Tenant-scope tests using temporary identities verified same-tenant access, cross-tenant denial, child-row inheritance, and protection against manager self-escalation. All test identities and data were created inside transactions and rolled back.

This is a **database security foundation**, not a completed Supabase Auth cutover. BFO's current source code still uses its custom `bfo_session` cookie, password hashes and direct PostgreSQL queries. The code does not yet verify Supabase Auth JWTs or set JWT claims transaction-locally. `bfo_app` is still `NOLOGIN`. Do not deploy the app using the owner connection or assume RLS is active for the current app runtime.

## Workstream status

| Workstream | Status | Evidence |
|---|---|---|
| Enable RLS on all 26 tables | **DONE** | Live query: 26/26 enabled |
| Tenant-aware RLS policies | **DONE — database layer** | 98 policies; 26 tables covered; Security Advisor clear |
| Replace custom sessions with Supabase Auth | **PENDING** | App source still reads `bfo_session` |
| Verified JWT context on every DB transaction | **PENDING** | No application transaction-context integration yet |
| Secure `bfo_app` runtime login | **PENDING** | Role is non-superuser, no BYPASSRLS, but NOLOGIN |
| Cross-tenant and role security tests | **DB POLICY TESTS PASS** | Same-tenant, cross-tenant, child rows, self-promotion and manager role-assignment tests |
| Backup and restore verification | **PENDING** | No live-project dump/restore drill verified |

## 1. Live database changes completed

### RLS and policies

- RLS is enabled on all 26 public application tables.
- 98 RLS policies have been created.
- All application policies are targeted at `bfo_app`.
- `public.sessions` has an explicit deny-all policy for `bfo_app`; the old custom session store is not a supported target for the new runtime.
- The `anon` and `authenticated` roles still have no `USAGE` on `public` and no application-table DML grants. The Data API is not required by the direct-`pg` application architecture.
- Private helper functions live in the non-exposed `private` schema. Their EXECUTE grants are limited to `bfo_app`; their search path is fixed.
- Policies use `auth.uid()` mapped through `public.users.auth_user_id`, active memberships, tenant roles and parent-row checks. Child `invoice_items`, `purchase_items` and `journal_lines` inherit scope from their parent records.
- Manager membership changes cannot assign the `OWNER` role. Self-service profile policies cannot grant platform admin.

### Auth schema groundwork

- Added `public.users.auth_user_id` with a unique index and FK to `auth.users(id)`.
- Added `organizations.created_by_user_id`; backfilled only where exactly one active OWNER membership existed. Existing ambiguous/unowned records were not guessed.
- Added `private.bfo_bootstrap_founder(text)`. It accepts only the exact founder email after Supabase Auth email confirmation and only when no platform ADMIN already exists. It is not executable by PUBLIC.
- No Supabase Auth users have been created and no BFO user has been mapped yet.

### Verification results

| Check | Live result |
|---|---:|
| Public application tables | 26 |
| RLS enabled | 26 |
| RLS disabled | 0 |
| RLS policies | 98 |
| Security Advisor | No findings |
| Supabase Auth users | 0 |
| BFO application users | 5 |
| BFO users mapped to Supabase Auth | 0 |
| Founder profile present | 0 |
| Temporary RLS probe roles remaining | 0 |
| Temporary RLS probe users remaining | 0 |

Test cases executed inside rolled-back transactions:
- Tenant A could read and insert its own customer rows.
- Tenant A could not see, insert into, or update Tenant B's customer rows.
- Tenant A could not see or update Tenant B's invoice items or journal lines.
- A manager could not promote their own profile to platform ADMIN.
- A manager could not assign another user the OWNER role, but could invite a STAFF member.
- Probe users, probe organisations, probe rows and probe role were rolled back; post-test counts confirm none remain.

## 2. Remaining application work — blocking

1. Replace custom login/logout with Supabase Auth password login, verified user lookup, secure refresh-token rotation and revocation.
2. Map the verified Auth UUID to the BFO profile and invoke the one-time founder bootstrap after email confirmation.
3. Set verified Supabase claims transaction-locally on **every** pooled PostgreSQL transaction. Never use session-level `SET` on pooled connections.
4. Add a production runtime guard that refuses any DB role other than `bfo_app` and refuses roles with superuser or BYPASSRLS.
5. Provision `bfo_app` LOGIN only after its strong password is safely stored in the hosting provider's secret store. Do not put it in source control, chat or browser variables.
6. Disable public signups after founder bootstrap; use verified invitations. Add MFA for platform admin.
7. Add end-to-end auth refresh, revoked-session, role matrix, cross-tenant API/IDOR and connection-pool claim-leak tests.
8. Verify all existing admin and tenant routes under the new Auth identity and role model before deleting the old session table or password-hash column.

## 3. Backup, infrastructure and deployment blockers

- Supabase organisation plan is currently **Free**. Supabase's current documentation states Free projects do not receive automatic daily backups; Pro includes seven days of daily backups. A live-project manual `pg_dump` and restore drill has not been run or verified.  
  References: [Free plan backups](https://supabase.com/kb/faqs/platform/free-plan-backups) · [Database backups](https://supabase.com/docs/guides/platform/backups) · [Supabase pricing](https://supabase.com/pricing).
- Vercel team `Quanta` is on **Hobby**. The BFO Vercel project does not exist. Vercel describes Hobby as personal/non-commercial and Pro as the commercial plan.  
  References: [Vercel pricing](https://vercel.com/pricing) · [Hobby plan](https://vercel.com/docs/plans/hobby).
- A protected staging/preview deployment, production environment secrets, log/alert review and rollback drill are not complete.
- No domain or DNS changes have been made.

## 4. Data state — deliberately preserved

Existing records were not deleted or reset. The latest audit found 5 BFO users, 3 organisations, 9 memberships, 17 customers, 25 products, 41 invoices and 24 purchases. Supabase Auth has 0 users. The requested founder email is not yet present in `public.users`.

One existing organisation has no active OWNER membership, so its ownership must be explicitly reconciled before any cleanup or tenant re-assignment.

## 5. Git changes

Working branch: `security/supabase-auth-rls`.

The branch contains the migration SQL sources and this report. `main` has not been changed or merged. The report does not claim that the application Auth migration, deployment or production sign-off is complete.

## 6. Production release gate

BFO may be marked production-ready only after all of the following are true:

- Supabase Auth replaces the custom sessions throughout the app.
- The runtime runs as `bfo_app`, with no BYPASSRLS and per-transaction verified claims.
- The founder is the sole platform ADMIN, email-confirmed and protected with MFA.
- CI and staging tests pass for all tenant and role cases, including child records and pool reuse.
- A manual backup has been restored into a clean project and data integrity (including debit/credit equality) verified; automated backups are enabled.
- Vercel Pro (or another suitable commercial host) is configured with secrets, protected deployments, monitoring and a tested rollback.
- Only then may old custom sessions be retired and demo-data cleanup be performed against a verified backup.

**No customer data, existing users, organisations or finance records were deleted. No database password was changed. No Vercel deployment or DNS change was made.**
