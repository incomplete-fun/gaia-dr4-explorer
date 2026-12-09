import { GAIA_T0_JD, num } from "../astro";
import type { FluxPoint } from "./lens-fit";

export type SurveyCurve = { oid: string; distance: number; points: FluxPoint[] };

export function surveyURL(ra: number, dec: number, start: number, end: number) {
  if (
    ![ra, dec, start, end].every(Number.isFinite) ||
    ra < 0 ||
    ra >= 360 ||
    Math.abs(dec) > 90 ||
    start < 50000 ||
    end > 80000 ||
    end <= start ||
    end - start > 3001
  )
    throw Error("Invalid position or MJD interval.");
  const url = new URL("https://irsa.ipac.caltech.edu/cgi-bin/ZTF/nph_light_curves");
  url.search = new URLSearchParams({
    POS: `CIRCLE ${ra} ${dec} ${1 / 3600}`,
    TIME: `${start} ${end}`,
    BANDNAME: "r",
    BAD_CATFLAGS_MASK: "65535",
    FORMAT: "csv",
  }).toString();
  return url;
}
export function surveyCurves(csv: string, ra: number, dec: number): SurveyCurve[] {
  const lines = csv.trim().split(/\r?\n/),
    head =
      lines
        .shift()
        ?.trim()
        .split(",")
        .map((s) => s.trim().toLowerCase()) ?? [];
  const cols = ["oid", "hjd", "mag", "magerr", "catflags", "ra", "dec", "filtercode"].map((s) => head.indexOf(s));
  if (cols.includes(-1)) throw Error("IRSA returned an unrecognised light-curve response.");
  const curves = new Map<string, { points: FluxPoint[]; offset: number }>();
  for (const line of lines) {
    const fields = line.split(",").map((s) => s.trim()),
      [oid, date, magnitude, uncertainty, flag, r, d, band] = cols.map((i) => fields[i]);
    const hjd = num(date),
      mag = num(magnitude),
      err = num(uncertainty),
      rowRA = num(r),
      rowDec = num(d);
    if (
      !/^\d+$/.test(oid) ||
      !hjd ||
      hjd < 2.4e6 ||
      mag === null ||
      !err ||
      err <= 0 ||
      num(flag) !== 0 ||
      rowRA === null ||
      rowDec === null
    )
      continue;
    const flux = 10 ** (-0.4 * (mag - 18)),
      g = curves.get(oid) ?? { points: [], offset: 0 };
    // IRSA HJD(UTC). Approximate barycentric TCB using the leap-second and secular terms for the ZTF era.
    const t = hjd - GAIA_T0_JD + 69.184 / 86400 + 1.550519768e-8 * (hjd - 2443144.5);
    g.points.push({ t, flux, error: ((flux * Math.LN10) / 2.5) * err, band: "ZTF " + band + " " + oid });
    g.offset +=
      3600 * Math.hypot((((rowRA - ra + 540) % 360) - 180) * Math.cos((dec * Math.PI) / 180), rowDec - dec);
    curves.set(oid, g);
  }
  return [...curves]
    .map(([oid, g]) => ({ oid, points: g.points.sort((a, b) => a.t - b.t), distance: g.offset / g.points.length }))
    .sort((a, b) => a.distance - b.distance);
}
export function importedFlux(text: string): FluxPoint[] {
  const lines = text.trim().split(/\r?\n/);
  if (lines.shift()?.trim() !== "bjd_tcb,flux,error,band")
    throw Error("Expected columns bjd_tcb,flux,error,band.");
  if (!lines.length || lines.length > 20000) throw Error("Supply 1–20,000 flux measurements.");
  return lines.map((line, i) => {
    const [t, f, e, band, ...extra] = line.split(",").map((s) => s.trim()),
      date = num(t),
      flux = num(f),
      error = num(e);
    if (extra.length || !date || date < 2e6 || date > 3e6 || flux === null || !error || error <= 0 || !band)
      throw Error("Invalid photometry on line " + (i + 2));
    return { t: date - GAIA_T0_JD, flux, error, band: "Uploaded " + band };
  });
}
