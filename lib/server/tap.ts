// Server-side helpers for the ESA Gaia archive TAP service.
// The archive sends no CORS headers, so every request goes through our API routes.
// Asynchronous jobs are used throughout: the synchronous queue is frequently saturated.

import type { Column, TableResult } from "../types";

export const TAP_BASE = "https://gea.esac.esa.int/tap-server/tap";
const UA = "gaia-dr4-explorer/0.1 (+https://vercel.com)";

export class UpstreamError extends Error {
  constructor(message: string, public status = 502) {
    super(message);
  }
}

/** Set LOG_UPSTREAM=1 to log every request that reaches ESA (used to verify the cache). */
export function logUpstream(what: string) {
  if (process.env.LOG_UPSTREAM === "1") console.log(`[upstream] ${what}`);
}

const JOB_RE = /^[A-Za-z0-9-]{8,80}$/;
export function isValidJobId(id: string): boolean {
  return JOB_RE.test(id);
}

/** Submit an ADQL query as an async job; returns the job id. */
export async function submitJob(adql: string): Promise<string> {
  logUpstream(`tap submit ${adql.slice(0, 80)}`);
  const body = new URLSearchParams({
    REQUEST: "doQuery",
    LANG: "ADQL",
    FORMAT: "json",
    PHASE: "RUN",
    QUERY: adql,
  });
  const res = await fetch(`${TAP_BASE}/async`, {
    method: "POST",
    body,
    redirect: "manual",
    signal: AbortSignal.timeout(30_000),
    headers: { "User-Agent": UA },
    cache: "no-store",
  });
  const loc = res.headers.get("location");
  if (!loc || (res.status !== 303 && res.status !== 302 && res.status !== 201)) {
    const text = await res.text().catch(() => "");
    throw new UpstreamError(`TAP submit failed (HTTP ${res.status}): ${summariseHtml(text)}`, res.status === 503 ? 503 : 502);
  }
  const id = loc.split("/").pop() || "";
  if (!isValidJobId(id)) throw new UpstreamError(`Unexpected TAP job location: ${loc}`);
  return id;
}

export type Phase = "PENDING" | "QUEUED" | "EXECUTING" | "COMPLETED" | "ERROR" | "ABORTED" | "UNKNOWN";

export async function jobPhase(id: string): Promise<Phase> {
  logUpstream(`tap phase ${id}`);
  const res = await fetch(`${TAP_BASE}/async/${id}/phase`, { headers: { "User-Agent": UA }, cache: "no-store" });
  if (res.status === 404 || res.status === 410) throw new UpstreamError("The archive job expired", res.status);
  if (!res.ok) throw new UpstreamError(`TAP phase failed (HTTP ${res.status})`, res.status === 503 ? 503 : 502);
  return ((await res.text()).trim() as Phase) || "UNKNOWN";
}

export async function jobError(id: string): Promise<string> {
  try {
    const res = await fetch(`${TAP_BASE}/async/${id}/error`, { headers: { "User-Agent": UA }, cache: "no-store" });
    return summariseHtml(await res.text());
  } catch {
    return "unknown error";
  }
}

export async function jobResult(id: string): Promise<TableResult> {
  logUpstream(`tap result ${id}`);
  const res = await fetch(`${TAP_BASE}/async/${id}/results/result`, { headers: { "User-Agent": UA }, cache: "no-store" });
  if (!res.ok) throw new UpstreamError(`TAP result failed (HTTP ${res.status})`, res.status === 503 ? 503 : 502);
  return parseTapJson(await res.text());
}

/** Submit, then poll for up to `waitMs`. Returns the finished result, or the job id to keep polling. */
export async function runQuery(adql: string, waitMs: number): Promise<{ result?: TableResult; job: string }> {
  const job = await submitJob(adql);
  const out = await waitForJob(job, waitMs);
  return { ...out, job };
}

export async function waitForJob(job: string, waitMs: number): Promise<{ result?: TableResult }> {
  const t0 = Date.now();
  let delay = 400;
  for (;;) {
    const phase = await jobPhase(job);
    if (phase === "COMPLETED") return { result: await jobResult(job) };
    if (phase === "ERROR" || phase === "ABORTED") throw new UpstreamError(`Query failed: ${await jobError(job)}`, 422);
    if (Date.now() - t0 + delay > waitMs) return {};
    await new Promise((r) => setTimeout(r, delay));
    delay = Math.min(delay * 1.5, 2000);
  }
}

