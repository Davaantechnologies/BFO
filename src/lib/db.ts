import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { Pool, types as pgTypes, type PoolClient } from 'pg';
import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Data layer with two dialects:
 *
 *  - `postgres` — used whenever DATABASE_URL is set (production / Supabase).
 *    The schema is the idempotent `supabase/schema.sql`, ensured once per
 *    process on first use. SQL is translated on the fly: `?` placeholders →
 *    `$n`, plus small shims for SQLite-isms (`datetime('now')`,
 *    GROUP_CONCAT, IFNULL, case-insensitive LIKE → ILIKE, HAVING aliases are
 *    fixed at the call sites).
 *  - `sqlite` — the original local/dev path (DATABASE_PATH), unchanged
 *    semantics: eager schema + additive addCol migrations at boot.
 *
 * The public surface (`db.prepare().get/all/run`, `db.exec`, `tx`) is the
 * SAME for both dialects and fully async — call sites `await` uniformly.
 */

// COUNT(*) / SUM(int) arrive as strings over the wire — parse as numbers.
pgTypes.setTypeParser(20, (v) => parseInt(v, 10));
pgTypes.setTypeParser(1700, (v) => parseFloat(v));

const pgUrl = process.env.DATABASE_URL?.trim() || '';
export const dialect: 'postgres' | 'sqlite' = pgUrl ? 'postgres' : 'sqlite';

const isProductionRuntime =
  process.env.NODE_ENV === 'production' &&
  process.env.NEXT_PHASE !== 'phase-production-build';

if (dialect === 'sqlite' && isProductionRuntime) {
  if (!process.env.DATABASE_PATH?.trim()) {
    throw new Error('DATABASE_PATH must point to a persistent mounted volume in production.');
  }
  if (process.env.BFO_ALLOW_SQLITE_PRODUCTION !== 'true') {
    throw new Error(
      'SQLite production mode is disabled by default. Set DATABASE_URL for Postgres, or BFO_ALLOW_SQLITE_PRODUCTION=true only for a single-instance deployment with persistent storage.',
    );
  }
}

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
  dialect: 'postgres' | 'sqlite';
  query(sql: string, args: unknown[], kind: 'get' | 'all' | 'run'): Promise<any>;
  exec(sql: string): Promise<void>;
};

const txStore = new AsyncLocalStorage<TxHandle>();

// ---------------------------------------------------------------------------
// SQLite dialect (local development)
// ---------------------------------------------------------------------------

const DB_FILE = path.resolve(process.env.DATABASE_PATH || path.join(process.cwd(), 'data', 'bfo.sqlite'));

type SqliteRaw = DatabaseSync;

function sqliteInit(): SqliteRaw {
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  const raw = new DatabaseSync(DB_FILE);
  raw.exec('PRAGMA journal_mode = WAL');
  raw.exec('PRAGMA foreign_keys = ON');
  raw.exec('PRAGMA busy_timeout = 5000');
  raw.exec('PRAGMA synchronous = FULL');
  const schemaPath = path.join(process.cwd(), 'db', 'schema.sql');
  const schema = fs.readFileSync(schemaPath, 'utf8');
  raw.exec(schema);
  sqliteMigrate(raw);
  return raw;
}

/** Additive column migrations (idempotent — safe on every boot). */
function sqliteMigrate(database: SqliteRaw): void {
  const cols = (table: string): Set<string> => {
    const rows = database.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    return new Set(rows.map((r) => r.name));
  };
  const addCol = (table: string, col: string, ddl: string): void => {
    if (!cols(table).has(col)) database.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
  };

  addCol('organizations', 'plan', "plan TEXT NOT NULL DEFAULT 'PLUS'");          // Go | Plus | Pro
  addCol('products', 'barcode', 'barcode TEXT');                                  // EAN/UPC for POS scanning
  addCol('invoices', 'payment_mode', 'payment_mode TEXT');                        // cash/upi/card at checkout
  addCol('purchases', 'supplier_invoice_no', 'supplier_invoice_no TEXT');         // duplicate-invoice detection
  addCol('organizations', 'logo_url', 'logo_url TEXT');                           // org logo (data URL)
  addCol('organizations', 'receipt_theme', "receipt_theme TEXT NOT NULL DEFAULT 'classic'"); // invoice design
  addCol('organizations', 'receipt_config', 'receipt_config TEXT');               // JSON accent/footer/banners
  addCol('organizations', 'status', "status TEXT NOT NULL DEFAULT 'ACTIVE'");     // ACTIVE | SUSPENDED (superadmin)
  addCol('organizations', 'trial_ends_at', 'trial_ends_at TEXT');                 // 1-month free trial (NULL = no limit)
  addCol('organizations', 'onboarded_at', 'onboarded_at TEXT');                   // onboarding wizard completed
  addCol('organizations', 'industry', 'industry TEXT');                           // onboarding: business type
  addCol('users', 'is_superadmin', 'is_superadmin INTEGER NOT NULL DEFAULT 0');   // platform admin access
  addCol('users', 'status', "status TEXT NOT NULL DEFAULT 'ACTIVE'");             // ACTIVE | SUSPENDED (platform)

  // Legacy workspaces predate the onboarding wizard — mark them complete and
  // keep existing trials unlimited (NULL trial_ends_at = no expiry).
  database
    .prepare('UPDATE organizations SET onboarded_at = COALESCE(onboarded_at, created_at) WHERE onboarded_at IS NULL')
    .run();
}

