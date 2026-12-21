import fs from 'node:fs';
import path from 'node:path';
import { Pool, types as pgTypes, type PoolClient } from 'pg';
import { AsyncLocalStorage } from 'node:async_hooks';
import { getRequestJwtClaims } from './supabase-auth';

/**
 * Data layer — PostgreSQL only (Supabase).
 *
 * SQLite support was removed before public launch: hosts like Heroku use an
 * ephemeral filesystem, so a SQLite file would be silently wiped on restart.
 * The app now requires `DATABASE_URL` in every environment (local development
 * points at the same Supabase project or any Postgres).
 *
 * Schema is the idempotent `supabase/schema.sql`, ensured once per process on
 * first use in development (production runs `npm run db:migrate` instead —
 * see BFO_DB_AUTO_MIGRATE). SQL is written in the project's historical
 * SQLite-flavoured style and translated on the fly: `?` placeholders → `$n`,
 * plus small shims (`datetime('now')`, GROUP_CONCAT, IFNULL, LIKE → ILIKE).
 *
 * The public surface (`db.prepare().get/all/run`, `db.exec`, `tx`) is fully
 * async — call sites `await` uniformly.
 */

// COUNT(*) / SUM(int) arrive as strings over the wire — parse as numbers.
pgTypes.setTypeParser(20, (v) => parseInt(v, 10));
pgTypes.setTypeParser(1700, (v) => parseFloat(v));

const pgUrl = process.env.DATABASE_URL?.trim() || '';

// ---------------------------------------------------------------------------
// Shared public types
// ---------------------------------------------------------------------------

export type RunResult = { changes: number; lastInsertRowid: number };

/**
 * Driver-level database failure. The message shown to clients is generic so
 * constraint names, column names and connection details never leak through
 * API error responses; the original error is logged server-side only.
 */
export class DbError extends Error {
  constructor(cause: unknown) {
    super('Database operation failed');
    this.name = 'DbError';
    console.error('[bfo] db error:', cause);
  }
}

const dbErr = (e: unknown): DbError => (e instanceof DbError ? e : new DbError(e));

export interface Statement {
  get(...args: unknown[]): Promise<any>;
  all(...args: unknown[]): Promise<any[]>;
  run(...args: unknown[]): Promise<RunResult>;
}

export interface Db {
  prepare(sql: string): Statement;
  exec(sql: string): Promise<void>;
}

// ---------------------------------------------------------------------------
// Transaction context: inside tx(), every query routes to the tx-bound handle
// ---------------------------------------------------------------------------

type TxHandle = {
  query(sql: string, args: unknown[], kind: 'get' | 'all' | 'run'): Promise<any>;
  exec(sql: string): Promise<void>;
};

const txStore = new AsyncLocalStorage<TxHandle>();

// ---------------------------------------------------------------------------
// Postgres connection (Supabase / any PG)
// ---------------------------------------------------------------------------

/**
 * Supabase's managed Postgres/pooler root CA must be supplied explicitly in
 * serverless runtimes. The value is stored in Vercel as an encrypted PEM env
 * var, never committed to the repository. Accept both real newlines and
 * escaped \\n sequences so dashboard pasting remains reliable.
 */
function configuredSslCa(): string | undefined {
  const value = process.env.PG_SSL_CA_CERT?.trim();
  if (!value) return undefined;
  return value
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\r\n/g, '\n');
}

function sslFromUrl(url: string): { rejectUnauthorized: boolean; ca?: string } | undefined {
  const m = /[?&]sslmode=([a-z]+)/i.exec(url);
  if (!m) return undefined;
  const mode = m[1].toLowerCase();
  if (mode === 'disable' || mode === 'allow' || mode === 'prefer') return undefined;

  // With an explicit CA, Node verifies the presented chain and the pooler
  // hostname while rejectUnauthorized remains true. Never disable verification.
  const ca = configuredSslCa();
  return {
    ...(ca ? { ca } : {}),
    rejectUnauthorized: process.env.PG_SSL_REJECT_UNAUTHORIZED !== 'false',
  };
}

