// Normalise DataLink products into plain arrays for plotting.
// Products are requested with DATA_STRUCTURE=DATAMODEL_GAIA (columns as in the DR4 data model), but the
// readers also accept the IVOA-style "one row per band" layout in case the server answers with that.

import type { DatalinkResult, Row, TableResult } from "./types";
import { rowsAsObjects } from "./types";
import { num, tcbNsToGaiaTime } from "./astro";

function pickTable(dl: DatalinkResult | null, need: string[]): TableResult | null {
  if (!dl) return null;
  let best: TableResult | null = null;
  for (const t of dl.tables) {
    const names = new Set(t.columns.map((c) => c.name.toLowerCase()));
    if (need.some((n) => names.has(n)) && (!best || t.rows.length > best.rows.length)) best = t;
  }
  return best ?? dl.tables[0] ?? null;
}

function lower(r: Row): Row {
  const o: Row = {};
  for (const [k, v] of Object.entries(r)) o[k.toLowerCase()] = v;
  return o;
}

const arr = (v: unknown): (number | null)[] => (Array.isArray(v) ? v.map((x) => num(x)) : []);

// ---------------------------------------------------------------- epoch photometry
export interface BandSeries {
  transit: (string | null)[];
  t: number[];
  mag: number[];
  flux: number[];
  fluxErr: (number | null)[];
  magErr: number[];
  rejected: boolean[];
}
export type EpochPhot = Record<"G" | "BP" | "RP", BandSeries> & {
  /** Per-transit triplets (only for the Gaia data-model layout) for colour–magnitude evolution. */
  transits: Array<{ t: number; g: number; bp: number; rp: number }>;
};

const ZP = { G: 25.6874, BP: 25.3385, RP: 24.7479 }; // DR3 Vega zero points, used only if mag is missing

function emptySeries(): BandSeries {
  return { transit: [], t: [], mag: [], flux: [], fluxErr: [], magErr: [], rejected: [] };
}

function push(s: BandSeries, t: number | null, mag: number | null, flux: number | null, ferr: number | null, rejected: boolean, band: keyof typeof ZP, transit: unknown) {
  if (t == null) return;
  let m = mag;
  if (m == null && flux != null && flux > 0) m = ZP[band] - 2.5 * Math.log10(flux);
  if (m == null) return;
  s.transit.push(transitKey(transit));
  s.t.push(t);
  s.mag.push(m);
  s.flux.push(flux ?? NaN);
  s.fluxErr.push(ferr);
  s.magErr.push(flux && ferr ? (2.5 / Math.LN10) * (ferr / flux) : NaN);
  s.rejected.push(rejected);
}

export function transitKey(value: unknown): string | null {
  if (typeof value === "string" && /^\d+$/.test(value)) return value;
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? String(value) : null;
}

/** Keep all rows from this visit, including separate CCD or photometer tables. */
export function visitProduct(dl: DatalinkResult, id: string): DatalinkResult {
  return { ...dl, tables: dl.tables.map(table => {
    const index = table.columns.findIndex(c => c.name.toLowerCase() === "transit_id");
    return { ...table, rows: index < 0 ? [] : table.rows.filter(row => transitKey(row[index]) === id) };
  }).filter(table => table.rows.length > 0) };
}

export function epochPhotometry(dl: DatalinkResult | null): EpochPhot | null {
  const t = pickTable(dl, ["g_obs_time", "band", "g_transit_time"]);
  if (!t || !t.rows.length) return null;
  const out: EpochPhot = { G: emptySeries(), BP: emptySeries(), RP: emptySeries(), transits: [] };
  const rows = rowsAsObjects(t).map(lower);
  if ("band" in rows[0]) {
    for (const r of rows) {
      const band = String(r.band).toUpperCase() as "G" | "BP" | "RP";
      if (band !== "G" && band !== "BP" && band !== "RP") continue;
      const rej = r.rejected_by_photometry === true || r.rejected_by_variability === true;
      push(out[band], num(r.time), num(r.mag), num(r.flux), num(r.flux_error), rej, band, r.transit_id);
    }
    return out;
  }
  for (const r of rows) {
    const rej = (key: string) => r[key] === true;
    push(out.G, num(r.g_obs_time ?? r.g_transit_time), num(r.g_mag ?? r.g_transit_mag), num(r.g_flux ?? r.g_transit_flux), num(r.g_flux_error ?? r.g_transit_flux_error), rej("g_rejected") || rej("rejected_by_photometry"), "G", r.transit_id);
    push(out.BP, num(r.bp_obs_time), num(r.bp_mag), num(r.bp_flux), num(r.bp_flux_error), rej("bp_rejected"), "BP", r.transit_id);
    push(out.RP, num(r.rp_obs_time), num(r.rp_mag), num(r.rp_flux), num(r.rp_flux_error), rej("rp_rejected"), "RP", r.transit_id);
    const tg = num(r.g_obs_time);
    const g = num(r.g_mag);
    const bp = num(r.bp_mag);
    const rp = num(r.rp_mag);
    if (tg != null && g != null && bp != null && rp != null) out.transits.push({ t: tg, g, bp, rp });
  }
  return out;
}

