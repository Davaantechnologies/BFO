# BFO — Security & Production Readiness Report

**Audit date:** 21 December 2026  
**Supabase project:** `bfo-production` · `bkpwjmkihciwzacxghyj` · ap-south-1 / Mumbai · PostgreSQL 17.12  
**Git branch:** `security/supabase-auth-rls`  
**Release decision: NOT APPROVED FOR PRODUCTION.** The tenant-isolation database layer is implemented and CI verification/smoke jobs pass. The app has a Supabase Auth path and transaction-scoped JWT propagation, with refresh/startup hardening committed. Production cutover remains blocked by unprovisioned Auth identities, the non-login runtime role, missing operational backup/restore evidence, and live production-like Auth/DB runtime validation.

## 1. Current checklist

| Workstream | Status | Current evidence |
|---|---|---|
| Enable RLS on all 26 tables | **DONE** | Live verification: 26/26 enabled, 0 disabled |
| Tenant-aware RLS policies | **DONE** | Live verification: 98 policies across all 26 tables, targeted to `bfo_app` |
| Replace custom sessions with Supabase Auth | **PARTIAL — cutover pending** | Branch supports Supabase Auth password login, server-side Auth user verification, logout and UUID-to-BFO profile mapping. Production startup refuses legacy custom auth. No Auth users or linked BFO profiles exist yet. |
| Verified JWT context on every DB transaction | **IMPLEMENTED IN CODE — runtime proof pending** | Each standalone query and `tx()` transaction opens a DB transaction and sets verified subject/claims with transaction-local `set_config(..., true)`. Auth identity is verified with Supabase Auth before use. Cannot test as `bfo_app` until its login credential is provisioned. |
| Secure `bfo_app` runtime login | **PARTIAL — LOGIN DISABLED** | `NOSUPERUSER`, `NOBYPASSRLS`; live role is still `NOLOGIN`. Password must be provisioned securely before enabling login and changing the host secret. |
| Cross-tenant and role-based security tests | **DB POLICY TESTS PRESENT; APP E2E PENDING** | `supabase/tests/rls_tenant_isolation.sql` exercises two tenants and child rows. Previous branch report records its rolled-back database probes as passing. Current SQL connector cannot SET ROLE to `bfo_app`; full CI/staging runtime tests have not been run in this session. |
| Backup and restore verification | **PENDING — RELEASE BLOCKER** | No production dump and clean-project restore drill has been executed or verified. |

## 2. Live database security state

The database was rechecked after the changes:

| Control | Verified result |
|---|---:|
| Public application tables | 26 |
| RLS enabled | 26 |
| RLS forced | 26 |
| RLS disabled | 0 |
| RLS policies | 98 |
| Security Advisor findings | 0 security findings |
| Supabase Auth users | 0 |
| BFO profiles linked to Auth UUID | 0 |
| Organisations without an active OWNER | 1 |

All policies are scoped to the `bfo_app` database role. The Supabase Data API roles `anon` and `authenticated` have no public-schema usage or application-table DML grants; the current app architecture talks to Postgres directly, so no broad Data API access is being opened.

RLS uses server-verified `auth.uid()` mapping through `public.users.auth_user_id`, active memberships, tenant roles and parent-row checks. The child tables `invoice_items`, `purchase_items` and `journal_lines` inherit organisation scope from their parent records, with cross-tenant relation checks on inserts/updates. Membership policies restrict role assignment and prevent users from granting themselves OWNER or platform-admin privileges.

Private RLS helpers reside in the non-exposed `private` schema, use an empty search path, and have no EXECUTE grant to PUBLIC. `bfo_app` has explicit EXECUTE. This limits the use of SECURITY DEFINER functions to the intended private policy helpers.

The Supabase project role checks show:
- `bfo_app`: `rolcanlogin=false`, `rolinherit=false`, `rolsuper=false`, `rolcreatedb=false`, `rolcreaterole=false`, `rolreplication=false`, `rolbypassrls=false`.
- `postgres`: `rolbypassrls=true` and `rolcanlogin=true`; it must never be used by the application runtime.
- `service_role`: `rolbypassrls=true`; it must never be exposed to the browser or used as the ordinary application connection.

### Performance migration

Supabase initially reported 17 unindexed foreign keys. Migration `20261221004759_bfo_fk_supporting_indexes` was successfully applied and recorded in Supabase migration history. It adds a supporting index for each reported foreign key. A fresh advisor pass no longer reports `unindexed_foreign_keys`; it reports the newly-created indexes as unused because they have not yet been exercised by production query traffic. Do not remove them solely on this immediate post-migration observation.

## 3. Application changes committed on the security branch

