import { NextRequest, NextResponse } from "next/server";
import { DR4_TABLE_NAMES, DR4_TABLES, PROBE_PARTS, probeCounts, probeTables } from "@/lib/tables";
import { isValidJobId, submitJob, waitForJob, UpstreamError } from "@/lib/server/tap";
import { CACHE_VERSION, cacheGet, cachePut, cacheRead, claimJob, keyForJob, noteLookup, releaseJob, releaseSubmission, setPendingJob } from "@/lib/server/cache";
import { createHash } from "node:crypto";
import { imageQuery } from "@/lib/crowded-images";
import { discoveryQuery } from "@/lib/discover";
import { planetQuery } from "@/lib/planets";
import { binarySample,orbitBatch } from "@/lib/black-holes/search";
import { trendQuery } from "@/lib/black-holes/trends";
import { asteroidQuery } from "@/lib/asteroids";
import { dustQuery } from "@/lib/dust";
import { availabilityQuery } from "@/lib/observing-lists";
import { sampleDetailsQuery, twinSampleQuery } from "@/lib/sky-samples";
import { comparisonIds } from "@/lib/compare";
import { CONE_RADII_ARCMIN } from "@/lib/search";
import { isValidSourceId } from "@/lib/ids";
import type { TableResult } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

const SERVER_WAIT_MS = 9000;
// DR4 is a frozen release: a finished result never changes, so let the CDN keep it.
// DR4 is static, but cached answers can be replaced by a "reload" (refresh=1), so shared copies expire after a day.
const CACHE_DONE = "public, max-age=3600, s-maxage=86400";