// ---------------------------------------------------------------- epoch radial velocities
export interface EpochRv {
  t: number[];
  rv: number[];
  err: number[];
  outlier: boolean[];
  vbroad: (number | null)[];
  grvs: (number | null)[];
  transit: string[];
}
export function epochRv(dl: DatalinkResult | null): EpochRv | null {
  const t = pickTable(dl, ["radial_velocity", "obs_time_rv"]);
  if (!t || !t.rows.length) return null;
  const out: EpochRv = { t: [], rv: [], err: [], outlier: [], vbroad: [], grvs: [], transit: [] };
  for (const r0 of rowsAsObjects(t)) {
    const r = lower(r0);
    const tt = num(r.obs_time_rv ?? r.rv_obs_time ?? r.time);
    const v = num(r.radial_velocity ?? r.radial_velocity_primary);
    if (tt == null || v == null) continue;
    out.t.push(tt);
    out.rv.push(v);
    out.err.push(num(r.radial_velocity_error ?? r.radial_velocity_primary_error) ?? NaN);
    const op = num(r.rv_outlier_probability);
    out.outlier.push(r.rv_validity_flag === false || (op != null && op > 0.5) || (num(r.outlier_status) ?? 0) > 0);
    out.vbroad.push(num(r.vbroad));
    out.grvs.push(num(r.grvs_mag));
    out.transit.push(String(r.transit_id ?? ""));
  }
  return out;
}

export interface DoubleRvPoint {
  time: number;
  component: "primary" | "secondary";
  rv: number;
  error: number | null;
  flagged: boolean;
  ordered: boolean;
}

export function doubleEpochRv(dl: DatalinkResult | null): DoubleRvPoint[] {
  const points: DoubleRvPoint[] = [];
  for (const table of dl?.tables ?? []) {
    for (const row of rowsAsObjects(table)) {
      const r = lower(row);
      const time = num(r.obs_time_rv);
      if (time == null) continue;
      for (const component of ["primary", "secondary"] as const) {
        // RVS columns are per-transit labels. Apply the NSS exchange to the entire measurement.
        const column = r.is_reordered === true ? (component === "primary" ? "secondary" : "primary") : component;
        const rv = num(r[`radial_velocity_${column}`]);
        if (rv == null) continue;
        points.push({ time, component, rv, error: num(r[`radial_velocity_${column}_error`]),
          flagged: r[`rv_validity_flag_${column}`] === false, ordered: typeof r.is_reordered === "boolean" });
      }
    }
  }
  return points;
}

// ---------------------------------------------------------------- RVS spectra
export const RVS_WAVELENGTH = Array.from({ length: 961 }, (_, i) => 846 + i * 0.025); // nm, DR4 data model

export function rvsMean(dl: DatalinkResult | null): { wl: number[]; flux: (number | null)[]; err: (number | null)[]; meta: Row } | null {
  const t = pickTable(dl, ["flux"]);
  if (!t || !t.rows.length) return null;
  const r = lower(rowsAsObjects(t)[0]);
  if (Array.isArray(r.flux)) {
    const flux = arr(r.flux);
    const wl = Array.isArray(r.wavelength) ? arr(r.wavelength).map((x) => x ?? NaN) : RVS_WAVELENGTH.slice(0, flux.length);
    return { wl, flux, err: arr(r.flux_error), meta: r };
  }
  // long format: one row per wavelength
  const rows = rowsAsObjects(t).map(lower);
  return {
    wl: rows.map((x) => num(x.wavelength) ?? NaN),
    flux: rows.map((x) => num(x.flux)),
    err: rows.map((x) => num(x.flux_error)),
    meta: {},
  };
}

export function rvsEpoch(dl: DatalinkResult | null): Array<{ t: number; flux: (number | null)[]; transit: string }> {
  const t = pickTable(dl, ["flux", "obs_time_rv"]);
  if (!t) return [];
  return rowsAsObjects(t)
    .map(lower)
    .filter((r) => Array.isArray(r.flux))
    .map((r) => ({ t: num(r.obs_time_rv) ?? NaN, flux: arr(r.flux), transit: String(r.transit_id ?? "") }))
    .sort((a, b) => a.t - b.t);
}

