// Gaia archive DataLink retrieval (epoch photometry, spectra, epoch astrometry, ...).
// The data server can answer with a zip of one or more files, each a VOTable (TABLEDATA or BINARY2),
// CSV, ECSV or JSON. All of these are normalised into TableResult.

import { inflateRawSync, gunzipSync } from "node:zlib";
import type { Column, TableResult } from "../types";
import { logUpstream, parseTapJson, UpstreamError, summariseHtml } from "./tap";

export const DATALINK_BASE = "https://gea.esac.esa.int/data-server/data";

/** Retrieval types offered for Gaia DR4 (astroquery load_data docstring + ESA programmatic-access page). */
export const DATALINK_TYPES = new Set([
  "EPOCH_PHOTOMETRY",
  "EPOCH_PHOTOMETRY_CCD",
  "EPOCH_ASTROMETRY",
  "EPOCH_ASTROMETRY_BRIGHT",
  "MEAN_SPECTRUM_RVS",
  "EPOCH_SPECTRUM_RVS",
  "MEAN_SPECTRUM_XP",
  "EPOCH_SPECTRUM_XP",
  "MCMC_GSP_PHOT",
  "EPOCH_PARAMETERS_RVS_SINGLE",
  "EPOCH_PARAMETERS_RVS_DOUBLE",
  "EPOCH_FLAGS_VARI",
  "EPOCH_FLAGS_NSS",
]);

let downUntil = 0;
let downStatus = 0;

/** Raw bytes from the data server (or from DATALINK_MOCK_DIR in development). */
export async function fetchDatalinkRaw(type: string, sourceId: string): Promise<Buffer> {
  // Development aid: serve saved data-server responses (<dir>/<TYPE>.zip|.xml) instead of calling ESA.
  const mockDir = datalinkMockDir();
  if (mockDir) {
    const { readFile } = await import("node:fs/promises");
    for (const ext of [".zip", ".xml"]) {
      const buf = await readFile(`${mockDir}/${type}${ext}`).catch(() => null);
      if (buf) return buf;
    }
    throw new UpstreamError(`No mock file for ${type}`, 404);
  }
  const params = new URLSearchParams({
    RETRIEVAL_TYPE: type,
    ID: sourceId,
    RELEASE: "Gaia DR4",
    FORMAT: "VOTABLE_PLAIN",
    DATA_STRUCTURE: "DATAMODEL_GAIA",
    VALID_DATA: "false",
  });
  // Circuit breaker: after a 5xx, fail fast for a minute instead of hitting a struggling server again.
  if (Date.now() < downUntil) {
    throw new UpstreamError(`Gaia data server unavailable (last answer HTTP ${downStatus}); retrying after ${Math.ceil((downUntil - Date.now()) / 1000)} s`, 503);
  }
  logUpstream(`datalink ${type} ${sourceId}`);
  const res = await fetch(`${DATALINK_BASE}?${params}`, {
    headers: { "User-Agent": "gaia-dr4-explorer/0.1" },
    cache: "no-store",
  });
  const buf = Buffer.from(await res.arrayBuffer());
  if (res.status >= 500) {
    downUntil = Date.now() + 60_000;
    downStatus = res.status;
  }
  if (!res.ok) {
    throw new UpstreamError(
      `Gaia data server returned HTTP ${res.status}: ${summariseHtml(buf.toString("utf8"))}`,
      res.status === 503 ? 503 : res.status === 404 ? 404 : 502,
    );
  }
  return buf;
}

export function datalinkMockDir(): string | undefined {
  return process.env.NODE_ENV !== "production" ? process.env.DATALINK_MOCK_DIR || undefined : undefined;
}

/** True when the bytes are a data product (archive, VOTable, JSON, CSV) rather than an HTML error page. */
export function looksLikeProduct(buf: Buffer): boolean {
  if (buf.length === 0) return true;
  if ((buf[0] === 0x50 && buf[1] === 0x4b) || (buf[0] === 0x1f && buf[1] === 0x8b)) return true;
  const head = buf.subarray(0, 512).toString("utf8").trimStart();
  if (/<VOTABLE/i.test(head) || head.startsWith("<?xml")) return !/<html/i.test(head);
  return !head.startsWith("<");
}

export async function fetchDatalink(type: string, sourceId: string): Promise<Array<TableResult & { file: string }>> {
  return parseAny(await fetchDatalinkRaw(type, sourceId), type);
}

