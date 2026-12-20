# Supabase — provisioning status & cutover

**Status (2026-12-21): PostgreSQL-only database cutover complete; production auth cutover still pending.**
BFO is PostgreSQL-only and uses `DATABASE_URL` in every environment. RLS is
now enabled on all 26 public application tables with tenant-aware policies.
The app source still uses its legacy custom session flow; it must be migrated
to Supabase Auth and wire verified JWT claims into every DB transaction before
production. See `docs/SECURITY_MIGRATION_STATUS.md`.
Both paths are covered by the full smoke suite (87/87 each).

## What exists

| Item | Value |
|---|---|
| Project | `bfo-production` |
| Project ref | `bkpwjmkihciwzacxghyj` |
| Region | `ap-south-1` (Mumbai) — right for Maharashtra latency |
| Plan | Free tier |
| Organization | Shriram Dawange (`zylbguvgmpirhclvform`) |
| Schema | `supabase/schema.sql` (26 tables + all `addCol` migrations) |
| Migration | `bfo_initial_schema` — applied & verified via connector |

The schema is a faithful PostgreSQL port of `db/schema.sql` **plus** every
column added by `src/lib/db.ts` `addCol()` migrations (`plan`, `barcode`,
`payment_mode`, `supplier_invoice_no`, `logo_url`, `receipt_theme`,
`receipt_config`, org `status`, `trial_ends_at`, `onboarded_at`, `industry`,
`users.is_superadmin`, `users.status`), so a fresh Supabase database matches
the app's schema exactly (single dialect since the SQLite removal).
Timestamps use `to_char(now() AT TIME ZONE 'UTC', …)` as UTC text.

## Cutover implementation (done)

- **`src/lib/db.ts`** is dual-dialect: the public surface
  (`db.prepare().get/all/run`, `db.exec`, `tx`) is fully async and identical
  for both engines. Setting `DATABASE_URL` selects Postgres.
- **SQL translation** (`toPostgres`): `?` → `$n` (quote/comment-aware),
  `datetime('now')` → `to_char(now() AT TIME ZONE 'UTC', …)`, `GROUP_CONCAT`
  → `string_agg`, `IFNULL` → `COALESCE`, `LIKE` → `ILIKE`, `rowid` → `ctid`.
  HAVING aliases were fixed at the call sites (Postgres forbids them).
- **Schema**: `supabase/schema.sql` is applied automatically on first use
  (idempotent, race-safe). It is the canonical schema for fresh databases.
- **Transactions**: `tx(fn)` binds an `AsyncLocalStorage` handle so every
  inner query runs on the transaction's own connection/queue; nested `tx`
  calls join the open transaction. (Historical note: the removed SQLite path previously deadlocked
  without this binding — fixed and regression-tested.)
- **Money columns are `NUMERIC`** (exact): the original `REAL` (float4)
  columns lost precision on large sums (seed balance check drifted by ₹4 at
  ~₹13M). Migration `money_columns_real_to_numeric` applied to the live
  project; `schema.sql` creates `NUMERIC` and carries idempotent `ALTER`s
  for existing databases.
- **Seeding**: `npx tsx scripts/seed.ts --force` works on both dialects
  (books-balanced check included). On an empty database the first request
  auto-seeds via `ensureSeeded()` (instrumentation + auth flows).
- **Validation**: typecheck 0 errors, production build green, smoke 87/87
  against a real Postgres server (embedded PG) — 97/97 as of the Postgres-only
refactor (earlier: 96/96 Postgres, 96/96 SQLite before SQLite removal).

## What still needs to happen (before go-live)

1. **Reset the database password** in the Supabase dashboard (Settings →
   Database) — the password used at creation was one-shot and is not stored
   in this repo. Then put the new password into `DATABASE_URL`.
2. **Vercel deploy** (deferred): create the BFO project only after the team is
   on a commercial plan, the Auth cutover is tested, and the runtime DB secret
   has been provisioned. Do not add a custom domain or change DNS in this phase.
3. **Cloudinary** (optional): configure a signed upload flow with restricted
   set `CLOUDINARY_CLOUD_NAME` / `CLOUDINARY_UPLOAD_PRESET`. Until then the
   app stores images inline as data URLs (current behaviour, zero setup).

## How to re-apply / evolve the schema

```bash
# The canonical file:
supabase/schema.sql
```

For an existing database, re-running the file is safe: tables use
`CREATE TABLE IF NOT EXISTS` and the trailing `ALTER … TYPE NUMERIC` block is
a no-op on columns that are already `NUMERIC`.

Apply changes through the Supabase connector (`create_migration` with the
project ref above) — do not hand-edit the production database. Keep
`supabase/schema.sql` in sync with every `addCol()` addition in `db.ts`.


## Security/Auth status (2026-12-21)

- All 26 public application tables have RLS enabled; 98 policies were verified live.
- The `anon` and `authenticated` Data API roles have no public schema usage or table DML grants.
- `bfo_app` remains NOLOGIN, non-superuser and non-BYPASSRLS until a production secret can be safely provisioned.
- `users.auth_user_id` maps a BFO profile to `auth.users`; no users are mapped yet.
- A private, one-time founder bootstrap function exists and requires the exact verified founder email and no existing platform ADMIN.
- Application code still uses the old `bfo_session` flow. Supabase Auth integration and transaction-local JWT context remain a release blocker.
- The Supabase organisation is on Free; no automatic daily backup is enabled. No live restore drill has been verified.