// ---------------------------------------------------------------- XP
export interface XpCoeffs {
  bp: { coef: (number | null)[]; err: (number | null)[]; nRelevant: number | null };
  rp: { coef: (number | null)[]; err: (number | null)[]; nRelevant: number | null };
  meta: Row;
}
export function xpMean(dl: DatalinkResult | null): XpCoeffs | null {
  const t = pickTable(dl, ["bp_coefficients"]);
  if (!t || !t.rows.length) return null;
  const r = lower(rowsAsObjects(t)[0]);
  if (!Array.isArray(r.bp_coefficients) && !Array.isArray(r.rp_coefficients)) return null;
  return {
    bp: { coef: arr(r.bp_coefficients), err: arr(r.bp_coefficient_errors), nRelevant: num(r.bp_n_relevant_bases) },
    rp: { coef: arr(r.rp_coefficients), err: arr(r.rp_coefficient_errors), nRelevant: num(r.rp_n_relevant_bases) },
    meta: r,
  };
}

export interface XpEpoch {
  t: number;
  bpPw: (number | null)[];
  bpFlux: (number | null)[];
  rpPw: (number | null)[];
  rpFlux: (number | null)[];
}
export function xpEpoch(dl: DatalinkResult | null): XpEpoch[] {
  const t = pickTable(dl, ["bp_flux", "rp_flux"]);
  if (!t) return [];
  return rowsAsObjects(t)
    .map(lower)
    .map((r) => ({
      t: num(r.bp_obs_time) ?? num(r.rp_obs_time) ?? NaN,
      bpPw: arr(r.bp_pseudo_wavelength),
      bpFlux: arr(r.bp_flux),
      rpPw: arr(r.rp_pseudo_wavelength),
      rpFlux: arr(r.rp_flux),
    }))
    .filter((e) => e.bpFlux.length || e.rpFlux.length)
    .sort((a, b) => a.t - b.t);
}

// ---------------------------------------------------------------- epoch astrometry
export interface AstroObs {
  t: number; // Gaia time, days
  w: number; // AL local plane coordinate, mas
  werr: number;
  theta: number; // scan position angle, deg
  pf: number; // AL parallax factor
  used: boolean;
  transit: string;
}
export function epochAstrometry(dl: DatalinkResult | null): { obs: AstroObs[]; ra0: number | null; dec0: number | null } | null {
  const t = pickTable(dl, ["centroid_pos_al"]);
  if (!t || !t.rows.length) return null;
  const obs: AstroObs[] = [];
  let ra0: number | null = null;
  let dec0: number | null = null;
  for (const r0 of rowsAsObjects(t)) {
    const r = lower(r0);
    ra0 ??= num(r.ra0);
    dec0 ??= num(r.dec0);
    const times = Array.isArray(r.obs_time_tcb) ? r.obs_time_tcb : [r.obs_time_tcb];
    const ws = Array.isArray(r.centroid_pos_al) ? r.centroid_pos_al : [r.centroid_pos_al];
    const es = Array.isArray(r.centroid_pos_error_al) ? r.centroid_pos_error_al : [r.centroid_pos_error_al];
    const th = Array.isArray(r.scan_pos_angle) ? r.scan_pos_angle : [r.scan_pos_angle];
    const used = Array.isArray(r.used_by_agis_al) ? r.used_by_agis_al : [r.used_by_agis_al];
    const pf = num(r.parallax_factor_al);
    if (pf == null) continue;
    for (let i = 0; i < ws.length; i++) {
      const tt = num(times[i]);
      const w = num(ws[i]);
      const e = num(es[i]);
      const a = num(th[i]);
      if (tt == null || w == null || a == null) continue;
      obs.push({ t: tcbNsToGaiaTime(tt), w, werr: e ?? NaN, theta: a, pf, used: used[i] === true, transit: String(r.transit_id ?? "") });
    }
  }
  return { obs, ra0, dec0 };
}

// ---------------------------------------------------------------- MCMC
export function mcmcSamples(dl: DatalinkResult | null): Record<string, number[]> | null {
  const t = pickTable(dl, ["teff", "distancepc"]);
  if (!t || !t.rows.length) return null;
  const rows = rowsAsObjects(t).map(lower);
  const out: Record<string, number[]> = {};
  if (rows.length === 1) {
    for (const [k, v] of Object.entries(rows[0])) {
      if (Array.isArray(v)) out[k] = v.map((x) => num(x)).filter((x): x is number => x != null);
    }
  } else {
    // one row per sample
    for (const c of t.columns) {
      const k = c.name.toLowerCase();
      if (["source_id", "solution_id", "nsamples"].includes(k)) continue;
      const vals = rows.map((r) => num(r[k])).filter((x): x is number => x != null);
      if (vals.length) out[k] = vals;
    }
  }
  return Object.keys(out).length ? out : null;
}