/**
 * node-postgres replaces the supplied ssl object when SSL-related query
 * parameters (including sslmode) remain in connectionString. Strip those
 * parameters only after validating the original URL's TLS mode, then provide
 * the CA and strict verification through the dedicated ssl option.
 */
function connectionStringWithoutSslOptions(url: string): string {
  const parsed = new URL(url);
  for (const key of ['sslmode', 'sslcert', 'sslkey', 'sslrootcert']) {
    parsed.searchParams.delete(key);
  }
  return parsed.toString();
}

const pgPool: Pool | null = pgUrl
  ? new Pool({
      connectionString: connectionStringWithoutSslOptions(pgUrl),
      max: Number(process.env.PG_POOL_MAX || 5),
      connectionTimeoutMillis: 15_000,
      idleTimeoutMillis: 30_000,
      ssl: sslFromUrl(pgUrl),
    })
  : null;

/** Fail fast with an actionable message when DATABASE_URL is missing. */
function requirePool(): Pool {
  if (!pgPool) {
    throw new Error(
      'DATABASE_URL is not set — BFO requires Supabase PostgreSQL in every environment. ' +
        'Copy .env.example to .env.local and set DATABASE_URL (Dashboard → Connect → URI).',
    );
  }
  return pgPool;
}

let pgSchemaPromise: Promise<void> | null = null;

/**
 * Schema application at runtime. Default: ON in development, OFF in
 * production — production releases run `npm run db:migrate` with an owner
 * credential instead of letting the app runtime (restricted bfo_app role)
 * execute DDL. Set BFO_DB_AUTO_MIGRATE=true/false to override explicitly.
 */
function autoMigrateEnabled(): boolean {
  const v = process.env.BFO_DB_AUTO_MIGRATE?.trim();
  if (v === 'true') return true;
  if (v === 'false') return false;
  return process.env.NODE_ENV !== 'production';
}

/** Apply supabase/schema.sql once per process (fully idempotent). */
function ensurePgSchema(): Promise<void> {
  if (!autoMigrateEnabled()) return Promise.resolve();
  if (!pgSchemaPromise) {
    pgSchemaPromise = (async () => {
      const file = path.join(process.cwd(), 'supabase', 'schema.sql');
      if (!fs.existsSync(file)) return; // schema managed externally
      const sql = fs.readFileSync(file, 'utf8');
      try {
        await requirePool().query(sql);
      } catch (e) {
        const code = (e as { code?: string }).code;
        // Concurrent cold-starts racing on CREATE IF NOT EXISTS are harmless.
        if (code === '42P07' || code === '23505') return;
        pgSchemaPromise = null;
        throw e;
      }
    })().catch((e) => {
      pgSchemaPromise = null;
      throw e;
    });
  }
  return pgSchemaPromise;
}

/**
 * Translate one SQLite-flavoured statement to Postgres:
 *  - `?` placeholders → `$1..$n` (skipping string literals & comments)
 *  - small dialect shims (exact-token replacements)
 */