- Supabase Auth login verifies the access token against the Supabase Auth user endpoint before trusting its subject.
- The BFO profile is resolved using `public.users.auth_user_id`; a one-time founder bootstrap exists for the configured founder email, only after email confirmation.
- Logout calls Supabase Auth and clears the HttpOnly cookies.
- Public registration is disabled in Supabase Auth mode; onboarding is invite-only during secure rollout.
- The database layer applies verified Auth claims transaction-locally on every standalone statement and transaction, never with session-level SET on a pooled connection.
- Production startup rejects the legacy auth provider, requires Supabase URL and publishable key, rejects production auto-migration, and verifies the current DB role is exactly `bfo_app` with TLS certificate validation.
- Supabase token refresh now clears cookies only on definitive invalid-token responses, preserves them through transient Auth failures, forwards rotated cookies to the current request and response, and sets private/no-store cache headers for authenticated requests.
- Added unit tests for JWT-expiry parsing and refresh-window decisions, and included them in the package test script.

**CI evidence (GitHub Actions run 50703593270):** the final completed `verify` and `smoke` jobs both succeeded. Verified steps include `npm ci`, TypeScript check, `npm test`, database schema application, tenant RLS regression SQL, production build, application startup/health check, disposable test-data seed and smoke tests. This is CI evidence on disposable PostgreSQL 16 services, not proof of a production cutover against the live Supabase project.

## 4. Remaining release blockers and exact operator actions

### A. Complete Supabase Auth identity setup
1. Create the founder identity in Supabase Auth using the authorised founder email and complete email confirmation.
2. Sign in through the BFO Supabase Auth flow so the one-time founder mapping can link the verified Auth UUID to the BFO profile and provision platform ADMIN.
3. Confirm the Auth UUID mapping, owner permissions and admin MFA/AAL2 before enabling customer invitations.
4. Keep public signups disabled until the controlled invitation flow is ready.

No Auth user has been created by this work. No existing BFO user, organisation, membership, finance record, password hash or session row has been deleted.

### B. Enable the restricted runtime DB login safely
1. Generate a strong unique password in the hosting secret manager / secure password manager.
2. Have a database owner set that password and enable LOGIN for `bfo_app`; never place the password in Git, chat, client environment variables or logs.
3. Configure the server-side `DATABASE_URL` with the `bfo_app` username, `sslmode=require` or stronger, and set `PG_SSL_REJECT_UNAUTHORIZED=true`.
4. Run the production startup check and exercise a pool-reuse test that proves claims do not leak between users/requests.
5. Keep a separate migration-only owner credential outside the application runtime; set `BFO_DB_AUTO_MIGRATE=false`.

This has deliberately not been enabled because no secure secret-manager destination or deployed BFO runtime has been provisioned. Enabling LOGIN without a controlled password/secret rotation and without an application cutover would create a credential that cannot safely be used.

### C. Complete tenant and application tests
- CI verification and smoke jobs passed on 21 December 2026, including `npm test`, `npm run typecheck`, `npm run build`, `supabase/tests/rls_tenant_isolation.sql` on disposable PostgreSQL, and application smoke tests. Preserve these required checks on every pull request.
- Still execute production-like Auth/RLS tests against a staging Supabase project using the actual `bfo_app` login role, including session revocation, refresh-token rotation, cross-tenant IDOR, all four organisation roles, platform-admin routes and DB pool reuse.
- Add/execute route-level tests for revoked sessions, refresh-token rotation, cross-tenant IDOR, all four organisation roles, platform-admin routes and pool reuse.
- Confirm every direct database entry point goes through the request-scoped transaction context, including background jobs and scheduled/queue workers. Workers must use explicit, narrowly-scoped service identities rather than fabricating a browser JWT subject.
- Resolve the one organisation with no active OWNER through an authorised owner verification process. Do not guess ownership or attach it to the founder.

### D. Prove backups and restore
- Establish an automated backup plan with retention and off-project storage appropriate for financial data.
- Produce a pre-cutover backup and restore it into a clean isolated project.
- Verify row counts, constraints, indexes, foreign keys, RLS policies, user/org membership relationships, invoice totals and balanced journal entries after restore.
- Record restore time, recovery point and recovery time. Do not call backups complete until the restore is actually verified.

The database connector does not provide a production `pg_dump` artifact or a restore execution environment, so this drill has not been claimed as complete.

### E. Hosting, monitoring and rollout
The previous infrastructure audit found no BFO Vercel project and the available Vercel team was on Hobby. A paid commercial host plan, production secrets, protected staging, logs/alerts and rollback drill are still required. No deployment, DNS or domain change has been made.

