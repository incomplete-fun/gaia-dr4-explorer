import { NextRequest, NextResponse } from "next/server";
import { DATALINK_TYPES, datalinkMockDir, fetchDatalinkRaw, parseAny } from "@/lib/server/datalink";
import { CACHE_VERSION, cacheGet, cachePut, cacheRead } from "@/lib/server/cache";
import { UpstreamError } from "@/lib/server/tap";
import { CDN_PRODUCTS, fetchFromCdn } from "@/lib/server/cdn";
import type { TableResult } from "@/lib/types";
import { isValidSourceId } from "@/lib/ids";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Round floats so big spectral products stay well inside the serverless response limit. */
function compact(v: unknown, inArray = false): unknown {
  // Scalars keep 10 significant digits (epoch times need ~9); array elements (fluxes, coefficients) keep 6.
  if (typeof v === "number" && !Number.isInteger(v)) return Number(v.toPrecision(inArray ? 6 : 10));
  if (Array.isArray(v)) return v.map((x) => compact(x, true));
  return v;
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const type = sp.get("type") ?? "";
  const id = sp.get("id") ?? "";
  try {
    if (!DATALINK_TYPES.has(type)) throw new UpstreamError(`Unsupported retrieval type: ${type}`, 400);
    if (!isValidSourceId(id)) throw new UpstreamError("Invalid source_id", 400);
    // The raw upstream bytes are cached (not the parsed tables), so parser fixes apply to cached entries.
    // Mock mode never touches the cache, so synthetic files cannot leak into a shared database.
    const useCache = !datalinkMockDir();
    const key = `dl:${CACHE_VERSION}:${type}:${id}`;
    const cdnKey = `cdn:${CACHE_VERSION}:${type}:${id}${type === "MEAN_SPECTRUM_XP" ? ":cov" : ""}`;
    const hasCdn = type in CDN_PRODUCTS;
    let tables: Array<TableResult & { file: string }> | undefined;
    let source: "datalink" | "cdn" = "datalink";
    let truncated = false;
    let xCache = "HIT";
    // refresh=1 ("Reload all"): cached copies older than a few minutes are fetched again and overwritten.
    const refresh = sp.get("refresh") === "1";
    const directHit = useCache ? await cacheRead(key, (raw) => parseAny(raw, type), { refresh }) : null;
    const cdnHit = !directHit && useCache && hasCdn ? await cacheGet(cdnKey, { refresh }) : null;
    if (directHit) {
      tables = directHit;
    } else if (cdnHit) {
      tables = JSON.parse(cdnHit.toString("utf8")) as Array<TableResult & { file: string }>;
      source = "cdn";
    } else {
      xCache = "MISS";
      const t0 = Date.now();
      // Residual-image arrays use the Gaia Parquet data model; ESA DataLink serves image FITS.
      if (type !== "RESIDUAL_IMAGE" || !useCache) try {
        const fresh = await fetchDatalinkRaw(type, id);
        const ms = Date.now() - t0;
        tables = parseAny(fresh, type, () => { truncated = true; });
        if (useCache && !truncated) await cachePut(key, fresh, { nRows: tables.reduce((n, t) => n + t.rows.length, 0), fetchMs: ms });
      } catch (e) {
        // The DataLink server is down or failing: read the same DR4 product from the bulk-download
        // Parquet files instead (mean RVS spectrum, mean XP coefficients, epoch radial velocities).
        if (!hasCdn || !useCache) throw e;
      }
      if (!tables) {
        const t1 = Date.now();
        const t = await fetchFromCdn(type, id);
        tables = t.rows.length ? [t] : [];
        source = "cdn";
        truncated = false;
        await cachePut(cdnKey, JSON.stringify(tables), { nRows: t.rows.length, fetchMs: Date.now() - t1 });
      }
    }
    const payload = {
      status: "done",
      result: {
        type,
        source,
        ...(truncated ? { truncated: true } : {}),
        ...(source === "cdn" && CDN_PRODUCTS[type]?.limit ? { coverage: `golden sample, nominally ${CDN_PRODUCTS[type].limit}` } : {}),
        tables: type === "MEAN_SPECTRUM_XP" ? tables : tables.map((t) => ({ ...t, rows: t.rows.map((r) => r.map((c) => compact(c))) })),
      },
    };
    const body = JSON.stringify(payload);
    const headers = { "Content-Type": "application/json", "Cache-Control": refresh || truncated || !useCache ? "no-store" : "public, max-age=3600, s-maxage=86400", "X-Cache": xCache };
    // Vercel limits buffered function responses to 4.5 MB; streamed responses are exempt.
    if (body.length > 4_000_000) {
      const bytes = new TextEncoder().encode(body);
      const stream = new ReadableStream<Uint8Array>({
        start(c) {
          for (let i = 0; i < bytes.length; i += 256 * 1024) c.enqueue(bytes.subarray(i, i + 256 * 1024));
          c.close();
        },
      });
      return new NextResponse(stream, { headers });
    }
    return new NextResponse(body, { headers });
  } catch (e) {
    const err = e as UpstreamError;
    const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 502;
    return NextResponse.json({ status: "error", error: err.message || String(e) }, { status, headers: { "Cache-Control": "no-store" } });
  }
}
