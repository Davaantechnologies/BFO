# BFO — Production Readiness Checklist

*Assessed 2026-12-19. Classification rules: PASS = implemented **and** verified
by a performed test; BLOCKED = awaiting founder action/credentials; NOT TESTED =
not executable in this environment. Nothing untested is marked PASS.*

## Readiness gates

| Gate | Status | Evidence / reason |
|---|---|---|
| TypeScript compilation | **PASS** | `npm run typecheck` → 0 errors |
| Unit tests | **PASS** | `npm test` → 8/8 (GST + RBAC) |
| Database-engine coverage | **PASS** | SQLite removed pre-launch (ephemeral-host data-loss risk); Postgres-only: smoke **97/97** on PG, CI runs a Postgres 16 service for every gate |
| PostgreSQL smoke | **PASS** | **96/96** against production build on PG (embedded, `DATABASE_URL`) |
| Production build | **PASS** | `npm run build` → 93 routes; `npm ci` green |
| Auth security (rate limit, password policy, sessions, origin) | **PASS** | 429 on brute force, 422 short password, httpOnly/SameSite/Secure, scrypt — all smoke-tested; residual future work: email verification, MFA (documented) |
| Tenant isolation (≥2 synthetic orgs, ID tampering) | **PASS** | Cross-org read 404, list exclusion, customer leakage empty (new smoke checks) + prior isolation checks |
| Super Admin authorization | **PASS** | Platform portal blocked for non-superadmins, superadmin bypass, suspend lifecycle — smoke |
| Database security (least privilege, exposure) | **PASS** | Data-API roles revoked (182→0 grant rows, verified live), `bfo_app` DML-only role, PUBLIC schema usage revoked, no secrets committed. *RLS deliberately off — bounded + documented (SECURITY_AUDIT S9), not claimed as protection* |
| Secrets management | **PASS** | `.env*` ignored, scan clean, all keys server-side, no secrets in chat/commits |
| Error disclosure / information leaks | **PASS** | `DbError` generic messages; business messages intentional; no stack traces to clients |
| Destructive-operations guards | **PASS** | seed/reset refuse Postgres without flag (live-tested), prod seed guard, `dev/reset` 404 in prod |
| Health check endpoint | **PASS** | `GET /api/health` live-tested + wired into CI health-wait |
| CI alignment (Node version, smoke job) | **PASS** | CI runs typecheck→unit→migrate→build→smoke on Node 22.13.0 **against a Postgres service**; `engines`/`.nvmrc` pinned; `npm ci` verified |
| File storage configuration (Cloudinary) | **BLOCKED** | Needs founder's Cloudinary account (unsigned preset + cloud name). Fallback (data-URL) safe for dev, not for production tenants |
| Backup & recovery | **NOT TESTED** | Strategy documented (DATABASE_OPERATIONS); restore drill passed on embedded PG, but **no scheduled backup exists** against the Supabase project — Free plan has none. Blocks production |
| Staging deployment | **BLOCKED** | Heroku student credits must be claimed (founder, ~10 min, card on file). Code/runbook ready |
| Subscription payments | **BLOCKED** | Razorpay test-mode credentials needed; design in PAYMENTS.md. No live payments attempted |
| Production deployment | **BLOCKED** | Follows from the blocked gates above + founder go-signal |
| E2E QA (manual browser/scanner/POS) | **NOT TESTED** | No browser device environment here — required in staging before launch |
| Live AI / Cloudinary / OCR integration tests | **NOT TESTED** | No credentials; graceful-degradation paths ARE tested (`AI_DISABLED`, OCR sample, data-URL) |

**Result: staging deployable once Heroku credits are claimed (BLOCKED → PASS by
founder action). Commercial production is NOT ready — payments, backups, and
Cloudinary must clear first.**

## Manual founder steps (exact)

1. Supabase → reset DB password (one-time) → put it in a password manager.
2. SQL Editor → `ALTER ROLE bfo_app WITH LOGIN PASSWORD '<strong unique password>';`
3. Supabase → Settings → Integrations → confirm **Data API disabled**.
4. Claim Heroku student credits + billing alert ($5) → create `bfo-staging` →
   set config vars (runbook §1) → `git push heroku main` → runbook §3 checks.
5. Create restricted Cloudinary preset → set the two env vars.
6. Before real customer data: approve Supabase Pro ($25/mo) for backups/no-pause,
   or schedule the weekly `pg_dump` from DATABASE_OPERATIONS.
7. Payments: obtain Razorpay **test-mode** keys → implement per PAYMENTS.md →
   verify webhook signature + order-id match before any live key.
8. Give explicit go-signal for: DNS change, production deploy.

## Change log (this readiness pass)

- Security: login/register rate limiting, password ≥8, `DbError` disclosure fix,
  destructive-seed guard, Supabase Data-API revocation + `bfo_app` role.
- Reliability: `/api/health`, CI smoke job, Node pinning (engines/.nvmrc/CI),
  `npm run db:migrate`, `BFO_DB_AUTO_MIGRATE` production default off.
- QA: 7 new smoke checks (96 total), both dialects re-verified, restore drill.
- Docs: infrastructure, security audit, database operations, deployment
  architecture, runbook, QA report, this checklist; PAYMENTS.md exists from
  earlier pass.