export function toPostgres(sql: string): { text: string; values_marker_count: number } {
  let s = sql;
  s = s.replace(/datetime\('now'\)/g, "to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')");
  // datetime(<column>) — normalise stored text timestamps (ISO-8601 with
  // 'T'/'Z' or SQLite 'YYYY-MM-DD HH:MM:SS') to 'YYYY-MM-DD HH24:MI:SS' UTC so
  // they compare correctly against datetime('now').
  s = s.replace(
    /\bdatetime\(\s*([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)?)\s*\)/g,
    "to_char(($1)::timestamptz AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')",
  );
  // datetime(?) — same normalisation for a bound ISO-8601 parameter.
  s = s.replace(/\bdatetime\(\s*\?\s*\)/g, "to_char((?)::timestamptz AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')");
  s = s.replace(/\bGROUP_CONCAT\(/gi, 'string_agg(');
  s = s.replace(/\bIFNULL\(/gi, 'COALESCE(');
  s = s.replace(/\bNOT\s+LIKE\b/gi, 'NOT ILIKE');
  s = s.replace(/\bLIKE\b/gi, 'ILIKE');
  // SQLite's implicit rowid → Postgres physical tid (insert-order tie-break).
  s = s.replace(/\browid\b/gi, 'ctid');

  let out = '';
  let param = 0;
  let i = 0;
  const n = s.length;
  let state: 'code' | 'single' | 'double' | 'backtick' | 'line' | 'block' = 'code';
  while (i < n) {
    const c = s[i];
    const next = i + 1 < n ? s[i + 1] : '';
    if (state === 'code') {
      if (c === "'") state = 'single';
      else if (c === '"') state = 'double';
      else if (c === '`') state = 'backtick';
      else if (c === '-' && next === '-') state = 'line';
      else if (c === '/' && next === '*') { state = 'block'; out += c + next; i += 2; continue; }
      else if (c === '?') { param++; out += '$' + param; i++; continue; }
      out += c;
    } else if (state === 'single') {
      out += c;
      if (c === "'" && next === "'") { out += next; i += 2; continue; }
      if (c === "'") state = 'code';
    } else if (state === 'double') {
      out += c;
      if (c === '"') state = 'code';
    } else if (state === 'backtick') {
      out += c;
      if (c === '`') state = 'code';
    } else if (state === 'line') {
      out += c;
      if (c === '\n') state = 'code';
    } else {
      out += c;
      if (c === '*' && next === '/') { out += next; i += 2; state = 'code'; continue; }
    }
    i++;
  }
  return { text: out, values_marker_count: param };
}

async function pgRun(client: Pool | PoolClient, sql: string, args: unknown[], kind: 'get' | 'all' | 'run'): Promise<any> {
  const { text } = toPostgres(sql);
  const res = await client.query(text, args as any[]);
  if (kind === 'get') return res.rows[0];
  if (kind === 'all') return res.rows;
  return { changes: res.rowCount ?? 0, lastInsertRowid: 0 };
}

async function pgTx<T>(fn: () => Promise<T> | T): Promise<T> {
  const outer = txStore.getStore();
  if (outer) return fn(); // nested tx → join the transaction already open on this context
  await ensurePgSchema();
  // Verify the request identity before checking out a pooled DB connection.
  // The verified claims are still applied transaction-locally immediately
  // after BEGIN, so they cannot leak across pooled requests.
  const rlsClaims = await resolveRlsJwtClaims();
  const client = await requirePool().connect();
  const handle: TxHandle = {
    query: (sql, args, kind) => pgRun(client, sql, args, kind),
    exec: async (sql) => {
      await client.query(sql);
    },
  };
  try {
    return await txStore.run(handle, async () => {
      try {
        await client.query('BEGIN');
        await setRlsJwtContext(client, rlsClaims);
      } catch (e) {
        throw dbErr(e);
      }
      try {
        const result = await fn();
        try {
          await client.query('COMMIT');
        } catch (e) {
          throw dbErr(e);
        }
        return result;
      } catch (e) {
        try {
          await client.query('ROLLBACK');
        } catch {
          /* connection already broken */
        }
        throw e;
      }
    });
  } finally {
    client.release();
  }
}

// ---------------------------------------------------------------------------
// Unified execution
// ---------------------------------------------------------------------------

type RlsJwtClaims = Record<string, string> | null;

/** Verify the caller before reserving a database connection. */
async function resolveRlsJwtClaims(): Promise<RlsJwtClaims> {
  if (process.env.BFO_AUTH_PROVIDER !== 'supabase') return null;
  return getRequestJwtClaims();
}

/** Apply only server-verified claims, scoped to the active transaction. */
async function setRlsJwtContext(client: PoolClient, claims: RlsJwtClaims): Promise<void> {
  if (process.env.BFO_AUTH_PROVIDER !== 'supabase') {
    await client.query("SELECT set_config('request.jwt.claims', '{}', true)");
    await client.query("SELECT set_config('request.jwt.claim.sub', '', true)");
    return;
  }
  const payload = JSON.stringify(claims ?? {});
  await client.query("SELECT set_config('request.jwt.claims', $1, true)", [payload]);
  await client.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [claims?.sub ?? '']);
}

async function execute(sql: string, args: unknown[], kind: 'get' | 'all' | 'run'): Promise<any> {
  try {
    const inTx = txStore.getStore();
    if (inTx) return await inTx.query(sql, args, kind);
    await ensurePgSchema();
    const rlsClaims = await resolveRlsJwtClaims();
    const client = await requirePool().connect();
    try {
      await client.query('BEGIN');
      await setRlsJwtContext(client, rlsClaims);
      const result = await pgRun(client, sql, args, kind);
      await client.query('COMMIT');
      return result;
    } catch (e) {
      try { await client.query('ROLLBACK'); } catch { /* connection already broken */ }
      throw e;
    } finally {
      client.release();
    }
  } catch (e) {
    throw dbErr(e);
  }
}

async function execSql(sql: string): Promise<void> {
  try {
    const inTx = txStore.getStore();
    if (inTx) return await inTx.exec(sql);
    await ensurePgSchema();
    const rlsClaims = await resolveRlsJwtClaims();
    const client = await requirePool().connect();
    try {
      await client.query('BEGIN');
      await setRlsJwtContext(client, rlsClaims);
      await client.query(sql);
      await client.query('COMMIT');
    } catch (e) {
      try { await client.query('ROLLBACK'); } catch { /* connection already broken */ }
      throw e;
    } finally {
      client.release();
    }
  } catch (e) {
    throw dbErr(e);
  }
}

/** Production app processes may only connect as the least-privilege RLS role. */
export async function assertRuntimeDatabaseRole(): Promise<void> {
  if (process.env.NODE_ENV !== 'production') return;
  const sslMode = /[?&]sslmode=([a-z]+)/i.exec(pgUrl)?.[1]?.toLowerCase();
  if (!sslMode || !['require', 'verify-ca', 'verify-full'].includes(sslMode)) {
    throw new Error('BFO production DATABASE_URL must require TLS (sslmode=require or stricter)');
  }
  if (process.env.PG_SSL_REJECT_UNAUTHORIZED !== 'true') {
    throw new Error('BFO production must verify the PostgreSQL TLS certificate (PG_SSL_REJECT_UNAUTHORIZED=true)');
  }
  const sslCa = configuredSslCa();
  if (
    !sslCa ||
    !sslCa.includes('-----BEGIN CERTIFICATE-----') ||
    !sslCa.includes('-----END CERTIFICATE-----')
  ) {
    throw new Error(
      'BFO production requires the Supabase root CA PEM in PG_SSL_CA_CERT; download it from Database Settings → SSL Configuration.',
    );
  }
  const result = await requirePool().query(
    `SELECT session_user AS session_role, current_user AS role_name,
            r.rolcanlogin, r.rolinherit, r.rolsuper, r.rolbypassrls
     FROM pg_roles r WHERE r.rolname = current_user`,
  );
  const role = result.rows[0] as {
    session_role?: string;
    role_name?: string;
    rolcanlogin?: boolean;
    rolinherit?: boolean;
    rolsuper?: boolean;
    rolbypassrls?: boolean;
  } | undefined;
  if (
    !role ||
    role.session_role !== 'bfo_app' ||
    role.role_name !== 'bfo_app' ||
    !role.rolcanlogin ||
    role.rolinherit ||
    role.rolsuper ||
    role.rolbypassrls
  ) {
    throw new Error(
      'BFO production DATABASE_URL must authenticate directly as bfo_app (LOGIN, NOINHERIT, NOSUPERUSER, NOBYPASSRLS)',
    );
  }
}

export const db: Db = {
  prepare(sql: string): Statement {
    return {
      get: (...args) => execute(sql, args, 'get'),
      all: (...args) => execute(sql, args, 'all'),
      run: (...args) => execute(sql, args, 'run'),
    };
  },
  exec: (sql) => execSql(sql),
};

/** Run several statements atomically (auto-rollback on throw). */
export async function tx<T>(fn: () => Promise<T> | T): Promise<T> {
  requirePool(); // fail fast before entering a transaction
  return pgTx(fn);
}