/** Parse the archive's JSON output losslessly: 64-bit identifiers stay strings. */
export function parseTapJson(text: string): TableResult {
  type Raw = { metadata: Array<Record<string, unknown>>; data: unknown[][] };
  let raw: Raw;
  try {
    raw = JSON.parse(sanitiseJson(text), (_k, v, ctx?: { source?: string }) => {
      if (typeof v === "number" && !Number.isSafeInteger(v) && ctx?.source && /^-?\d+$/.test(ctx.source)) {
        return ctx.source; // unsafe integer -> keep the exact digits
      }
      return v;
    }) as Raw;
  } catch {
    throw new UpstreamError(`Archive returned a non-JSON response: ${summariseHtml(text)}`);
  }
  const columns: Column[] = raw.metadata.map((m) => ({
    name: String(m.name),
    datatype: (m.datatype as string) ?? null,
    arraysize: (m.arraysize as string) ?? null,
    unit: (m.unit as string) ?? null,
    description: (m.description as string) ?? null,
    ucd: (m.ucd as string) ?? null,
  }));
  // Large integers survive only in identifier-like columns; elsewhere a float is fine.
  const keepString = columns.map((c) => c.datatype === "long" && /(^|_)id$|_id_|^source_id|healpix/.test(c.name));
  const rows = raw.data.map((row) =>
    row.map((v, i) => {
      if (typeof v === "string" && c_isLong(columns[i]) && !keepString[i] && /^-?\d+$/.test(v)) return Number(v);
      if (typeof v === "string" && columns[i].arraysize && columns[i].datatype !== "char") return parseArrayString(v);
      if (typeof v === "number" && keepString[i]) return String(v);
      return v;
    }),
  );
  return { columns, rows };
}

function c_isLong(c: Column) {
  return c.datatype === "long";
}

/** Array-valued columns can arrive as strings such as "(1.0, 2.0)" or "[1 2 3]". */
function parseArrayString(v: string): unknown {
  const s = v.trim();
  if (!/^[[(]/.test(s)) return v;
  const inner = s.slice(1, -1).trim();
  if (!inner) return [];
  return inner.split(/[\s,]+/).map((x) => (x === "null" || x === "NaN" || x === "" ? null : Number(x)));
}

/** Shorten a message but keep its end: the archive quotes the whole query first and gives the reason last. */
function shorten(text: string): string {
  const s = text.trim();
  return s.length <= 400 ? s : `${s.slice(0, 120)} … ${s.slice(-277)}`;
}

export function summariseHtml(text: string): string {
  const uws = /<uws:message>\s*(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?\s*<\/uws:message>/.exec(text)?.[1];
  if (uws && uws.trim()) return shorten(uws);
  const msg = /Message:\s*([^<\n]+)/.exec(text)?.[1];
  if (msg) return shorten(msg);
  return shorten(text
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " "));
}

/** The archive emits bare NaN / Infinity tokens, which are not valid JSON. Replace them (outside strings) with null. */
export function sanitiseJson(text: string): string {
  if (!/NaN|Infinity/.test(text)) return text;
  let out = "";
  let i = 0;
  let last = 0;
  const n = text.length;
  while (i < n) {
    const ch = text.charCodeAt(i);
    if (ch === 34 /* " */) {
      i++;
      while (i < n) {
        const c = text.charCodeAt(i);
        if (c === 92 /* \\ */) i += 2;
        else if (c === 34) break;
        else i++;
      }
      i++;
      continue;
    }
    if (ch === 78 /* N */ && text.startsWith("NaN", i)) {
      out += text.slice(last, i) + "null";
      i += 3;
      last = i;
      continue;
    }
    if ((ch === 73 /* I */ && text.startsWith("Infinity", i)) || (ch === 45 && text.startsWith("-Infinity", i))) {
      const len = ch === 45 ? 9 : 8;
      out += text.slice(last, i) + "null";
      i += len;
      last = i;
      continue;
    }
    i++;
  }
  return out + text.slice(last);
}
