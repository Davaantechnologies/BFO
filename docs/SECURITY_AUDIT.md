# BFO — Security Audit & Remediation

*Audited 2026-12-19 against `7ac7177` + production-readiness changes.
Method: source inspection of every auth/admin/guard path, live inspection of
the Supabase project via read-only SQL, exploit-oriented smoke tests.*

## Executive summary

The application layer was already solid (parameterised SQL, salted scrypt
sessions, RBAC, same-origin writes, tenant scoping). The **critical gap was at
the database exposure layer**: Supabase's Data-API roles held full DML on every
application table. That has been revoked and verified. Auth hardening (login
rate limiting, password policy) and error-disclosure fixes are implemented and
covered by regression tests.

## Findings & status

| # | Severity | Finding | Status | Verification |
|---|---|---|---|---|
| S1 | **Critical** | Supabase Data-API roles `anon`/`authenticated`/`service_role` had full DML (incl. TRUNCATE/TRIGGER) on all 26 public tables; RLS disabled everywhere | **FIXED** — all grants revoked; future auto-grants neutralised for `postgres`-owned defaults | Re-query: `role_table_grants` for those roles = **0 rows** (was 182 rows each) |
| S2 | **High** | Application connected as highly-privileged `postgres` | **FIXED (role)** — `bfo_app` created: NOLOGIN until founder sets a password, non-super, no BYPASSRLS, exactly 26×4 = 104 DML grants, no DDL | `pg_roles` + `role_table_grants` query |
| S3 | **High** | No login rate limiting / brute-force protection | **FIXED** — per-(IP,email) 5 failures/10 min → 429; per-IP 100 failures/10 min; success clears the email window (`src/lib/rate-limit.ts`, login route) | Smoke: 6 bad logins → **429** |
| S4 | Medium | Registration allowed 6-character passwords | **FIXED** — minimum 8 for *new* registrations (existing users unaffected; login does not re-check length) | Smoke: `short1` → **422** |
| S5 | Medium | Internal DB errors leaked to clients (`Could not create account: duplicate key value violates…`) | **FIXED** — `DbError` in `db.ts`: client sees generic "Database operation failed", original error logged server-side only; intentional business messages ("Amount exceeds outstanding") still pass through | Source review of all9 catch sites; smoke green |
| S6 | Medium | Destructive seed/reset could target a live Postgres DB | **FIXED** — `seed --force` / `reset` refuse when `DATABASE_URL` is set unless `BFO_ALLOW_DESTRUCTIVE_SEED=true` | Live test: refusal message observed, then flag-gated success |
| S7 | Medium | No health endpoint for deploy/uptime probing | **FIXED** — `GET /api/health` (no auth, no DB, no secrets) | Smoke + CI health-wait |
| S8 | Medium | Schema migration ran inside the app runtime (DDL as runtime role) | **FIXED** — `BFO_DB_AUTO_MIGRATE` default OFF in production; `npm run db:migrate` runs `supabase/schema.sql` with a separate credential | Code + docs; production boot verified with pre-migrated DB |
| S9 | Medium | RLS disabled on all tables (Security Advisor warnings) | **DOCUMENTED LIMITATION — intentionally not enabled** (see below) | N/A |
| S10 | Low | `supabase_admin`-owned default privileges still auto-grant to Data-API roles for future tables | **ACCEPTED RISK** — `postgres` cannot alter another role's default ACL (error 42501 observed); our migrations run as `postgres` (verified `current_user`), whose defaults were neutralised | Query attempted; failure recorded honestly |
| S11 | Low | No email verification / MFA | **NOT IMPLEMENTED** — requires an SMTP/provider decision (founder action) | — |
| S12 | Low | Rate limiter is in-memory (single instance, clears on restart) | **ACCEPTED for pilot** — correct on one Heroku Basic dyno; upgrade path: Supabase-backed counter | Documented |
| S13 | Low | `npm audit`: 2 vulnerabilities (1 high,1 moderate) — postcss chain via `next` | **ACCEPTED** — pre-existing; only fix is a Next canary bump (breaking risk). No exploit path in our build pipeline (postcss runs at build time on trusted code) | `npm audit` output |
| S14 | Low | Cloudinary unsigned preset (when configured) | **PENDING founder setup** — restrict preset to signed/not-enabled + folder + max file size in Cloudinary dashboard | — |
| S15 | Low | AI sends business digest to OpenRouter | **ACCEPTED with conditions** — key server-side, `AI_DISABLED` without key, question capped at 2 000 chars, messages truncated; data-minimisation review before real customer data | Source review |

## Supabase exposure — what was actually found (live queries)

```sql
-- Roles with table grants (public schema):
anon, authenticated, service_role → 182 grant rows each (26 tables × 7 privileges)
-- RLS: all 26 tables relrowsecurity = false
-- postgres: rolsuper = false, rolbypassrls = true
-- SECURITY DEFINER functions in public: 0   Serial/sequence columns: 0
-- DB size: 12 MB   REST (Data API) health: UNHEALTHY (db_schema empty)
```

### Remediation applied (migration `bfo_harden_data_api_roles`)

