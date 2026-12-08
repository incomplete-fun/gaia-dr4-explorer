// Persistent result cache (SQLite / libSQL).
//
// DR4 is a frozen release, so a finished archive result never changes. Every successful answer is
// stored here and served from here afterwards, so each upstream is asked at most once per
// (query, source).
//
//   - Production: Turso (libSQL over HTTP), via TURSO_DATABASE_URL + TURSO_AUTH_TOKEN, which the
//     Vercel Marketplace integration provisions.
//   - Local dev: a SQLite file (default file:.cache/gaia-cache.db) when TURSO_DATABASE_URL is unset.
//   - Disabled when CACHE_DISABLED=1, or on Vercel without credentials.
//
// The cache is strictly best-effort: any DB failure (bad URL, quota, timeout, oversized value) is
// logged once and the request falls through to the upstream as if the cache did not exist.
//
// Schema (see MIGRATIONS below; inspect with any SQLite client or `turso db shell`):
//   sources         one row per DR4 source anyone has looked up (lookup count, first/last seen)
//   results         one row per cached upstream answer: what it is (kind, product, source_id,
//                   upstream), its size, how long the upstream took, how often it was served, and the
//                   gzipped body
//   jobs            in-flight ESA TAP jobs, so concurrent visitors share one archive job per result
//   cache_summary   view: entries / rows / bytes / hits per kind and upstream
//   source_summary  view: per-source lookups, cached results and bytes
//   schema_migrations  applied schema versions

import { gunzipSync, gzipSync } from "node:zlib";
import { after } from "next/server";

/** Bump to invalidate every stored entry (e.g. after changing how TAP results are parsed). */
export const CACHE_VERSION = "v1";

const OP_TIMEOUT_MS = 2500;
/** Compressed size above which a value is not stored (Turso documents no explicit row limit). */
const MAX_STORED_BYTES = 4 * 1024 * 1024;
/** A pending archive job older than this is considered dead and is not reused. */
const PENDING_TTL_MS = 10 * 60_000;
/** A "reload" request re-fetches an entry only if it is older than this, so repeated clicks cannot hammer the archive. */
export const REFRESH_MIN_AGE_MS = 10 * 60_000;

// ---- schema ---------------------------------------------------------------------------------------