export function parseAny(buf: Buffer, name: string): Array<TableResult & { file: string }> {
  if (buf.length === 0) return [];
  if (buf[0] === 0x50 && buf[1] === 0x4b) {
    return unzip(buf).flatMap((f) => parseAny(f.data, f.name));
  }
  if (buf[0] === 0x1f && buf[1] === 0x8b) {
    // gzip
    return parseAny(gunzipSync(buf), name.replace(/\.gz$/, ""));
  }
  const head = buf.subarray(0, 512).toString("utf8").trimStart();
  if (head.startsWith("<?xml") || head.startsWith("<VOTABLE") || /<VOTABLE/i.test(head)) {
    return parseVOTable(buf.toString("utf8")).map((t) => ({ ...t, file: name }));
  }
  if (head.startsWith("{")) return [{ ...parseTapJson(buf.toString("utf8")), file: name }];
  if (head.startsWith("<")) throw new UpstreamError(`Unexpected HTML from data server: ${summariseHtml(buf.toString("utf8"))}`);
  if (head.startsWith("#") && /%ECSV/.test(head)) return [{ ...parseCsv(buf.toString("utf8"), true), file: name }];
  return [{ ...parseCsv(buf.toString("utf8"), false), file: name }];
}

// ---------------------------------------------------------------- zip
function unzip(buf: Buffer): Array<{ name: string; data: Buffer }> {
  // Locate End Of Central Directory record
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new UpstreamError("Corrupt zip from data server");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out: Array<{ name: string; data: Buffer }> = [];
  for (let k = 0; k < count; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28);
    const xlen = buf.readUInt16LE(p + 30);
    const clen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nlen).toString("utf8");
    p += 46 + nlen + xlen + clen;
    if (name.endsWith("/")) continue;
    const lnlen = buf.readUInt16LE(local + 26);
    const lxlen = buf.readUInt16LE(local + 28);
    const start = local + 30 + lnlen + lxlen;
    const raw = buf.subarray(start, start + csize);
    const data = method === 0 ? raw : method === 8 ? inflateRawSync(raw) : null;
    if (data) out.push({ name, data });
  }
  return out;
}

// ---------------------------------------------------------------- VOTable
function attrs(tag: string): Record<string, string> {
  const o: Record<string, string> = {};
  for (const m of tag.matchAll(/([A-Za-z_:][\w:.-]*)\s*=\s*("([^"]*)"|'([^']*)')/g)) o[m[1]] = unescapeXml(m[3] ?? m[4] ?? "");
  return o;
}

function unescapeXml(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&amp;/g, "&");
}

const ID_LIKE = /(^|_)id$|^source_id|_id_/;