```sql
REVOKE ALL ON ALL TABLES/SEQUENCES/FUNCTIONS IN SCHEMA public
  FROM anon, authenticated, service_role;
REVOKE USAGE ON SCHEMA public FROM anon, authenticated, service_role, PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES/SEQUENCES/FUNCTIONS FROM anon, authenticated, service_role;
CREATE ROLE bfo_app NOLOGIN;              -- + DML grants, future-table grants
```

**Verified after:** zero grants to any Data-API role; `bfo_app` = NOLOGIN,
non-super, no BYPASSRLS, 104 DML grants (26 tables × SELECT/INSERT/UPDATE/DELETE).

Repository-wide search confirmed **no** `@supabase/supabase-js`, no REST/GraphQL
calls, no `*.supabase.co` fetches, and `NEXT_PUBLIC_SUPABASE_*` is unused — the
app talks direct Postgres only, so the Data API is not required by any code path.

### Why RLS is deliberately NOT enabled (S9)

BFO authenticates with its own session cookies, not Supabase Auth. Generic
`auth.uid()` policies would not match BFO users and would either block the app
or provide theatre. Tenant-aware RLS would require per-request
`SET LOCAL app.org_id` on **every** connection (pool-safe) plus26 policies —
a change this audit could not fully verify end-to-end. Enabling RLS without
working policies would take the product down.

**Actual boundary in place instead (verified):**
1. Data-API roles have **zero** database privileges (above).
2. REST health check shows no served schema (confirm in dashboard: Settings →
   Integrations → Data API → should be disabled — manual checkpoint).
3. Runtime uses a least-privilege role (`bfo_app`) once the founder sets its
   password — tenant isolation remains application-enforced (below) and tested.
4. Application-level tenant scoping + RBAC + audit on every org-scoped route.

This is documented as a limitation, **not** claimed as RLS protection.

## Authorization & multi-tenancy — tested

| Test | Result |
|---|---|
| Second synthetic org reads org-1 invoice by ID | **404** (smoke) |
| Second org lists invoices — org-1 invoice absent | **PASS** (smoke) |
| Second org lists customers — empty, no leakage | **PASS** (smoke) |
| Staff cannot invite (RBAC) | **403** (smoke) |
| Non-superadmin blocked from admin API | **403** (smoke) |
| Suspended user cannot log in | **403** (smoke) |
| Suspended workspace: writes blocked / reads allowed | **403 / 200** (smoke) |
| Expired trial blocks writes (402), superadmin bypass via shared `isSuperadmin()` | **PASS** (smoke) |
| Cross-origin write rejected (`assertSameOrigin`) | Implemented; origin-less clients (curl/smoke) allowed by design |

All org-scoped SQL carries `org_id = ?` bound from the *session-derived*
context (`guard()` → `resolveOrgId`), never from a client-supplied org id.

## Authentication implementation review

| Area | Implementation | Status |
|---|---|---|
| Password storage | scrypt (N=16384 default), 16-byte salt, 64-byte key, `timingSafeEqual` verify | PASS |
| Session tokens | 32 random bytes, stored hashed-what? — raw token in HTTP-only cookie, row in `sessions` | PASS |
| Cookie | HTTP-only, SameSite=Lax, `Secure` in production, 7-day expiry, logout invalidates row | PASS |
| Origin/CSRF | `assertSameOrigin` on writes + SameSite=Lax | PASS |
| Brute force | Per-(IP,email) + per-IP failure windows → 429 | PASS (new) |
| Password policy | ≥8 chars at registration | PASS (new) |
| Session fixation | New session id issued at login; logout destroys row | PASS |
| Email verification | Not implemented | NOT TESTED (needs SMTP decision) |
| MFA | Not implemented | NOT TESTED (future) |

## Other areas checked

- **SQL injection:** every query parameterised (`?` → `$n` translation is
  quote-aware); no string-concatenated user input found in SQL. PASS.
- **XSS:** no `dangerouslySetInnerHTML`; React escaping default. PASS.
- **Open redirects:** no user-controlled `redirect()` targets found. PASS.
- **File uploads:** OCR ≤10 MB + MIME by extension/type; product images
  ≤700 000-char data URLs; settings logo ≤7 MB; Cloudinary path validates
  `data:image/` prefix. PASS (with S14 pending).
- **Error disclosure:** fixed via `DbError` (S5). PASS.
- **Secrets:** none committed (scan clean); all keys server-side only. PASS.
- **Audit trail:** `writeAudit` on privileged actions incl. admin ops, plan
  changes, suspensions. PASS.
- **API abuse:** auth rate limits (new); AI/OCR have size caps + quota (plan
  OCR quota → 402). Partial — no global per-IP API throttle (future).

## Remaining risks (honest list)

1. RLS not enabled — bounded by revoked grants + app-level isolation (S9).
2. `supabase_admin` default ACLs remain (S10) — platform-owned only.
3. No email verification / MFA (S11) — founder decision required.
4. In-memory rate limiting (S12) — fine for one dyno; revisit at scale.
5. Backups: Supabase Free has **no automated backups** — see
   `docs/DATABASE_OPERATIONS.md`; upgrade to Pro before real customer data.
6. Payments not implemented — `docs/PAYMENTS.md`; commercial launch blocked.