function sqliteRawQuery(raw: SqliteRaw, sql: string, args: unknown[], kind: 'get' | 'all' | 'run'): any {
  const stmt = raw.prepare(sql);
  if (kind === 'get') return stmt.get(...(args as never[]));
  if (kind === 'all') return stmt.all(...(args as never[]));
  const res = stmt.run(...(args as never[]));
  return { changes: Number(res.changes), lastInsertRowid: Number(res.lastInsertRowid ?? 0) };
}

// One serial queue for SQLite: mirrors the single-connection semantics of the
// old synchronous driver and keeps transactions free of interleaving.
let sqliteQueue: Promise<unknown> = Promise.resolve();
function sqliteEnqueue<T>(fn: () => T | Promise<T>): Promise<T> {
  const next = sqliteQueue.then(fn, fn);
  sqliteQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

// ---------------------------------------------------------------------------
// Postgres dialect (DATABASE_URL → Supabase / any PG)
// ---------------------------------------------------------------------------

function sslFromUrl(url: string): { rejectUnauthorized: boolean } | undefined {
  const m = /[?&]sslmode=([a-z]+)/i.exec(url);
  if (!m) return undefined;
  const mode = m[1].toLowerCase();
  if (mode === 'disable' || mode === 'allow' || mode === 'prefer') return undefined;
  // require / verify-ca / verify-full: Supabase pooler presents certs that
  // need this in the Vercel/serverless runtime; toggle via PG_SSL_REJECT_UNAUTHORIZED=true.
  const reject = process.env.PG_SSL_REJECT_UNAUTHORIZED === 'true';
  return { rejectUnauthorized: reject };
}

const pgPool: Pool | null =
  dialect === 'postgres'
    ? new Pool({
        connectionString: pgUrl,
        max: Number(process.env.PG_POOL_MAX || 5),
        connectionTimeoutMillis: 15_000,
        idleTimeoutMillis: 30_000,
        ssl: sslFromUrl(pgUrl),
      })
    : null;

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
        await pgPool!.query(sql);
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
  const client = await pgPool!.connect();
  const handle: TxHandle = {
    dialect: 'postgres',
    query: (sql, args, kind) => pgRun(client, sql, args, kind),
    exec: async (sql) => {
      await client.query(sql);
    },
  };
  try {
    return await txStore.run(handle, async () => {
      try {
        await client.query('BEGIN');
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
// SQLite transaction: holds the serial queue for the whole body
// ---------------------------------------------------------------------------

let sqliteRaw: SqliteRaw | null = dialect === 'sqlite' ? sqliteInit() : null;

async function sqliteTx<T>(fn: () => Promise<T> | T): Promise<T> {
  const outer = txStore.getStore();
  if (outer) return fn(); // nested tx → join the transaction already open on this context
  const raw = sqliteRaw!;
  const handle: TxHandle = {
    dialect: 'sqlite',
    // Inside the tx every statement runs on the same open connection — never
    // re-enter the serial queue (that would deadlock behind our own tx item).
    query: (sql, args, kind) => Promise.resolve(sqliteRawQuery(raw, sql, args, kind)),
    exec: (sql) => {
      raw.exec(sql);
      return Promise.resolve();
    },
  };
  return sqliteEnqueue(() =>
    txStore.run(handle, async () => {
      try {
        raw.exec('BEGIN');
      } catch (e) {
        throw dbErr(e);
      }
      try {
        const result = await fn();
        try {
          raw.exec('COMMIT');
        } catch (e) {
          throw dbErr(e);
        }
        return result;
      } catch (e) {
        try {
          raw.exec('ROLLBACK');
        } catch {
          /* already rolled back */
        }
        throw e;
      }
    }),
  );
}

// ---------------------------------------------------------------------------
// Unified execution
// ---------------------------------------------------------------------------

async function execute(sql: string, args: unknown[], kind: 'get' | 'all' | 'run'): Promise<any> {
  try {
    const inTx = txStore.getStore();
    if (inTx) return await inTx.query(sql, args, kind);
    if (dialect === 'postgres') {
      await ensurePgSchema();
      return await pgRun(pgPool!, sql, args, kind);
    }
    return await sqliteEnqueue(() => sqliteRawQuery(sqliteRaw!, sql, args, kind));
  } catch (e) {
    throw dbErr(e);
  }
}

async function execSql(sql: string): Promise<void> {
  try {
    const inTx = txStore.getStore();
    if (inTx) return await inTx.exec(sql);
    if (dialect === 'postgres') {
      await ensurePgSchema();
      await pgPool!.query(sql);
      return;
    }
    await sqliteEnqueue(() => {
      sqliteRaw!.exec(sql);
    });
  } catch (e) {
    throw dbErr(e);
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
  return dialect === 'postgres' ? pgTx(fn) : sqliteTx(fn);
}
