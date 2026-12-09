import { wls } from "../astro";
import { rvsMean } from "../products";
import type { DatalinkResult } from "../types";

const calcium = [
  [850.035, 0.3],
  [854.444, 0.55],
  [866.452, 0.43],
];
const paschen = [
  [846.96, 0.13],
  [850.49, 0.15],
  [854.773, 0.18],
  [860.08, 0.2],
  [866.74, 0.22],
];
export type Template = "Cool star" | "Hot stripped star (H-bearing)" | "Equal-light stellar pair";
const templates: Template[] = ["Cool star", "Hot stripped star (H-bearing)", "Equal-light stellar pair"];
function lineDepth(w: number, velocity: number, lines: number[][], width: number) {
  return lines.reduce(
    (s, [center, depth]) => s + depth * Math.exp(-0.5 * ((w - center * (1 + velocity / 299792.458)) / width) ** 2),
    0,
  );
}
export function absorption(w: number, velocity: number, model: Template) {
  if (model === templates[1]) return lineDepth(w, velocity, paschen, 0.16);
  if (model === templates[2])
    return (lineDepth(w, velocity - 45, calcium, 0.065) + lineDepth(w, velocity + 45, calcium, 0.065)) / 2;
  return lineDepth(w, velocity, calcium, 0.065);
}
export function spectralLimits(dl: DatalinkResult) {
  const spectrum = rvsMean(dl);
  if (!spectrum) return null;
  if (
    spectrum.meta.invalid_radial_velocity === true ||
    spectrum.meta.is_contaminated === true ||
    spectrum.meta.has_spikes === true
  )
    return null;
  const pixels = spectrum.wl.flatMap((w, i) => {
    const y = spectrum.flux[i],
      err = spectrum.err[i];
    return Number.isFinite(w) && y != null && err != null && err > 0 ? [{ w, y, weight: 1 / err ** 2 }] : [];
  });
  if (pixels.length < 100) return null;
  const weight = pixels.map((p) => p.weight),
    y = pixels.map((p) => 1 - p.y);
  const X = pixels.map((p) => [
    1,
    (p.w - 858) / 12,
    absorption(p.w, 0, templates[0]),
    absorption(p.w, 0, templates[1]),
  ]);
  const primary = wls(X, y, weight);
  if (!primary || primary.dof < 1) return null;
  const noise = Math.max(1, Math.sqrt(primary.chi2 / primary.dof));
  const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i] * weight[i], 0);
  const speeds = [-220, -180, -140, -100, -60, 60, 100, 140, 180, 220];
  return templates.map((model) => {
    // Project away the primary and continuum before scanning Doppler shifts.
    const filters = speeds.map(
      (v) =>
        wls(
          X,
          pixels.map((p) => absorption(p.w, v, model)),
          weight,
        )!.resid,
    );
    const norm = filters.map((f) => Math.sqrt(dot(f, f)) * noise);
    const observed = filters.map((f, i) => dot(f, primary.resid) / norm[i]);
    const cross = filters.map((injected) => filters.map((f, i) => dot(injected, f) / norm[i]));
    const peak = Math.max(...observed);
    let limit: number | null = null;
    for (const fraction of [0.01, 0.02, 0.03, 0.05, 0.075, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5]) {
      const recovered = cross.filter((row, j) => {
        const z = row.map((s, i) => (1 - fraction) * observed[i] + fraction * s);
        const best = z.indexOf(Math.max(...z));
        return best === j && z[best] >= 5;
      }).length;
      if (recovered >= 9) {
        limit = fraction;
        break;
      }
    }
    return {
      model,
      limit: peak >= 5 ? null : limit,
      peak,
      velocity: speeds[observed.indexOf(peak)],
      pixels: pixels.length,
    };
  });
}
