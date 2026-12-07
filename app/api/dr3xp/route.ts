import { NextRequest, NextResponse } from "next/server";
import { CACHE_VERSION, cacheGet, cachePut } from "@/lib/server/cache";
import { isValidSourceId } from "@/lib/ids";

export const runtime = "nodejs";
export const maxDuration = 30;

/**
 * Gaia DR3 mean BP/RP spectrum, externally calibrated and sampled at 400–800 nm in 10 nm steps,
 * from the GAVO Data Center mirror (Heidelberg, table gdr3spec.spectra). ESA's DR4 spectra are only
 * available through its DataLink data server; this gives a real flux-calibrated spectrum independently
 * of that service. The id is a DR3 source_id (the client takes it from dr3_neighbourhood).
 */
const GAVO_TAP = "https://dc.g-vo.org/tap/sync";
const CACHE_DONE = "public, max-age=3600, s-maxage=86400";

export interface Dr3XpResult {
  dr3_source_id: string;
  found: boolean;
  wavelength: number[]; // nm
  flux: number[]; // W m^-2 nm^-1
  flux_error: number[];
  source: string;
}

function reply(body: string, status: number, cc: string, xCache?: string) {
  const headers: Record<string, string> = { "Content-Type": "application/json", "Cache-Control": cc };
  if (xCache) headers["X-Cache"] = xCache;
  return new NextResponse(body, { status, headers });
}

export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id") ?? "";
  if (!isValidSourceId(id)) return reply(JSON.stringify({ status: "error", error: "Invalid source_id" }), 400, "no-store");
  const key = `gavo:${CACHE_VERSION}:dr3xp:${id}`;
  const refresh = req.nextUrl.searchParams.get("refresh") === "1";
  const cc = refresh ? "no-store" : CACHE_DONE;
  const hit = await cacheGet(key, { refresh });
  if (hit) return reply(`{"status":"done","result":${hit.toString("utf8")}}`, 200, cc, "HIT");
  try {
    if (process.env.LOG_UPSTREAM === "1") console.log(`[upstream] gavo dr3xp ${id}`);
    const t0 = Date.now();
    const res = await fetch(GAVO_TAP, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        REQUEST: "doQuery",
        LANG: "ADQL",
        RESPONSEFORMAT: "json",
        QUERY: `SELECT flux, flux_error FROM gdr3spec.spectra WHERE source_id = ${id}`,
      }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!res.ok) throw new Error(`GAVO TAP answered HTTP ${res.status}`);
    const j = (await res.json()) as { params?: { spectral?: { value?: number[] } }; data?: Array<[number[], number[]]> };
    const wl = j.params?.spectral?.value;
    if (!Array.isArray(wl) || !Array.isArray(j.data)) throw new Error("Unexpected response from GAVO TAP");
    const row = j.data[0];
    const result: Dr3XpResult = {
      dr3_source_id: id,
      found: !!row,
      wavelength: row ? wl : [],
      flux: row ? row[0] : [],
      flux_error: row ? row[1] : [],
      source: "GAVO Data Center, gdr3spec.spectra (Gaia DR3 XP sampled mean spectra)",
    };
    const text = JSON.stringify(result);
    await cachePut(key, text, { nRows: result.found ? 1 : 0, fetchMs: Date.now() - t0 });
    return reply(`{"status":"done","result":${text}}`, 200, cc, "MISS");
  } catch (e) {
    const msg = (e as Error).name === "TimeoutError" ? "The GAVO mirror did not answer within 25 s" : (e as Error).message;
    return reply(JSON.stringify({ status: "error", error: msg }), 502, "no-store");
  }
}
