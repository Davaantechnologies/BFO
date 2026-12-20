# BFO — Deployment Runbook

*Step-by-step for staging, then production. Nothing here has been executed
against live infrastructure yet — each step names who performs it.
**No DNS changes and no production deploy without the founder's go-signal.***

## 0. Prerequisites (founder — one time, ~20 minutes)

1. **Supabase DB password reset** — Dashboard → `bfo-production` → Settings →
   Database → Reset password. Store it in a password manager (never chat/git).
2. **Create the app role password** — SQL Editor:
   ```sql
   ALTER ROLE bfo_app WITH LOGIN PASSWORD '<strong unique password>';
   ```
   (Role already exists with correct grants — see SECURITY_AUDIT.)
3. **Confirm Data API is off** — Settings → Integrations → Data API →
   *Enable Data API* should be OFF. (Even if ON, table grants are revoked —
   verified — but turn it off as defence in depth.)
4. **Claim Heroku student credits** — education.github.com/pack → Heroku →
   redeem; add a card; set a **billing alert at $5/mo** (Basic = $7/mo).
5. **Cloudinary** — create account → *unsigned* preset restricted to images,
   max file size ~1 MB, folder `bfo/` → note cloud name + preset.
6. (Before real customers) **Supabase Pro** approval — $25/mo for backups + no pause.

## 1. Configuration (per environment)

Staging env vars (Heroku config vars / local `.env.local`):

```
DATABASE_URL=postgresql://bfo_app:<password>@db.bkpwjmkihciwzacxghyj.supabase.co:5432/postgres
BFO_DB_AUTO_MIGRATE=false          # production default anyway; be explicit
BFO_SUPERADMIN_EMAILS=<founder email>
CLOUDINARY_CLOUD_NAME=…            # when step 0.5 done
CLOUDINARY_UPLOAD_PRESET=…
# optional: OPENROUTER_API_KEY=…   (AI stays disabled without it)
# NEVER set: BFO_ENABLE_DEMO_SEED=true, BFO_ALLOW_DESTRUCTIVE_SEED=true
```

Local development uses the same Postgres path: put a `DATABASE_URL` in
`.env.local` (Supabase Dashboard → Connect). There is no SQLite fallback.

## 2. Database migration (each release that changes schema)

```bash
DATABASE_URL=<owner/migration credential> npm run db:migrate
# idempotent — safe to re-run; runs supabase/schema.sql in one transaction
```

## 3. Deploy (staging)

```bash
# After Heroku app creation (student credits):
git push heroku main            # or Heroku GitHub integration on main
heroku config:set <vars from §1>
heroku ps:scale web=1           # Basic dyno — always on
```

Pre-deploy checks (runbook gate):

```bash
npm ci && npm run typecheck && npm test && npm run build   # local/CI green
```

Post-deploy verification:

```bash
curl -f https://<app>.herokuapp.com/api/health            # {"status":"ok",…}
SMOKE_BASE=https://<app>.herokuapp.com npm run smoke      # 96/96 expected
```

Memory watch (first deploy): `heroku logs --tail` — watch R14/R15 errors;
if the dyno exceeds 512 MB at runtime, upgrade dyno type before proceeding.

## 4. Environment separation

| | Staging | Production |
|---|---|---|
| Data | **Synthetic/seed only** (`db:seed` allowed) | Real customers — **never** seed/reset |
| Heroku app | `bfo-staging` | `bfo-production-web` |
| Supabase | same project OK for pilot (row data is org-scoped) — prefer a **separate `bfo-staging` project** once real data exists | `bfo-production` |
| `BFO_SUPERADMIN_EMAILS` | founder test email | founder email |
| DNS | none | `gensolutions.in` → Heroku (only on go-signal) |

## 5. Rollback

1. Heroku keeps release history: `heroku releases` → `heroku rollback v<N>`
   (instant app rollback; schema is backward-compatible by policy — only
   additive/idempotent migrations).
2. Code rollback: `git revert <bad commit>` → push → CI green → redeploy.
3. Database restore (data loss events): `docs/DATABASE_OPERATIONS.md` § restore.

## 6. Incident basics

- Health: `/api/health` (uptime probe).
- Logs: `heroku logs --tail` (includes `[bfo] db error:` server-side causes —
  never shown to clients).
- DB down/paused (Free plan auto-pause): Supabase dashboard → Restore project;
  expected recovery <2 min; app retries pool automatically.
- Suspected account compromise: admin portal → suspend org/user (tested), then
  rotate DB password + env secrets.

## 7. Production go-live checklist (founder sign-off)

- [ ] All gates in `PRODUCTION_READINESS_CHECKLIST.md` PASS
- [ ] Supabase Pro active (backups) or manual weekly `pg_dump` scheduled
- [ ] Cloudinary configured (no data-URL storage for real tenants)
- [ ] Payments test-mode verified (docs/PAYMENTS.md) before charging anyone
- [ ] Manual browser QA done (scanner/POS/print)
- [ ] `gensolutions.in` DNS change approved explicitly
