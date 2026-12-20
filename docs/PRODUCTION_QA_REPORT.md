# BFO — Production QA Report

*Executed 2026-12-19 on commit `7ac7177` + production-readiness changes.
Everything below was actually run; anything not run says so explicitly.*

> **Addendum (Postgres-only refactor, same day):** SQLite was removed as a
> database engine (code, schema, CI, docs). All gates re-run on PostgreSQL:
> typecheck 0 · unit 8/8 · **smoke 97/97** (adds a security-header check) ·
> build green · CI `verify`+`smoke` green against a Postgres 16 service.
> The historical SQLite rows below are kept as a record of what was executed
> before the engine was removed.

## Automated gates (executed)

| Gate | Command / method | Result |
|---|---|---|
| TypeScript | `npm run typecheck` | **PASS** — 0 errors |
| Unit tests | `npm test` (gst + rbac) | **PASS** — 8/8 |
| SQLite smoke *(historical — engine since removed)* | boot production build → seed → `npm run smoke` | **PASS** — **96/96** |
| PostgreSQL smoke | embedded PG 17/19 → seed → server on `DATABASE_URL` → `SMOKE_BASE=… smoke` | **PASS** — **96/96** |
| Production build | `npm run build` | **PASS** — 93 routes |
| Install fidelity | `npm ci` (exact CI path) | **PASS** |
| Fresh-database boot | empty DB → `npm start` → first request auto-seeds → login 200 | **PASS** (earlier segment) |
| Restore drill | logical dump → fresh DB → schema → reload → verify | **PASS** — 26 tables, 1348 rows, books balanced |
| Secret scan | git grep for key patterns | **PASS** — no committed secrets |
| Dependency audit | `npm audit` | **2 known vulns** (postcss via next) — accepted, documented (S13) |

## New QA coverage added this pass (7 checks → 96 total)

1. `GET /api/health` → 200 `{status:"ok"}`.
2. Registration with a 7-char password → **422**.
3. Six failed logins for one email → **429** (brute-force block).
4. Second synthetic organisation registers → **201**.
5. Cross-tenant invoice read by ID → **404**.
6. Cross-tenant invoice list → target invoice absent.
7. Cross-tenant customer list → empty (no leakage).

## Application flows covered by the 96-check smoke (both dialects)

Landing · login/logout · registration + 30-day trial · onboarding gate ·
dashboard · POS checkout + held cart · barcode/SKU paths · invoice create /
send / pay / partial states · duplicate invoice & SKU (409) · purchases +
duplicate bill detection · products + inventory moves · customers & suppliers ·
accounting journals + trial balance + P&L + balance sheet · GST (GSTR-1/2B,
Z-report) · expenses · accountant console · team invites + RBAC denials ·
superadmin portal (orgs, users, suspend/reactivate, trial expiry/clear) ·
plan entitlements (GO limits → 402, restore → allowed) · notifications ·
settings · audit trail · AI graceful `AI_DISABLED` · OCR sample + text parse ·
suspended workspace read/write split · cross-tenant isolation (above) ·
health (above).

## Manually verified (live Supabase project, read-only + one migration)

- RLS status of all 26 tables; role/grant inventory before & after hardening.
- Data-API roles: 182 grant rows each → **0** after `bfo_harden_data_api_roles`.
- `bfo_app`: NOLOGIN, non-super, no BYPASSRLS, 104 DML grants.
- `postgres` executes migrations (`current_user` = postgres, table owner).
- REST service health: UNHEALTHY / empty schema (no Data API serving).

## Not tested / not executable here (honest list)

| Item | Why | Status |
|---|---|---|
| Real browser E2E (camera scanner, POS hardware, print flows) | Needs a real browser + devices | NOT TESTED — manual pass in staging |
| Email verification / SMTP | No mail provider configured | NOT IMPLEMENTED |
| Cloudinary live upload | No account/credentials yet | NOT TESTED — code path reviewed; graceful fallback covered |
| OpenRouter live AI responses | No API key; graceful path tested | NOT TESTED (live) |
| Razorpay checkout/webhooks | No test credentials | NOT TESTED — design in `docs/PAYMENTS.md` |
| Heroku deploy + domain DNS | Credits not claimed; DNS untouched by instruction | BLOCKED |
| Supabase backup scheduling against the real project | Needs founder credentials/decision | BLOCKED |
| Load/performance testing | No staging environment yet | NOT TESTED |
| Restore drill against the *Supabase* project (not embedded PG) | Credentials/coordination | NOT TESTED — same procedure proven on embedded PG |

## Verdict

- **Staging readiness:** code+tests ready; environment blocked on Heroku
  credit claim (founder, ~10 min) — then deploy per `DEPLOYMENT_RUNBOOK.md`.
- **Production readiness:** **NOT YET** — requires: Supabase password reset +
  `bfo_app` password, Cloudinary setup, backups strategy (Pro recommended),
  payments test-mode verification, manual browser QA, founder go-signal.
