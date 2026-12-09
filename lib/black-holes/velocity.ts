import { jyearToGaiaTime, num, rvModel, wls, type OrbitElements } from "../astro";
import { skyElements } from "./mass";
import type { EpochRv } from "../products";
import type { Row } from "../types";
export function skyOrbit(row: Row) {
  const elements = skyElements(row),
    period = num(row.period),
    dt = num(row.t_periastron),
    e = num(row.eccentricity),
    plx = num(row.parallax);
  if (!elements || !period || period <= 0 || dt === null || e === null || e < 0 || e >= 1 || !plx || plx <= 0)
    return null;
  const el: OrbitElements = {
    period,
    e,
    tPeri: jyearToGaiaTime(num(row.ref_epoch) ?? 2017.5) + dt,
    omegaDeg: elements.omega,
  };
  const k =
    (2 * Math.PI * 149597870.7 * (elements.a0 / plx) * Math.sin((elements.inc * Math.PI) / 180)) /
    (86400 * period * Math.sqrt(1 - e * e));
  return { el, k, joint: /spectro/i.test(String(row.solution_type)) };
}
export function compareVelocity(orbit: NonNullable<ReturnType<typeof skyOrbit>>, rv: EpochRv) {
  const points = rv.t.flatMap((t, i) =>
    rv.outlier[i] || !(rv.err[i] > 0) ? [] : [{ t, v: rv.rv[i], err: rv.err[i] }],
  );
  if (points.length < 4) return null;
  const { el, k } = orbit,
    weights = points.map((p) => 1 / p.err ** 2),
    v = points.map((p) => p.v);
  const alts = (orbit.joint ? [1] : [1, -1])
    .map((sign) => {
      const pred = points.map((p) => rvModel(p.t, el, sign * k, 0));
      const offset = wls(
        points.map(() => [1]),
        v.map((y, i) => y - pred[i]),
        weights,
      )!;
      return { sign, gamma: offset.beta[0], chi2: offset.chi2, resid: offset.resid };
    })
    .sort((a, b) => a.chi2 - b.chi2);
  const basis = (t: number) => [
    1,
    rvModel(t, { ...el, omegaDeg: 0 }, 1, 0),
    rvModel(t, { ...el, omegaDeg: 90 }, 1, 0),
  ];
  const free = wls(
    points.map((p) => basis(p.t)),
    v,
    weights,
  );
  if (!free) return null;
  const amplitude = Math.hypot(free.beta[1], free.beta[2]),
    best = alts[0];
  const phase = (t: number) => ((((t - el.tPeri) / el.period) % 1) + 1) % 1;
  // RV peaks at true anomaly −ω. Convert to mean anomaly to compare the time of the two maxima.
  const peakPhase = (omega: number) => {
    const E =
      2 * Math.atan2(Math.sqrt(1 - el.e) * Math.sin(-omega / 2), Math.sqrt(1 + el.e) * Math.cos(-omega / 2));
    return (E - el.e * Math.sin(E)) / (2 * Math.PI);
  };
  const measured = peakPhase(Math.atan2(free.beta[2], free.beta[1]));
  const predicted = peakPhase(((el.omegaDeg ?? 0) * Math.PI) / 180 + (best.sign < 0 ? Math.PI : 0));
  const peakOffset = measured - predicted - Math.round(measured - predicted);
  return {
    points,
    best,
    amplitude,
    peakOffset,
    phase,
    freeCurve: (t: number) => basis(t).reduce((sum, x, i) => sum + x * free.beta[i], 0),
    skyCurve: (t: number) => rvModel(t, el, k * best.sign, best.gamma),
    rms: Math.sqrt(best.resid.reduce((sum, x) => sum + x * x, 0) / points.length),
  };
}