function convertScalar(v: string, c: Column): unknown {
  const s = v.trim();
  if (s === "" || s === "null" || s === "--") return null;
  const dt = c.datatype ?? "char";
  if (dt === "char" || dt === "unicodeChar") return v;
  if (dt === "boolean") return /^(t|true|1)$/i.test(s) ? true : /^(f|false|0)$/i.test(s) ? false : null;
  if (s === "NaN" || s === "nan") return null;
  if (dt === "long" && ID_LIKE.test(c.name)) return s;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function convertCell(v: string, c: Column): unknown {
  const isArray = !!c.arraysize && c.datatype !== "char" && c.datatype !== "unicodeChar";
  if (!isArray) return convertScalar(v, c);
  const s = v.trim();
  if (!s) return null;
  return s
    .replace(/^[[(]|[\])]$/g, "")
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((x) => convertScalar(x, { ...c, arraysize: null }));
}

export function parseVOTable(xml: string): TableResult[] {
  const tables: TableResult[] = [];
  for (const tm of xml.matchAll(/<TABLE\b[^>]*>([\s\S]*?)<\/TABLE>/g)) {
    const body = tm[1];
    const columns: Column[] = [];
    for (const fm of body.matchAll(/<FIELD\b([^>]*?)(\/>|>([\s\S]*?)<\/FIELD>)/g)) {
      const a = attrs(fm[1]);
      const desc = fm[3] ? /<DESCRIPTION>([\s\S]*?)<\/DESCRIPTION>/.exec(fm[3])?.[1] : undefined;
      columns.push({
        name: a.name ?? a.ID ?? `col${columns.length}`,
        datatype: a.datatype ?? null,
        arraysize: a.arraysize ?? null,
        unit: a.unit ?? null,
        description: desc ? unescapeXml(desc.trim()) : null,
        ucd: a.ucd ?? null,
      });
    }
    const rows: unknown[][] = [];
    const td = /<TABLEDATA>([\s\S]*?)<\/TABLEDATA>/.exec(body);
    if (td) {
      for (const tr of td[1].matchAll(/<TR\b[^>]*>([\s\S]*?)<\/TR>/g)) {
        const cells: string[] = [];
        for (const c of tr[1].matchAll(/<TD\b[^>]*?(?:\/>|>([\s\S]*?)<\/TD>)/g)) cells.push(unescapeXml(c[1] ?? ""));
        rows.push(columns.map((col, i) => convertCell(cells[i] ?? "", col)));
      }
    } else {
      const b2 = /<(BINARY2|BINARY)>\s*<STREAM\b[^>]*>([\s\S]*?)<\/STREAM>/.exec(body);
      if (b2) rows.push(...parseBinary(Buffer.from(b2[2].replace(/\s+/g, ""), "base64"), columns, b2[1] === "BINARY2"));
    }
    tables.push({ columns, rows });
  }
  return tables;
}

const SIZES: Record<string, number> = {
  boolean: 1,
  bit: 1,
  unsignedByte: 1,
  short: 2,
  int: 4,
  long: 8,
  char: 1,
  unicodeChar: 2,
  float: 4,
  double: 8,
};

function parseBinary(buf: Buffer, columns: Column[], binary2: boolean): unknown[][] {
  const rows: unknown[][] = [];
  let p = 0;
  const nflag = Math.ceil(columns.length / 8);
  const fixedLen = columns.map((c) => {
    if (!c.arraysize) return 1;
    if (c.arraysize.includes("*")) return -1;
    return c.arraysize.split("x").reduce((a, b) => a * Number(b), 1);
  });
  const readOne = (dt: string, name: string): unknown => {
    switch (dt) {
      case "boolean": {
        const ch = String.fromCharCode(buf[p]);
        p += 1;
        return /[Tt1]/.test(ch) ? true : /[Ff0]/.test(ch) ? false : null;
      }
      case "unsignedByte":
        return buf.readUInt8(p++);
      case "short": {
        const v = buf.readInt16BE(p);
        p += 2;
        return v;
      }
      case "int": {
        const v = buf.readInt32BE(p);
        p += 4;
        return v;
      }
      case "long": {
        const v = buf.readBigInt64BE(p);
        p += 8;
        return ID_LIKE.test(name) ? v.toString() : Number(v);
      }
      case "float": {
        const v = buf.readFloatBE(p);
        p += 4;
        return Number.isFinite(v) ? v : null;
      }
      case "double": {
        const v = buf.readDoubleBE(p);
        p += 8;
        return Number.isFinite(v) ? v : null;
      }
      default:
        p += SIZES[dt] ?? 1;
        return null;
    }
  };
  while (p < buf.length) {
    let flags: Buffer | null = null;
    if (binary2) {
      flags = buf.subarray(p, p + nflag);
      p += nflag;
    }
    const row: unknown[] = [];
    columns.forEach((c, i) => {
      const dt = c.datatype ?? "char";
      let n = fixedLen[i];
      if (n < 0) {
        n = buf.readUInt32BE(p);
        p += 4;
      }
      let v: unknown;
      if (dt === "char" || dt === "unicodeChar") {
        const w = dt === "char" ? 1 : 2;
        const s = buf.subarray(p, p + n * w);
        p += n * w;
        v = (dt === "char" ? s.toString("latin1") : s.swap16().toString("utf16le")).replace(/\0+$/, "");
      } else if (c.arraysize) {
        const arr: unknown[] = [];
        for (let k = 0; k < n; k++) arr.push(readOne(dt, c.name));
        v = arr;
      } else v = readOne(dt, c.name);
      const isNull = flags ? (flags[i >> 3] >> (7 - (i & 7))) & 1 : 0;
      row.push(isNull ? null : v);
    });
    rows.push(row);
  }
  return rows;
}

// ---------------------------------------------------------------- CSV / ECSV
function parseCsv(text: string, ecsv: boolean): TableResult {
  const lines = text.split(/\r?\n/);
  const meta: Record<string, { datatype?: string; unit?: string; description?: string }> = {};
  if (ecsv) {
    for (const l of lines) {
      const m = /^#\s*-\s*\{name:\s*([^,}]+)(.*)\}/.exec(l);
      if (m) {
        const dt = /datatype:\s*([^,}]+)/.exec(m[2])?.[1]?.trim();
        const unit = /unit:\s*([^,}]+)/.exec(m[2])?.[1]?.trim();
        meta[m[1].trim()] = { datatype: dt, unit };
      }
    }
  }
  const data = lines.filter((l) => l && !l.startsWith("#"));
  const split = (l: string) => {
    const out: string[] = [];
    let cur = "";
    let q = false;
    for (let i = 0; i < l.length; i++) {
      const ch = l[i];
      if (ch === '"') {
        if (q && l[i + 1] === '"') {
          cur += '"';
          i++;
        } else q = !q;
      } else if ((ch === "," || (ecsv && ch === " ")) && !q) {
        out.push(cur);
        cur = "";
      } else cur += ch;
    }
    out.push(cur);
    return out;
  };
  const header = split(data[0] ?? "");
  const columns: Column[] = header.map((h) => ({
    name: h,
    datatype: meta[h]?.datatype === "string" ? "char" : meta[h]?.datatype ?? null,
    arraysize: null,
    unit: meta[h]?.unit ?? null,
    description: null,
  }));
  const rows = data.slice(1).map((l) =>
    split(l).map((v, i) => {
      const s = v.trim();
      if (s === "" || s === "null") return null;
      if (/^[[(]/.test(s)) return convertCell(s, { ...columns[i], datatype: "double", arraysize: "*" });
      if (ID_LIKE.test(columns[i]?.name ?? "") && /^-?\d{16,}$/.test(s)) return s;
      const n = Number(s);
      if (Number.isFinite(n)) return n;
      if (/^(true|false)$/i.test(s)) return /^true$/i.test(s);
      if (/^nan$/i.test(s)) return null;
      return v;
    }),
  );
  return { columns, rows };
}
