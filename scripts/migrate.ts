/**
 * Apply supabase/schema.sql to the database in DATABASE_URL.
 *
 * Production deployments run this once per release with an owner/migration
 * credential (the application runtime should use the restricted bfo_app role
 * with BFO_DB_AUTO_MIGRATE=false). The schema file is idempotent:
 * CREATE TABLE IF NOT EXISTS + no-op ALTERs on already-converted columns.
 */
import fs from 'node:fs';
import path from 'node:path';
import { Client } from 'pg';

async function main() {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    console.error('[migrate] DATABASE_URL is required (set it to the migration/owner connection string).');
    process.exit(1);
  }
  const file = path.join(process.cwd(), 'supabase', 'schema.sql');
  const sql = fs.readFileSync(file, 'utf8');
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query(sql);
    await client.query('COMMIT');
    console.log('[migrate] supabase/schema.sql applied successfully.');
  } catch (e) {
    try {
      await client.query('ROLLBACK');
    } catch {
      /* connection may already be broken */
    }
    console.error('[migrate] failed:', e instanceof Error ? e.message : e);
    process.exitCode = 1;
  } finally {
    await client.end().catch(() => undefined);
  }
}

main();