function num(v: string | null, lo: number, hi: number): number | null {
  if (v == null || v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= lo && n <= hi ? n : null;
}

const probeKeyPrefix = `tap:${CACHE_VERSION}:probe:`;

/** Build ADQL from a fixed preset (the client can never send raw ADQL) plus its cache key. */
function buildQuery(sp: URLSearchParams): { adql: string; key: string } {
  const preset = sp.get("preset");
  const catalogueQuery = { "bh-sample":binarySample, "bh-orbits":orbitBatch, discover: discoveryQuery, images: imageQuery, planets: planetQuery,
    "bh-trends":trendQuery,"bh-complete":trendQuery,"bh-accel":trendQuery,
    availability: availabilityQuery, "dust-sample": dustQuery, "twins-sample": twinSampleQuery, "image-sample": (p:URLSearchParams)=>discoveryQuery(p,true),
    "dust-values": sampleDetailsQuery, "xp-available": sampleDetailsQuery, "image-available": sampleDetailsQuery,
    asteroids: asteroidQuery, "asteroid-track": asteroidQuery, "asteroid-spectrum": asteroidQuery };
  if (preset && Object.hasOwn(catalogueQuery,preset)) {
    try {
      const adql = catalogueQuery[preset as keyof typeof catalogueQuery](sp);
      return { adql, key: `tap:${CACHE_VERSION}:${preset}:${createHash("sha256").update(adql).digest("hex")}` };
    } catch (e) { throw new UpstreamError((e as Error).message, 400); }
  }
  if (preset === "microlensing") return {adql:"SELECT * FROM gaiadr4.vari_microlensing ORDER BY source_id",key:`tap:${CACHE_VERSION}:microlensing`};
  if (preset === "black-holes") return {adql:"SELECT * FROM gaiadr4.bh_two_body_orbit ORDER BY gaia_black_hole_candidate_id",key:`tap:${CACHE_VERSION}:black-holes`};
  if (preset === "table") {
    const table = sp.get("table") ?? "";
    const id = sp.get("id") ?? "";
    if (!DR4_TABLE_NAMES.has(table)) throw new UpstreamError(`Unknown table: ${table}`, 400);
    if (!isValidSourceId(id)) throw new UpstreamError("Invalid source_id", 400);
    return { adql: `SELECT * FROM gaiadr4.${table} WHERE source_id = ${id}`, key: `tap:${CACHE_VERSION}:table:${table}:${id}` };
  }
  if (preset === "compare") {
    let ids: string[];
    try { ids = comparisonIds(sp.get("ids") ?? "").sort(); }
    catch (error) { throw new UpstreamError((error as Error).message, 400); }
    const fields = "source_id, parallax, parallax_error, pmra, pmra_error, pmdec, pmdec_error, radial_velocity, radial_velocity_error, phot_g_mean_mag, phot_g_mean_flux, phot_g_mean_flux_error, bp_rp";
    return {
      adql: `SELECT ${fields} FROM gaiadr4.gaia_source WHERE source_id IN (${ids.join(",")})`,
      key: `tap:${CACHE_VERSION}:compare:${ids.join(",")}`,
    };
  }
  if (preset === "environment") {
    const id = sp.get("id") ?? "";
    if (!isValidSourceId(id)) throw new UpstreamError("Invalid parent source ID",400);
    return {adql:`SELECT source_id, ra, dec FROM gaiadr4.gaia_source_environment WHERE parent_source_id = ${id}`,
      key:`tap:${CACHE_VERSION}:environment:${id}`};
  }
  if (preset === "release-report") {
    const id = sp.get("id") ?? "";
    if (!isValidSourceId(id)) throw new UpstreamError("Invalid DR3 source_id", 400);
    const fields = ["ref_epoch", "ra", "dec", "parallax", "parallax_error", "pmra", "pmra_error",
      "pmdec", "pmdec_error", "phot_g_mean_mag", "phot_g_mean_flux_over_error"];
    const paired = fields.flatMap(f => ["a", "b"].map(alias => `${alias}.${f} AS ${alias}_${f}`));
    return { adql: `SELECT n.source_id, ${paired.join(", ")} FROM gaiadr4.dr3_neighbourhood AS n
      JOIN gaiadr3.gaia_source AS a ON a.source_id = n.dr3_source_id
      LEFT OUTER JOIN gaiadr4.gaia_source AS b ON b.source_id = n.source_id
      WHERE n.dr3_source_id = ${id} ORDER BY n.angular_distance`, key: `tap:${CACHE_VERSION}:release-report:${id}` };
  }
  if (preset === "dr3") {
    const id = sp.get("id") ?? "";
    if (!isValidSourceId(id)) throw new UpstreamError("Invalid DR3 source_id", 400);
    return {
      adql: `SELECT source_id, angular_distance, magnitude_difference, probable_match FROM gaiadr4.dr3_neighbourhood WHERE dr3_source_id = ${id} ORDER BY angular_distance`,
      key: `tap:${CACHE_VERSION}:dr3:${id}`,
    };
  }
  if (preset === "probe") {
    const id = sp.get("id") ?? "";
    if (!isValidSourceId(id)) throw new UpstreamError("Invalid source_id", 400);
    // Without `part` (pages opened before the probe was split) the whole list is still counted in one job.
    const part = num(sp.get("part"), 0, PROBE_PARTS - 1);
    if (sp.has("part") && !Number.isInteger(part)) throw new UpstreamError("Invalid probe part", 400);
    const adql = (part == null ? DR4_TABLES : probeTables(part)).map(
      (t) => `SELECT '${t.name}' AS table_name, COUNT(*) AS n FROM gaiadr4.${t.name} WHERE source_id = ${id}`,
    ).join(" UNION ALL ");
    return { adql, key: `${probeKeyPrefix}${id}${part == null ? "" : `:${part}`}` };
  }
  if (preset === "cone") {
    const raIn = num(sp.get("ra"), 0, 360);
    const decIn = num(sp.get("dec"), -90, 90);
    const rIn = num(sp.get("r"), 0.001, 0.25);
    const rArcmin = rIn == null ? null : CONE_RADII_ARCMIN.find((x) => Math.abs(x / 60 - rIn) < 1e-4);
    if (raIn == null || decIn == null || rArcmin == null) throw new UpstreamError("Invalid cone parameters", 400);
    // Quantise the centre to 1e-6 deg (3.6 mas) so the query and its cache key agree exactly.
    const ra = raIn.toFixed(6);
    const dec = decIn.toFixed(6);
    const r = (rArcmin / 60).toFixed(6);
    const adql =
      `SELECT TOP 3000 source_id, ra, dec, parallax, parallax_error, pmra, pmdec, phot_g_mean_mag, bp_rp, ruwe, ` +
      `radial_velocity, DISTANCE(POINT(${ra}, ${dec}), POINT(ra, dec)) * 3600 AS sep_arcsec ` +
      `FROM gaiadr4.gaia_source WHERE 1 = CONTAINS(POINT(ra, dec), CIRCLE(${ra}, ${dec}, ${r})) ` +
      `ORDER BY sep_arcsec`;
    return { adql, key: `tap:${CACHE_VERSION}:cone:${ra}:${dec}:${rArcmin}` };
  }
  if (preset === "neuron") {
    // Prototype XP spectrum of the self-organised-map neuron a source was assigned to (ap_class).
    const som = sp.get("som");
    const nid = sp.get("id") ?? "";
    if ((som !== "uca" && som !== "oa") || !/^\d{1,19}$/.test(nid)) throw new UpstreamError("Invalid neuron parameters", 400);
    const adql =
      `SELECT som_id, neuron_id, neuron_row_index, neuron_column_index, xp_spectrum_prototype_wavelength, xp_spectrum_prototype_flux ` +
      `FROM gaiadr4.${som}_neuron_xp_spectra WHERE neuron_id = ${nid} ORDER BY xp_spectrum_prototype_wavelength`;
    return { adql, key: `tap:${CACHE_VERSION}:neuron:${som}:${nid}` };
  }
  throw new UpstreamError("Unknown preset", 400);
}

function json(body: string, status: number, cacheControl: string, xCache?: string) {
  const headers: Record<string, string> = { "Content-Type": "application/json", "Cache-Control": cacheControl };
  if (xCache) headers["X-Cache"] = xCache;
  return new NextResponse(body, { status, headers });
}
const done = (resultJson: string, cc: string, xCache: string) => json(`{"status":"done","result":${resultJson}}`, 200, cc, xCache);
const pending = (job: string | null) => json(JSON.stringify({ status: "pending", job }), 202, "no-store");

/** Probe keys are `<prefix><source_id>` for the whole table list or `<prefix><source_id>:<part>` for one slice. */
function splitProbeKey(key: string) {
  const [id, part] = key.slice(probeKeyPrefix.length).split(":");
  return { id, tables: part === undefined ? DR4_TABLES : probeTables(Number(part)), isPart: part !== undefined };
}
async function cachedResult(key: string, refresh: boolean): Promise<Buffer | null> {
  if (!key.startsWith(probeKeyPrefix)) return cacheGet(key, { refresh });
  const { id, tables, isPart } = splitProbeKey(key);
  const hit = await cacheRead(key, (raw) => {
    probeCounts(JSON.parse(raw.toString("utf8")), tables);
    return raw;
  }, { refresh });
  if (hit || !isPart) return hit;
  // Sources looked up before the probe was split have one cached answer for all tables: take this part's rows from it.
  return cacheRead(probeKeyPrefix + id, (raw) => {
    const whole = JSON.parse(raw.toString("utf8")) as TableResult;
    const counts = probeCounts(whole);
    const rows = tables.map((t) => [t.name, counts[t.name]]);
    return Buffer.from(JSON.stringify({ columns: whole.columns, rows }));
  }, { refresh });
}

/** Serialise once, store under `key` (if known) and release the pending claim. */
async function store(key: string | null, job: string, result: TableResult, startedAt: number | null): Promise<string> {
  const text = JSON.stringify(result);
  if (key) {
    await cachePut(key, text, { job, nRows: result.rows.length, fetchMs: startedAt == null ? null : Date.now() - startedAt });
    await releaseJob(key, job);
  }
  return text;
}

/** Wait on an archive job; a failed or aborted job frees its claim so a retry submits a fresh one. */
async function wait(job: string, key: string | null) {
  try {
    const { result } = await waitForJob(job, SERVER_WAIT_MS);
    if (result && key?.startsWith(probeKeyPrefix)) {
      try {
        probeCounts(result, splitProbeKey(key).tables);
      } catch (error) {
        await releaseJob(key, job);
        throw error;
      }
    }
    return result;
  } catch (e) {
    if (key && e instanceof UpstreamError && [404, 410, 422].includes(e.status)) await releaseJob(key, job);
    throw e;
  }
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  try {
    // Polling an archive job that an earlier request started.
    const jobParam = sp.get("job");
    if (jobParam) {
      if (!isValidJobId(jobParam)) throw new UpstreamError("Invalid job id", 400);
      const info = await keyForJob(jobParam);
      const key = info?.key ?? null;
      const result = await wait(jobParam, key);
      if (!result) return pending(jobParam);
      return done(await store(key, jobParam, result, info?.submittedAt ?? null), "private, max-age=86400", "MISS");
    }

    const { adql, key } = buildQuery(sp);
    // refresh=1 ("Reload all"): ignore a cached answer older than REFRESH_MIN_AGE_MS and overwrite it.
    const refresh = sp.get("refresh") === "1";
    const cc = refresh ? "no-store" : CACHE_DONE;
    // Every page load starts with the catalogue probe: count its first part as a lookup of that source.
    if (sp.get("preset") === "probe" && Number(sp.get("part") ?? 0) === 0 && sp.get("poll") !== "1") noteLookup(sp.get("id")!);
    const hit = await cachedResult(key, refresh);
    if (hit) return done(hit.toString("utf8"), cc, "HIT");

    // One archive job per query: if another visitor is already running it, share that job.
    const claim = await claimJob(key);
    if (!claim.owner) return pending(claim.job);
    if (claim.claimedAt !== null) {
      // Another job may have finished between our initial miss and this successful claim.
      const again = await cachedResult(key, refresh);
      if (again) {
        await releaseSubmission(key, claim.claimedAt);
        return done(again.toString("utf8"), cc, "HIT");
      }
    }

    let job: string;
    const startedAt = Date.now();
    try {
      job = await submitJob(adql);
    } catch (e) {
      if (claim.claimedAt !== null) await releaseSubmission(key, claim.claimedAt);
      throw e;
    }
    if (claim.claimedAt !== null) await setPendingJob(key, claim.claimedAt, job);
    const ownedKey = claim.claimedAt === null ? null : key;
    const result = await wait(job, key);
    if (!result) return pending(job);
    return done(await store(ownedKey, job, result, startedAt), cc, "MISS");
  } catch (e) {
    const err = e as UpstreamError;
    const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 502;
    return json(JSON.stringify({ status: "error", error: err.message || String(e) }), status, "no-store");
  }
}