const MIGRATIONS: Array<{ version: number; description: string; sql: string[]; after?: (db: Db) => Promise<void> }> = [
  {
    version: 2,
    description: "Typed result cache with sources, jobs and summary views (replaces the v1 key/blob table)",
    sql: [
      `CREATE TABLE IF NOT EXISTS sources (
         source_id     TEXT PRIMARY KEY CHECK (source_id GLOB '[0-9]*'),
         lookups       INTEGER NOT NULL DEFAULT 0,  -- page loads (catalogue probes) for this source
         first_seen_at INTEGER NOT NULL,            -- ms since 1970
         last_seen_at  INTEGER NOT NULL
       ) WITHOUT ROWID`,
      `CREATE TABLE IF NOT EXISTS results (
         key          TEXT PRIMARY KEY,              -- versioned request key, e.g. tap:v1:table:gaia_source:<id>
         kind         TEXT NOT NULL CHECK (kind IN ('probe', 'table', 'cone', 'neuron', 'datalink', 'bulk', 'dr3xp', 'other')),
         product      TEXT,                          -- table name, DataLink retrieval type, cone radius, ...
         source_id    TEXT,                          -- DR4 source_id when the result is about one source
         upstream     TEXT NOT NULL CHECK (upstream IN ('esa-tap', 'esa-datalink', 'esa-bulk', 'gavo-tap', 'other')),
         format       TEXT NOT NULL CHECK (format IN ('json', 'raw')),  -- body after gunzip
         n_rows       INTEGER,                       -- rows in the answer (0 = source absent from product)
         raw_bytes    INTEGER NOT NULL,
         stored_bytes INTEGER NOT NULL,              -- gzipped size of body
         fetch_ms     INTEGER,                       -- time the upstream took
         created_at   INTEGER NOT NULL,
         hits         INTEGER NOT NULL DEFAULT 0,    -- times served from the cache
         last_hit_at  INTEGER,
         body         BLOB NOT NULL                  -- gzip
       )`,
      `CREATE INDEX IF NOT EXISTS results_by_source ON results (source_id, kind)`,
      `CREATE INDEX IF NOT EXISTS results_by_kind ON results (kind, product)`,
      `CREATE TABLE IF NOT EXISTS jobs (
         key        TEXT PRIMARY KEY,                -- the results.key this job will fill
         job_id     TEXT NOT NULL DEFAULT '',        -- ESA UWS job id ('' while being submitted)
         claimed_at INTEGER NOT NULL
       ) WITHOUT ROWID`,
      `CREATE INDEX IF NOT EXISTS jobs_by_job_id ON jobs (job_id)`,
      `CREATE VIEW IF NOT EXISTS cache_summary AS
         SELECT kind, upstream, COUNT(*) AS entries, SUM(n_rows) AS rows, SUM(raw_bytes) AS raw_bytes,
                SUM(stored_bytes) AS stored_bytes, SUM(hits) AS hits, CAST(AVG(fetch_ms) AS INTEGER) AS avg_fetch_ms,
                datetime(MAX(created_at) / 1000, 'unixepoch') AS newest
         FROM results GROUP BY kind, upstream`,
      `CREATE VIEW IF NOT EXISTS source_summary AS
         SELECT s.source_id, s.lookups,
                datetime(s.first_seen_at / 1000, 'unixepoch') AS first_seen,
                datetime(s.last_seen_at / 1000, 'unixepoch') AS last_seen,
                COUNT(r.key) AS results, COALESCE(SUM(r.stored_bytes), 0) AS stored_bytes, COALESCE(SUM(r.hits), 0) AS hits
         FROM sources s LEFT JOIN results r ON r.source_id = s.source_id
         GROUP BY s.source_id`,
    ],
    // Carry over entries from the v1 table (key, body, bytes, created_at), then drop it.
    after: async (db) => {
      const t = await db.execute({ sql: `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'cache'`, args: [] });
      if (t.rows.length) {
        const old = await db.execute({ sql: `SELECT key, body FROM cache`, args: [] });
        const stmts = old.rows.map((r) => {
          const key = String(r.key);
          const d = describeKey(key);
          const json = !key.startsWith("dl:");
          // Recover the uncompressed size and, for JSON tables, the row count.
          let rawBytes: number | null = null;
          let nRows: number | null = null;
          try {
            const raw = gunzipSync(toBuffer(r.body)!);
            rawBytes = raw.length;
            if (json) {
              const v = JSON.parse(raw.toString("utf8"));
              nRows = Array.isArray(v?.rows) ? v.rows.length : Array.isArray(v) ? v.reduce((n: number, t: { rows?: unknown[] }) => n + (t.rows?.length ?? 0), 0) : null;
            }
          } catch {
            /* keep nulls */
          }
          return {
            sql: `INSERT OR IGNORE INTO results (key, kind, product, source_id, upstream, format, n_rows, raw_bytes, stored_bytes, created_at, body)
                  SELECT key, ?, ?, ?, ?, ?, ?, COALESCE(?, bytes), bytes, created_at, body FROM cache WHERE key = ?`,
            args: [d.kind, d.product, d.sourceId, d.upstream, json ? "json" : "raw", nRows, rawBytes, key] as Arg[],
          };
        });
        const ids = [...new Set(old.rows.map((r) => describeKey(String(r.key)).sourceId).filter((x): x is string => !!x))];
        const now = Date.now();
        for (const id of ids) stmts.push({ sql: `INSERT OR IGNORE INTO sources (source_id, lookups, first_seen_at, last_seen_at) VALUES (?, 0, ?, ?)`, args: [id, now, now] });
        for (let i = 0; i < stmts.length; i += 200) await db.batch(stmts.slice(i, i + 200), "write");
        console.log(`[cache] migrated ${old.rows.length} v1 entries`);
      }
      await db.batch([`DROP TABLE IF EXISTS cache`, `DROP TABLE IF EXISTS pending`], "write");
    },
  },
];

