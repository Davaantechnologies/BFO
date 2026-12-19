# BFO — Database Operations

*Verified2026-12-19. Dialects: PostgreSQL (production) · SQLite (development).*

## Engines & connectivity

| | PostgreSQL (production) | SQLite (development) |
|---|---|---|
| Selected by | `DATABASE_URL` set | `DATABASE_URL` empty |
| Access | `pg` pool, `PG_POOL_MAX` (default 5), `connectionTimeoutMillis` 15s, `sslmode` honoured | Single serial queue on one `DatabaseSync` handle (WAL, FK on, busy_timeout 5s) |
| Schema | `supabase/schema.sql` — applied by `npm run db:migrate` (prod) or at boot (dev only) | `db/schema.sql` + idempotent `addCol` migrations at boot |
| Transactions | `tx(fn)` — `AsyncLocalStorage` pins the tx connection; nested `tx` joins the open tx; rollback on throw | Same API — tx holds the serial queue for the body |
| Money | `NUMERIC` (exact; `REAL`/float4 caused a ₹4 drift at ~₹13M and was migrated — `money_columns_real_to_numeric`) | `REAL` (float64, sufficient at dev scale) |
| SQL dialect | `toPostgres()` translates `?`→`$n`, `datetime('now')`, `datetime(col)`, `GROUP_CONCAT`, `IFNULL`, `LIKE`→`ILIKE`, `rowid`→`ctid` | native |

Production SQLite is guarded: in `NODE_ENV=production` it requires
`DATABASE_PATH` **and** `BFO_ALLOW_SQLITE_PRODUCTION=true` (single instance +
persistent volume only). A normal deploy uses Postgres.

## Migration process (production)

1. Migrations are **idempotent**: `CREATE TABLE IF NOT EXISTS`, trailing
   `ALTER … TYPE NUMERIC` no-ops on converted columns, `addCol`-equivalents in SQL.
2. Per release: `DATABASE_URL=<owner/migration credential> npm run db:migrate`
   (runs `supabase/schema.sql` in one transaction — `scripts/migrate.ts`).
3. The **runtime** does not migrate in production (`BFO_DB_AUTO_MIGRATE` default
   OFF) and should connect as `bfo_app` (DML only — no DDL possible).
4. Concurrent startup: safe — schema application is once-per-process and
   race-tolerant (`42707`/`23505` ignored); migrations run before app traffic.
5. Never run `db:seed --force` / `db:reset` against a real database: both now
   **refuse** when `DATABASE_URL` is set unless `BFO_ALLOW_DESTRUCTIVE_SEED=true`.

## Integrity (verified by tests)

- 31 `REFERENCES` foreign keys + 9 `UNIQUE` constraints in the PG schema.
- Double-entry invariant enforced at seed time (books must balance) and in
  `postJournal` (`Journal not balanced` business error).
- Smoke (96 checks, both dialects): CRUD, duplicate detection (SKU/bill → 409),
  inventory moves, payments, RBAC, cross-tenant isolation.
- Restore drill (2026-12-19): full logical dump → fresh database → schema →
  reload → **26 tables /1348 rows / books balanced** (Dr = Cr = 13,383,906).

## Backups & recovery (Supabase Free — read this)

**Supabase Free includes NO automated backups and pauses projects after ~7 days
of inactivity.** Do not store real customer data on Free without a backup plan.

### Target strategy (post-upgrade to Pro, $25/mo — recommended before launch)

| Item | Target |
|---|---|
| Backup | Supabase daily automated backups (Pro), + weekly `pg_dump` artefact |
| Retention |7 days (Pro PITR base) +4 weekly dumps in object storage |
| Encryption | In-transit TLS; at rest — Supabase default; dump artefacts stored private |
| RPO | ≤24 h (Pro) — ≤7 days only if staying on Free with weekly dumps |
| RTO | ≤1 h for restore-from-dump of a ≤500 MB database |

### Until Pro is approved (Free plan — manual but real)

```bash
# Weekly (cron / GitHub Action with a secret connection string):
pg_dump "$DATABASE_URL" -Fc -f "bfo-$(date +%F).dump"
# Store the .dump OFF the platform (private object storage / encrypted local).
```

### Restore procedure (tested semantics)

```bash
createdb bfo_restore
psql -d bfo_restore -f supabase/schema.sql   # or: npm run db:migrate with RESTORE URL
pg_restore -d bfo_restore --disable-triggers bfo-YYYY-MM-DD.dump
# verify: row counts per table + SELECT SUM(debit), SUM(credit) FROM journal_lines (must be equal)
```

A full drill of this flow (logical dump → fresh DB → schema → reload → verify)
was executed successfully on 2026-12-19 (26 tables, 1348 rows, books balanced).
**Still outstanding:** scheduling the weekly dump + a documented restore drill
against the *Supabase* project (needs founder credentials — see runbook).

## Connection credentials

- Runtime: restricted role `bfo_app` (created, NOLOGIN until password set).
  Founder step: `ALTER ROLE bfo_app WITH LOGIN PASSWORD '<strong unique password>';`
  then put the matching `postgresql://bfo_app:<password>@db.<ref>.supabase.co:5432/postgres`
  into the hosting provider's env (never in git).
- Migration: existing `postgres` credential, used only by `npm run db:migrate`.
- The database password used at project creation must be **reset** in the
  Supabase dashboard first (it was one-shot and is not stored anywhere).

## Timezone & timestamps

- All timestamps stored as UTC text: `datetime('now')` →
  `to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI:SS')` on PG.
- App-written timestamps use `toISOString()` (ISO-8601 `…Z`); comparisons
  normalise both sides (`datetime(col)` shim added in `toPostgres`).
