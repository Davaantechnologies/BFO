# BFO — Infrastructure & Architecture

*Verified against commit `7ac7177` (+ production-readiness changes), 2026-12-19.*

## System overview

```
                         gensolutions.in (DNS — deployment pending)
                                      │
                 ┌────────────────────▼─────────────────────┐
                 │  BFO Web Application (NOT YET DEPLOYED)  │
                 │  Next.js 15 · React 19 · TypeScript      │
                 │  Merchant portal + Backend API routes    │
                 │  Node.js runtime (engines: 22.x)         │
                 └───────┬───────────────────┬──────────────┘
                         │                   │
          direct pg (DATABASE_URL)    HTTPS (server-side only)
                         │                   │
        ┌────────────────▼───────┐   ┌───────▼────────────────┐
        │ Supabase PostgreSQL    │   │ OpenRouter (AI)        │
        │ bfo-production         │   │ optional — graceful    │
        │ ap-south-1 (Mumbai)    │   │ degradation without key│
        │ Free plan · 26 tables  │   └────────────────────────┘
        └────────────────────────┘   ┌────────────────────────┐
                                     │ Cloudinary (images)    │
        GitHub ── source + CI ──►    │ optional — data-URL    │
        (Actions: typecheck,        │ fallback until configured│
         unit tests, build,         └────────────────────────┘
         smoke on SQLite)
```

**Key distinction:** Supabase hosts the *database only*. It is not the application
server. GitHub stores code and runs CI; it does not host BFO. The application
itself has **no permanent hosting yet** (see `docs/DEPLOYMENT_ARCHITECTURE.md`).

## Component responsibilities

| Component | Responsibility |
|---|---|
| Next.js monolith | Frontend (merchant portal, admin portal) + all backend API routes (`src/app/api/*`) |
| `src/lib/db.ts` | Dual-dialect data layer: `DATABASE_URL` set → Postgres (`pg` pool); empty → SQLite (dev default). Async surface, transactions via `AsyncLocalStorage`, `toPostgres()` SQL translation |
| Supabase PostgreSQL | System of record for all business/financial data (26 tables, `NUMERIC` money columns) |
| Custom auth (`src/lib/auth.ts`) | Session-cookie auth (scrypt password hashes, 32-byte tokens, HTTP-only cookies) — **not** Supabase Auth |
| RBAC (`src/lib/rbac.ts`) | OWNER / MANAGER / STAFF / ACCOUNTANT permissions + superadmin Platform portal |
| OpenRouter (`src/lib/ai.ts`) | AI assistant + insights; key stays server-side; returns clean 400 `AI_DISABLED` when unset |
| Cloudinary (`src/lib/images.ts`) | Optional image CDN; until configured, images stored as capped data URLs |
| OCR (`src/lib/ocr-provider.ts`) | Optional external OCR endpoint; graceful failure when unset |
| GitHub Actions (`.github/workflows/ci.yml`) | `verify` job: npm ci → typecheck → unit tests → build. `smoke` job: production build → boot → health wait → seed → full smoke (96 checks) |

## Request data flow (typical API call)

1. Browser → `POST /api/...` with `bfo_session` cookie.
2. `assertSameOrigin()` — rejects cross-site writes (Origin/Fetch-Metadata).
3. `guard()` (`src/lib/api.ts`) — auth → org resolution (`resolveOrgId`) → RBAC
   (`can()`) → suspended-workspace read-only check (writes blocked, GET/HEAD
   allowed) → trial/plan write gate (402 `TRIAL_EXPIRED`/`PLAN_LIMIT`).
4. Business logic in `src/lib/*` → `db.prepare(...).get/all/run` (parameterised).
5. `tx()` for multi-statement atomicity (rollback on throw).
6. `writeAudit()` records privileged/business actions.

Every org-scoped query carries `org_id = ctx.orgId` — cross-tenant isolation is
enforced server-side and covered by smoke checks (two synthetic organisations).

## Environment variables (complete inventory)

| Variable | Purpose | Required |
|---|---|---|
| `DATABASE_URL` | Postgres connection string (sets dialect) | Production: yes |
| `DATABASE_PATH` | SQLite file path (dev default) | Dev: yes (`.env.local`) |
| `PG_POOL_MAX` | Pool size (default 5) | no |
| `PG_SSL_REJECT_UNAUTHORIZED` | Custom CA setups only | no |
| `BFO_DB_AUTO_MIGRATE` | Schema at boot: default ON in dev, **OFF in production** | prod: no (run `npm run db:migrate`) |
| `BFO_ALLOW_DESTRUCTIVE_SEED` | Must be `true` for `seed --force`/`reset` against Postgres | guard |
| `BFO_ALLOW_SQLITE_PRODUCTION` | Must be `true` to run production on SQLite (single-instance + volume) | SQLite prod only |
| `BFO_ENABLE_DEMO_SEED` | Auto-seed demo data in production (never for real deployments) | no |
| `BFO_SUPERADMIN_EMAILS` | Env fallback superadmin list (comma-separated) | optional |
| `NEXT_PUBLIC_SUPABASE_URL` / `_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` | Reserved; **unused by current code** (direct pg only) | no |
| `CLOUDINARY_CLOUD_NAME` / `CLOUDINARY_UPLOAD_PRESET` | Image CDN (both required to activate) | no |
| `OPENROUTER_API_KEY` / `OPENROUTER_MODEL` | AI features (graceful `AI_DISABLED` without) | no |
| `BFO_OCR_ENDPOINT` / `BFO_OCR_API_KEY` | External OCR (graceful 503 without) | no |
| `SMOKE_BASE` | Smoke target URL (tests only) | no |

`.env`, `.env.local`, `.env*.local` are git-ignored; `.env.example` is the
committed template. A repository secret scan found no committed credentials.

## Hosting requirements (for the pending deployment)

- Node.js **22.x** (pinned: `.nvmrc` = `22.13.0`, `engines.node = 22.x`, CI = 22.13.0).
- `npm ci && npm run build && npm start` — no Docker required.
- Ephemeral filesystem is acceptable **only if** `DATABASE_URL` points at
  Supabase (never SQLite on ephemeral storage).
- Outbound HTTPS to: Supabase (`db.*.supabase.co:5432/65432`), OpenRouter,
  Cloudinary, OCR endpoint.
- Health check: `GET /api/health` (no auth, no secrets, no DB access).
