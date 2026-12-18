# Supabase — provisioning status & cutover plan

**Status (2026-12-18): schema provisioned. App runtime still on SQLite
(deliberate — the Postgres cutover is a separate, tested follow-up).**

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
the app's live SQLite schema exactly. Timestamps use
`to_char(now() AT TIME ZONE 'UTC', …)` to keep SQLite's text format.

## What still needs to happen (before go-live)

1. **Reset the database password** in the Supabase dashboard (Settings →
   Database) — the password used at creation was one-shot and is not stored
   in this repo.
2. **App cutover SQLite → Postgres** (follow-up task):
   - add a `pg`-backed driver behind the same query surface as `src/lib/db.ts`
     (`plain()` rows, parameter binding, `tx()` helper),
   - run the seed/first-run bootstrap against Postgres,
   - set `DATABASE_URL` + `NEXT_PUBLIC_SUPABASE_URL` / keys (see `.env.example`),
   - re-run `npm run typecheck && npm run build && npm run smoke` green.
3. **Vercel deploy** (explicitly deferred by request — do not host yet):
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

Apply changes through the Supabase connector (`create_migration` with the
project ref above) — do not hand-edit the production database. Keep
`supabase/schema.sql` in sync with every `addCol()` addition in `db.ts`.