/** What a key describes, derived from its structure (all keys are built by the API routes). */
export function describeKey(key: string): { kind: string; product: string | null; sourceId: string | null; upstream: string } {
  const p = key.split(":");
  const [ns, , what] = p;
  if (ns === "tap" && what === "table") return { kind: "table", product: p[3], sourceId: p[4], upstream: "esa-tap" };
  if (ns === "tap" && what === "probe") return { kind: "probe", product: null, sourceId: p[3], upstream: "esa-tap" };
  if (ns === "tap" && what === "cone") return { kind: "cone", product: `r=${p[5]}'`, sourceId: null, upstream: "esa-tap" };
  if (ns === "tap" && what === "neuron") return { kind: "neuron", product: `${p[3]}:${p[4]}`, sourceId: null, upstream: "esa-tap" };
  if (ns === "dl") return { kind: "datalink", product: p[2], sourceId: p[3], upstream: "esa-datalink" };
  if (ns === "cdn") return { kind: "bulk", product: p[2], sourceId: p[3], upstream: "esa-bulk" };
  if (ns === "gavo") return { kind: "dr3xp", product: `dr3:${p[3]}`, sourceId: null, upstream: "gavo-tap" };
  return { kind: "other", product: null, sourceId: null, upstream: "other" };
}

// ---- connection -----------------------------------------------------------------------------------

type Row = Record<string, unknown>;
type Arg = string | number | Uint8Array | null;
interface Db {
  execute(stmt: { sql: string; args: Arg[] }): Promise<{ rows: Row[]; rowsAffected: number }>;
  batch(stmts: Array<string | { sql: string; args: Arg[] }>, mode?: "write" | "read"): Promise<unknown>;
  transaction?(mode: "write"): Promise<{ execute: Db["execute"]; rollback(): Promise<void>; close(): void }>;
}

let dbPromise: Promise<Db | null> | null = null;
let warned = 0;
/** Last cache error seen by this function instance (reported by the health check, without secrets). */
let lastError: { at: number; message: string } | null = null;

function warn(msg: string, e?: unknown) {
  lastError = { at: Date.now(), message: `${msg}${e ? `: ${(e as Error).message ?? e}` : ""}` };
  if (warned && Date.now() - warned < 60_000) return;
  warned = Date.now();
  console.warn(`[cache] ${lastError.message} — continuing without cache`);
}

/**
 * The Turso connection variables. `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN` are the documented names;
 * a Marketplace connection made with a custom prefix produces e.g. `STORAGE_TURSO_DATABASE_URL`, which
 * is accepted too (the token is taken with the same prefix).
 */
function tursoEnv(): { url: string; token: string | undefined; urlVar: string; tokenVar: string } | null {
  const env = process.env;
  const urlVar = env.TURSO_DATABASE_URL ? "TURSO_DATABASE_URL" : Object.keys(env).find((k) => k.endsWith("_TURSO_DATABASE_URL") && env[k]);
  if (!urlVar) return null;
  const tokenVar = urlVar.replace(/DATABASE_URL$/, "AUTH_TOKEN");
  return { url: env[urlVar]!, token: env[tokenVar], urlVar, tokenVar };
}

export function cacheBackend(): "turso" | "file" | "off" {
  if (process.env.CACHE_DISABLED === "1") return "off";
  if (tursoEnv()) return "turso";
  if (!process.env.VERCEL) return "file";
  return "off";
}

async function migrate(db: Db) {
  await withTimeout(
    db.execute({ sql: `CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, description TEXT NOT NULL, applied_at INTEGER NOT NULL)`, args: [] }),
  );
  const r = await withTimeout(db.execute({ sql: `SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations`, args: [] }));
  const current = Number(r.rows[0]?.v ?? 0);
  for (const m of MIGRATIONS) {
    if (m.version <= current) continue;
    // Each migration is idempotent and runs in one transaction; a concurrent cold start doing the
    // same work is harmless (INSERT OR IGNORE on the version row).
    await withTimeout(
      db.batch([...m.sql, { sql: `INSERT OR IGNORE INTO schema_migrations (version, description, applied_at) VALUES (?, ?, ?)`, args: [m.version, m.description, Date.now()] }], "write"),
      OP_TIMEOUT_MS * 4,
    );
    if (m.after) await withTimeout(m.after(db), OP_TIMEOUT_MS * 8);
    console.log(`[cache] applied schema migration ${m.version}: ${m.description}`);
  }
}

