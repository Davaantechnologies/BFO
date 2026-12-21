# BFO — Security Audit & Production Readiness

**Audit date:** 2026-12-21  
**Scope:** Supabase production project, database roles/grants/RLS, tenant policy tests, and current GitHub application source.  
**Decision:** NOT production-approved. Database tenant RLS has been implemented and policy-tested; the app's Supabase Auth and transaction-context integration is still pending.

## Executive summary

The live Supabase project is healthy. RLS is enabled on all 26 public application tables. 98 policies restrict access to the server runtime role `bfo_app`, and the Supabase Security Advisor currently reports no security lints. The Data API roles `anon` and `authenticated` continue to have no public schema usage or application table grants.

The app code still uses its custom `bfo_session` cookie and direct PostgreSQL. The application has not yet been changed to Supabase Auth, and the runtime role `bfo_app` remains NOLOGIN. Therefore the database policy layer is ready for the planned Auth cutover, but the application is not ready to connect as `bfo_app` yet.

## 1. Live database findings

| Check | Result |
|---|---:|
| Project | `bfo-production` |
| PostgreSQL | 17.12 |
| Public application tables | 26 |
| RLS enabled | 26 |
| RLS disabled | 0 |
| RLS policies | 98 |
| Security Advisor findings | 0 |
| `anon` public schema usage | false |
| `authenticated` public schema usage | false |
| `anon` table SELECT grant on `public.users` | false |
| `bfo_app` superuser | false |
| `bfo_app` BYPASSRLS | false |
| `bfo_app` LOGIN | false |
| Supabase Auth users | 0 |
| BFO application users | 5 |
| Auth-mapped BFO users | 0 |

The legacy `public.sessions` table remains RLS-enabled with an explicit deny-all policy for `bfo_app`. Do not reactivate it as an alternative authentication system.

## 2. RLS policy design

Private helper functions are in the non-exposed `private` schema, use a fixed empty search path, and have EXECUTE granted only to `bfo_app`. They map verified `auth.uid()` to `public.users.auth_user_id`, then check active memberships and organisation roles.

Policy coverage:
- Users: self profile and platform-admin access; self-service cannot assign platform roles.
- Organisations: member read, owner update, authenticated creator attribution for new workspaces.
- Memberships: self/team read; owners/managers can manage non-owner membership; managers cannot assign OWNER.
- Tenant-owned tables: organisation membership required; INSERT/UPDATE/DELETE constrained by table-specific roles.
- Child rows: invoice items inherit invoice access; purchase items inherit purchase access; journal lines inherit journal-entry access and require same-tenant account references.
- Audit logs: append-only at the policy layer.
- Notifications: personal rows scoped to recipient and organisation.

The policies deliberately target `bfo_app`; they do not expose direct table access to Supabase `anon` or `authenticated` roles. The application must connect as `bfo_app` after the Auth integration.

## 3. Policy regression tests completed

Temporary test roles, Auth identities and BFO rows were created inside SQL transactions and rolled back. Verified:
- Tenant A sees only its own customers, organisation and memberships.
- Tenant A cannot insert or update Tenant B customer rows.
- Tenant A cannot see or update Tenant B invoice items and journal lines.
- Manager self-promotion to platform ADMIN is rejected.
- Manager assignment of OWNER to another user is rejected.
- Manager assignment of STAFF is accepted.
- The post-test audit found zero temporary probe users and zero temporary probe roles.

These tests validate database RLS behaviour using synthetic JWT claim context. They do **not** yet validate the application's production JWT propagation or pooled connection behaviour.

## 4. Authentication migration — pending

Current repository source still uses:
- `bfo_session` custom cookie;
- password hashes in `public.users.password_hash`;
- custom `public.sessions`;
- direct `pg` SQL and app-side RBAC.

Database groundwork is present:
- `users.auth_user_id` FK to `auth.users(id)`;
- `organizations.created_by_user_id`;
- `private.bfo_bootstrap_founder(text)`, gated to the verified, email-confirmed founder address and one-time first-ADMIN condition.

Still required:
1. Implement Supabase Auth in Next.js login/logout/invite flow.
2. Validate Supabase Auth identity server-side on every request.
3. Set verified JWT claims transaction-locally for every DB query/transaction.
4. Refuse production startup unless runtime DB role is `bfo_app`, non-superuser and non-BYPASSRLS.
5. Complete founder bootstrap and require MFA.
6. Disable public signups and use controlled invitations.
7. Test refresh-token rotation, revocation, expiry, concurrent pooled queries and all RBAC paths.

Do not grant `bfo_app` LOGIN until the matching secret is stored in the hosting provider and the Auth integration is deployed to a protected staging environment.

## 5. Backups and deployment

Supabase organisation plan: Free. The Free plan has no automated daily backups. The live project's off-site dump and restore drill has not been verified. Supabase Pro currently includes daily backups stored for seven days. Sources: [Free plan backups](https://supabase.com/kb/faqs/platform/free-plan-backups), [backup docs](https://supabase.com/docs/guides/platform/backups), [pricing](https://supabase.com/pricing).

Vercel team `Quanta`: Hobby. No BFO project exists. Hobby is designated for personal/non-commercial usage; Vercel Pro is the plan for commercial applications. Sources: [Vercel pricing](https://vercel.com/pricing), [Hobby plan](https://vercel.com/docs/plans/hobby).

No BFO deployment or DNS change has been made.

## 6. Change history

Supabase migrations:
- `bfo_supabase_auth_tenant_rls_foundation`
- `bfo_explicitly_deny_legacy_sessions`
- `bfo_one_time_founder_auth_bootstrap`

Git branch: `security/supabase-auth-rls`. Migration files and the current status report are committed there. `main` remains unchanged.

## 7. Release blockers

- Supabase Auth is not wired into the app.
- JWT claims are not yet propagated into every PostgreSQL transaction.
- `bfo_app` remains NOLOGIN; no runtime DB secret is deployed.
- No BFO Vercel project or commercial hosting plan.
- No verified manual backup/restore drill or daily automated backups.
- No mapped founder Auth identity; currently 0 Auth users and 5 existing BFO app users.
- Public signup disablement and MFA configuration are not verified.
- No production E2E test with real Auth users and live pool reuse.

**No users, organisations or finance records were deleted. No database passwords or API secrets were changed.**