The app also retains an in-memory rate limiter. Before multi-instance production traffic, move rate limiting to a shared server-side store or enforce an equivalent shared limit at the edge/Auth gateway. Configure MFA for platform administrators and alerting for repeated login failures, auth errors, database connection saturation and denied cross-tenant access.

## 5. Data preservation and release decision

Existing records are retained. The current Auth migration has zero Auth identities and zero profile mappings, and one existing organisation has no active OWNER. The old `sessions` table and `password_hash` column remain in place as migration compatibility data; they must not be dropped until the full Auth cutover, backup and rollback window are proven.

**Final decision: NOT PRODUCTION READY YET.** The tenant-aware database security layer is in place, JWT context plumbing and production startup guards exist in the code branch, and performance indexes have been applied. The remaining work requires secure operator-side provisioning (Auth identity, DB login secret, hosting secrets and backup environment) plus production-like staging validation. No production traffic has been switched and `main` has not been merged.


## 6. Live re-audit and production gate update — 21 December 2026

A fresh audit was run against the live project after the latest branch commits:

| Control | Latest verified state |
|---|---|
| Public app tables | 26 |
| RLS enabled | 26/26 |
| RLS forced | 26/26 |
| RLS disabled | 0 |
| RLS policies | 98, all 26 tables covered |
| Policy target role | All 98 policies target `bfo_app` |
| Tables missing a policy | 0 |
| Supabase Security Advisor | 0 security lints |
| Supabase Auth users | 0 |
| Existing BFO user profiles | 5 |
| Profiles linked to Auth UUID | 0 |
| Organisations | 3 |
| Organisations without an active OWNER | 1 |