async function open(): Promise<Db | null> {
  const backend = cacheBackend();
  if (backend === "off") {
    if (process.env.VERCEL && process.env.CACHE_DISABLED !== "1")
      warn("no TURSO_DATABASE_URL in this deployment's environment (connect the Turso database to this environment and redeploy)");
    return null;
  }
  try {
    let db: Db;
    if (backend === "turso") {
      // The HTTP client needs no native binding, which keeps the serverless bundle small.
      const { createClient } = await import("@libsql/client/http");
      const t = tursoEnv()!;
      if (!t.token) warn(`${t.tokenVar} is not set; a Turso Cloud database will refuse the connection`);
      const url = t.url.replace(/^libsql:\/\//, "https://");
      db = createClient({ url, authToken: t.token }) as unknown as Db;
    } else {
      const url = process.env.CACHE_FILE_URL ?? "file:.cache/gaia-cache.db";
      if (url.startsWith("file:")) {
        const { mkdir } = await import("node:fs/promises");
        const path = url.slice(5);
        const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : ".";
        await mkdir(dir, { recursive: true });
      }
      const { createClient } = await import("@libsql/client");
      db = createClient({ url }) as unknown as Db;
    }
    await migrate(db);
    return db;
  } catch (e) {
    warn(`cannot open ${backend} cache`, e);
    return null;
  }
}

let retryAt = 0;
function getDb(): Promise<Db | null> {
  if (!dbPromise || (retryAt && Date.now() > retryAt)) {
    retryAt = 0;
    dbPromise = open().then((db) => {
      // A failed open (e.g. transient network error at cold start) is retried after a minute.
      if (!db && cacheBackend() !== "off") retryAt = Date.now() + 60_000;
      return db;
    });
  }
  return dbPromise;
}

function withTimeout<T>(p: Promise<T>, ms = OP_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

/** Run a statement; on any failure log once and return null. */
async function run(sql: string, args: Arg[]) {
  const db = await getDb();
  if (!db) return null;
  try {
    return await withTimeout(db.execute({ sql, args }));
  } catch (e) {
    warn("query failed", e);
    return null;
  }
}

/** Bookkeeping that must not delay the response: run after it is sent (or inline outside a request). */
function later(fn: () => Promise<unknown>) {
  try {
    after(fn);
  } catch {
    void fn();
  }
}

function toBuffer(v: unknown): Buffer | null {
  if (v == null) return null;
  if (v instanceof ArrayBuffer) return Buffer.from(new Uint8Array(v));
  if (ArrayBuffer.isView(v)) return Buffer.from(v.buffer, v.byteOffset, v.byteLength);
  if (typeof v === "string") return Buffer.from(v, "base64");
  return null;
}

// ---- results --------------------------------------------------------------------------------------

/**
 * Cached body for `key`, or null. With `refresh`, entries older than REFRESH_MIN_AGE_MS count as missing,
 * so the caller fetches the upstream again and overwrites them; younger ones are still served.
 */
export function cacheGet(key: string, opts: { refresh?: boolean } = {}): Promise<Buffer | null> {
  return cacheRead(key, (raw) => raw, opts);
}

/** Decode before counting a hit. Evict only the rejected bytes, even if another request refreshed this key. */
export async function cacheRead<T>(key: string, decode: (raw: Buffer) => T, opts: { refresh?: boolean } = {}): Promise<T | null> {
  const r = await run(`SELECT body, created_at FROM results WHERE key = ?`, [key]);
  const buf = toBuffer(r?.rows[0]?.body);
  if (!buf) return null;
  if (opts.refresh && Date.now() - Number(r!.rows[0].created_at) > REFRESH_MIN_AGE_MS) return null;
  try {
    const value = decode(gunzipSync(buf));
    later(() => run(`UPDATE results SET hits = hits + 1, last_hit_at = ? WHERE key = ?`, [Date.now(), key]));
    return value;
  } catch (e) {
    warn(`invalid entry ${key}`, e);
    await run(`DELETE FROM results WHERE key = ? AND body = ?`, [key, buf]);
    return null;
  }
}

export interface PutInfo {
  /** Rows in the answer, if known. */
  nRows?: number | null;
  /** How long the upstream took. */
  fetchMs?: number | null;
  /** Only this active TAP job may publish its result. */
  job?: string;
}

export async function cachePut(key: string, data: Buffer | string, info: PutInfo = {}): Promise<void> {
  const raw = typeof data === "string" ? Buffer.from(data, "utf8") : data;
  const gz = gzipSync(raw, { level: 6 });
  if (gz.length > MAX_STORED_BYTES) {
    console.warn(`[cache] not storing ${key}: ${gz.length} bytes compressed`);
    return;
  }
  const d = describeKey(key);
  const now = Date.now();
  if (d.sourceId) await touchSource(d.sourceId, 0);
  await run(
    `INSERT INTO results (key, kind, product, source_id, upstream, format, n_rows, raw_bytes, stored_bytes, fetch_ms, created_at, body)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
     WHERE ? IS NULL OR EXISTS (SELECT 1 FROM jobs WHERE key = ? AND job_id = ?)
     ON CONFLICT (key) DO UPDATE SET n_rows = excluded.n_rows, raw_bytes = excluded.raw_bytes, stored_bytes = excluded.stored_bytes,
       fetch_ms = excluded.fetch_ms, created_at = excluded.created_at, body = excluded.body`,
    [
      key,
      d.kind,
      d.product,
      d.sourceId,
      d.upstream,
      typeof data === "string" ? "json" : "raw",
      info.nRows ?? null,
      raw.length,
      gz.length,
      info.fetchMs == null ? null : Math.round(info.fetchMs),
      now,
      new Uint8Array(gz.buffer, gz.byteOffset, gz.byteLength),
      info.job ?? null,
      key,
      info.job ?? null,
    ],
  );
}

// ---- sources --------------------------------------------------------------------------------------

function touchSource(sourceId: string, lookups: number) {
  const now = Date.now();
  return run(
    `INSERT INTO sources (source_id, lookups, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (source_id) DO UPDATE SET lookups = lookups + excluded.lookups, last_seen_at = excluded.last_seen_at`,
    [sourceId, lookups, now, now],
  );
}

/** Count a page load for a source (called for every catalogue probe, cached or not). */
export function noteLookup(sourceId: string) {
  later(() => touchSource(sourceId, 1));
}

// ---- pending archive jobs: one ESA job per key, shared by concurrent visitors -------------------

type Claim = { owner: true; claimedAt: number | null } | { owner: false; job: string | null };

/**
 * Try to become the request that submits the archive job for `key`. If another request already
 * owns it, return its job id (null while that request is still submitting). Stale claims are taken over.
 * Without a cache every caller is an owner.
 */
export async function claimJob(key: string): Promise<Claim> {
  const now = Date.now();
  const claim = await run(
    `INSERT INTO jobs (key, job_id, claimed_at) VALUES (?, '', ?)
     ON CONFLICT (key) DO UPDATE SET job_id = '', claimed_at = excluded.claimed_at
     WHERE (jobs.job_id = '' AND jobs.claimed_at < ?) OR jobs.claimed_at < ?`,
    [key, now, now - 60_000, now - PENDING_TTL_MS],
  );
  if (!claim) return { owner: true, claimedAt: null }; // cache unavailable: keep the archive usable
  if (claim.rowsAffected === 1) return { owner: true, claimedAt: now };
  return { owner: false, job: await pendingJob(key) };
}

export async function setPendingJob(key: string, claimedAt: number, job: string): Promise<void> {
  await run(`UPDATE jobs SET job_id = ? WHERE key = ? AND job_id = '' AND claimed_at = ?`, [job, key, claimedAt]);
}

async function pendingJob(key: string): Promise<string | null> {
  const r = await run(`SELECT job_id FROM jobs WHERE key = ?`, [key]);
  const job = r?.rows[0]?.job_id;
  return job ? String(job) : null;
}

/** The result key an archive job fills, and when it was submitted. */
export async function keyForJob(job: string): Promise<{ key: string; submittedAt: number } | null> {
  const r = await run(`SELECT key, claimed_at FROM jobs WHERE job_id = ?`, [job]);
  const row = r?.rows[0];
  return row?.key ? { key: String(row.key), submittedAt: Number(row.claimed_at) } : null;
}

export async function releaseSubmission(key: string, claimedAt: number): Promise<void> {
  await run(`DELETE FROM jobs WHERE key = ? AND job_id = '' AND claimed_at = ?`, [key, claimedAt]);
}

export async function releaseJob(key: string, job: string): Promise<void> {
  await run(`DELETE FROM jobs WHERE key = ? AND job_id = ?`, [key, job]);
}

// ---- statistics -----------------------------------------------------------------------------------

/** Summary for /api/cache (scans the tables: use sparingly). */
export async function cacheStats() {
  const byKind = await run(`SELECT * FROM cache_summary ORDER BY stored_bytes DESC`, []);
  if (!byKind) return null;
  const totals = await run(
    `SELECT (SELECT COUNT(*) FROM results) AS results, (SELECT COALESCE(SUM(stored_bytes), 0) FROM results) AS stored_bytes,
            (SELECT COALESCE(SUM(hits), 0) FROM results) AS hits, (SELECT COUNT(*) FROM sources) AS sources,
            (SELECT COUNT(*) FROM jobs) AS pending_jobs, (SELECT MAX(version) FROM schema_migrations) AS schema_version`,
    [],
  );
  const top = await run(`SELECT * FROM source_summary ORDER BY lookups DESC, last_seen DESC LIMIT 20`, []);
  return { backend: cacheBackend(), ...(totals?.rows[0] ?? {}), by_kind: byKind.rows, top_sources: top?.rows ?? [] };
}

/**
 * Cheap, secret-free health report for /api/cache: which backend and variable this deployment uses,
 * whether the database answers, the schema version, an O(1) entry count and the last error seen.
 */
export async function cacheHealth() {
  const backend = cacheBackend();
  const t = tursoEnv();
  const out: Record<string, unknown> = {
    backend,
    vercel_env: process.env.VERCEL_ENV ?? null,
    region: process.env.VERCEL_REGION ?? null,
    url_variable: t?.urlVar ?? null,
    token_variable_set: t ? !!t.token : null,
    connected: false,
  };
  const v = await run(`SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations`, []);
  if (v) {
    out.connected = true;
    out.schema_version = Number(v.rows[0]?.v ?? 0);
    const n = await run(`SELECT (SELECT COALESCE(MAX(rowid), 0) FROM results) AS results, (SELECT MAX(created_at) FROM results) AS last_write`, []);
    out.results_approx = Number(n?.rows[0]?.results ?? 0);
    const lw = n?.rows[0]?.last_write;
    out.last_write = lw != null ? new Date(Number(lw)).toISOString() : null;
  }
  // Write test: the same kinds of statements cachePut runs, inside a transaction that is rolled back,
  // so it shows whether this deployment can write without leaving anything behind.
  const db = out.connected ? await getDb() : null;
  if (db?.transaction) {
    const t0 = Date.now();
    let tx: Awaited<ReturnType<NonNullable<Db["transaction"]>>> | null = null;
    try {
      tx = await withTimeout(db.transaction("write"));
      const now = Date.now();
      await withTimeout(
        tx.execute({ sql: `INSERT INTO sources (source_id, lookups, first_seen_at, last_seen_at) VALUES ('0', 0, ?, ?) ON CONFLICT (source_id) DO NOTHING`, args: [now, now] }),
      );
      await withTimeout(
        tx.execute({
          sql: `INSERT INTO results (key, kind, product, source_id, upstream, format, n_rows, raw_bytes, stored_bytes, fetch_ms, created_at, body)
                VALUES ('health:write-test', 'other', NULL, '0', 'other', 'json', 0, 1, 1, 0, ?, ?)
                ON CONFLICT (key) DO UPDATE SET created_at = excluded.created_at`,
          args: [now, new Uint8Array([1])],
        }),
      );
      out.write_test = `ok (${Date.now() - t0} ms, rolled back)`;
    } catch (e) {
      out.write_test = `failed after ${Date.now() - t0} ms: ${(e as Error).message ?? e}`;
    } finally {
      await tx?.rollback().catch(() => {});
      tx?.close();
    }
  }
  out.last_error = lastError ? { at: new Date(lastError.at).toISOString(), message: lastError.message } : null;
  return out;
}
