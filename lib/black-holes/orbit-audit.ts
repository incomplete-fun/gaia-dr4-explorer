import type { AstroObs } from "../products";
import { wls, type OrbitElements } from "../astro";
import { orbitDesign } from "./stress";

export function transitMeans(raw: AstroObs[]) {
  const groups = new Map<string, AstroObs[]>();
  for (const p of raw)
    if (p.used && p.transit && p.werr > 0 && Number.isFinite(p.werr)) {
      const g = groups.get(p.transit) ?? [];
      g.push(p);
      groups.set(p.transit, g);
    }
  return Array.from(groups.values(), (g) => {
    const weight = g.reduce((s, p) => s + 1 / p.werr ** 2, 0);
    const mean = (f: (p: AstroObs) => number) => g.reduce((s, p) => s + f(p) / p.werr ** 2, 0) / weight;
    return {
      ...g[0],
      t: mean((p) => p.t),
      w: mean((p) => p.w),
      pf: mean((p) => p.pf),
      theta:
        (Math.atan2(
          mean((p) => Math.sin((p.theta * Math.PI) / 180)),
          mean((p) => Math.cos((p.theta * Math.PI) / 180)),
        ) *
          180) /
        Math.PI,
      werr: Math.sqrt(g.length / weight),
    };
  }).sort((a, b) => a.t - b.t);
}
export function phaseCoverage(times: number[], period: number) {
  if (times.length < 2 || !(period > 0)) return null;
  const phase = times.map((t) => (((t / period) % 1) + 1) % 1).sort((a, b) => a - b);
  const gap = Math.max(phase[0] + 1 - phase.at(-1)!, ...phase.slice(1).map((v, i) => v - phase[i]));
  return { gap, cycles: (Math.max(...times) - Math.min(...times)) / period };
}
export function auditOrbit(raw: AstroObs[], el: OrbitElements) {
  const obs = transitMeans(raw);
  if (obs.length < 15) return null;
  const w = obs.map((p) => 1 / p.werr ** 2),
    ys = obs.map((p) => p.w);
  const frequency = 1 / el.period;
  const periods = [
    el.period,
    el.period / 2,
    el.period * 2,
    1 / (frequency + 1 / 365.25),
    1 / Math.abs(frequency - 1 / 365.25),
  ];
  const trials = periods
    .filter((p) => Number.isFinite(p) && p > 0)
    .flatMap((period) => {
      const x = obs.map((p) => orbitDesign(p, { ...el, period })),
        f = wls(x, ys, w);
      return f ? [{ period, chi: f.chi2 }] : [];
    });
  const full = wls(
    obs.map((p) => {
      const th = (p.theta * Math.PI) / 180;
      return [...orbitDesign(p, el), Math.sin(2 * th), Math.cos(2 * th), Math.sin(3 * th), Math.cos(3 * th)];
    }),
    ys,
    w,
  );
  if (trials[0]?.period !== el.period) return null;
  return {
    n: obs.length,
    coverage: phaseCoverage(
      obs.map((p) => p.t),
      el.period,
    )!,
    trials,
    scanDelta: full ? trials[0].chi - full.chi2 : null,
  };
}
