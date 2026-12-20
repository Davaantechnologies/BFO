# Supabase — provisioning status & cutover

**Status (2026-12-18): CUTOVER COMPLETE.** The app runs on either dialect:
PostgreSQL only — `DATABASE_URL` is required in every environment (local dev
points at the same Supabase project or any Postgres; SQLite was removed before
public launch).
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
2. **Vercel deploy** (explicitly deferred by request — do not host yet):
   - env vars from `.env.example`, region closest to `ap-south-1`,
   - domain `gensolutions.in` → Vercel, plus `www` redirect.
4. **Cloudinary** (free tier): create an account + *unsigned* upload preset,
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