The `bfo_app` role remains `NOLOGIN`, `NOINHERIT`, `NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, `NOREPLICATION`, and `NOBYPASSRLS`; it owns no public tables. It has table DML privileges only as filtered by its RLS policies, plus access to the private policy helpers. The production `postgres` role has `BYPASSRLS` and must not be used by the app. The Auth path is present in code, but no Auth identity has been provisioned and no existing BFO profile has been linked; therefore the Supabase Auth migration is not yet an operational cutover.

The first combined role-alteration statement was rejected because it included superuser-only attributes. A separate `ALTER ROLE bfo_app NOINHERIT` succeeded and was verified live; migration `20261221033834_bfo_app_noinherit` records it. The role remains deliberately `NOLOGIN` until a sufficiently privileged database owner provisions a strong password through an approved secret-management process. Do not work around this by using `postgres` or `service_role` as the app runtime.

The connected Supabase organisation is currently on the **Free** plan. The current Supabase backup guide states that automatic daily backups are provided on Pro, Team and Enterprise, and recommends CLI logical dumps plus off-site copies for Free projects. BFO has no verified off-site dump/restore drill recorded. This checklist item therefore remains pending and release-blocking.

The earlier completed CI run is [GitHub Actions 50703593270](https://github.com/shriramdawange/BFO---BUSINESS-FINANCE-OS-by-DAVAN-TECHNOLOGIES/actions/runs/50703593270), whose verify and smoke jobs passed. New commits now extend RLS testing, add CSRF/header checks, force RLS in the canonical schema, and add a disposable CI backup/restore rehearsal. The latest security-branch CI runs have been iterated against disposable PostgreSQL. The verify job passed on commit `dbc0f5b9ec133b81f8be55daea2a00bd4bcaedc2`; later verify jobs passed through the expanded RLS and production build stages, while the smoke suite exposed that its brute-force test had omitted the newly required same-origin header and was receiving 403 before testing rate limiting. The smoke client was corrected to send the real application origin. The latest branch head is being re-verified; do not call the updated smoke/restore job complete until GitHub reports success. Production Auth, `bfo_app` login, live database pool reuse, one organisation ownership recovery, and off-site backup restoration remain unproven.

### Release decision

**NOT PRODUCTION READY. Do not deploy or merge this branch to production yet.** The database tenant security controls and code-level Auth/JWT path are implemented and CI-tested. The remaining gates are operator-side: create and confirm the approved founder Auth identity; safely provision the restricted DB login and server secret; verify real Auth-to-profile mapping and app-level tenant/role flows; resolve the organisation with no active OWNER; and complete off-site backup plus clean restore verification. No production deployment, DNS change, or data deletion was performed during this re-audit.


## 7. Additional hardening and operations work — 21 December 2026

The following changes have been added to the same security branch and are being verified by CI:

- All 26 public app tables now use both `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY`. The force-RLS production migration is `20261221033759_bfo_force_row_level_security`; the canonical `supabase/schema.sql` now includes those settings for fresh environments.
- `bfo_app` is now explicitly `NOINHERIT` in live PostgreSQL and the canonical schema. It remains `NOLOGIN` by design until its credential and hosting secret can be provisioned together.
- Production request-origin validation no longer trusts caller-provided `Host` or `X-Forwarded-Host` headers. State-changing production requests must include a same-origin `Origin`; `BFO_APP_ORIGIN` can pin the public host behind a reverse proxy.
- JSON API responses now return `Cache-Control: no-store` and `Pragma: no-cache`. Middleware adds `nosniff`, frame denial, referrer and permissions policies, plus HSTS in production.
- Supabase Auth session issuance deletes the legacy `bfo_session` browser cookie. Historical database session rows and password hashes remain untouched for audit/rollback.
- Production startup validates that the runtime connects directly as `session_user=current_user=bfo_app` and that the role has LOGIN, NOINHERIT, NOSUPERUSER and NOBYPASSRLS.
- The RLS SQL regression now exercises child-row relation reassignment, cross-tenant product/account references, tenant deletes and manager OWNER-escalation attempts. Request-origin tests cover missing Origin, cross-origin requests, spoofed forwarded headers and reverse-proxy origin configuration.
- CI now includes a backup/restore round trip from the disposable smoke database into a clean PostgreSQL database. This proves the repo's logical dump/restore mechanics in CI only; it does not back up or restore the live Supabase project.
- Added `docs/PRODUCTION_CUTOVER_RUNBOOK.md` with the controlled Auth mapping, runtime-role provisioning, staging validation, encrypted off-site backup, restore and go-live procedures.

### Current limitations

The connected organisation remains on Supabase Free, so automated daily backups are not provided. The team must configure the documented CLI dump schedule and encrypted off-site destination or upgrade the Supabase plan with explicit budget approval. No off-site backup, live restore or recovery-time measurement has been executed.

There is still no BFO Vercel project/production secret store connected. The founder Auth identity and the four other BFO profile mappings have not been provisioned. Consequently, the real runtime DB login must remain disabled and the application must not be deployed to production.

**Latest release status: NOT PRODUCTION READY.** The production blockers are operational and cannot be made green by changing checklist text: provision the Auth identities, provision the `bfo_app` password in a secret manager and host, complete real staging RLS/Auth tests, reconcile the ownerless organisation, and prove encrypted off-site restore.


## 8. Final application hardening and latest CI state — 21 December 2026

Additional changes now committed to the security branch:

- Auth identity verification now occurs before the PostgreSQL pool connection is checked out. The verified Auth claims are still applied to the same connection only after `BEGIN`, using transaction-local `set_config(..., true)` for every standalone statement and explicit transaction. This reduces time holding a database connection during Auth verification while preserving request isolation.
- The smoke test now sends a same-origin `Origin` header on all legitimate state-changing calls, including brute-force attempts. A separate originless login probe intentionally omits the header and asserts that production rejects it with 403.
- The CI backup/restore comparison now checks row counts for the financial tables, journal debit/credit totals, zero unbalanced journal entries, RLS enabled count, FORCE RLS count and policy count after restoring into a clean database. It remains a disposable CI PostgreSQL rehearsal only—not a backup or restore of the live Supabase project.
- The production cutover runbook specifies Supabase Shared Pooler transaction mode (port 6543) for serverless/Vercel runtime connections, a separate direct connection for migrations/backups, and a conservative `PG_POOL_MAX=1` starting point. It also notes that Supabase CLI dumps do not include the managed Auth and Storage schemas/objects by default.

### Current CI state

The latest branch head at this report update is `b506a0b7dd80e3c3061d2aae6e48be157b98c307`. New GitHub Actions verify jobs are running against that commit. Earlier failures were not database-isolation bypasses: they identified a malformed SQL test delimiter (fixed) and a smoke-test request missing the Origin header now required by the production CSRF control (fixed). Treat the latest verification and smoke/restore runs as pending until GitHub reports their final successful conclusions.

### Remaining production blockers

The live Supabase project still has zero Auth users and zero linked BFO profiles. `bfo_app` remains `NOLOGIN`; no runtime credential can be safely issued until a privileged database owner and secure hosting secret store are available. The connected Supabase organisation is on Free and no encrypted off-site backup or isolated live-project restore has been performed. One organisation has no active OWNER and must be reconciled by an authorised human. A BFO hosting project and production secret store are not connected. The in-memory rate limiter still needs a shared store before multi-instance traffic.

**Release decision remains NOT PRODUCTION READY.** Do not merge or deploy until the Auth identities, restricted runtime credential, production-like staging tests, ownership reconciliation and encrypted off-site backup/restore gates are complete.
