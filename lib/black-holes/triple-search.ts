import { rvModel, wls } from "../astro";
import { leastSquares } from "./least-squares";
import type { GroundRV } from "./followup";
import { tripleSignal, type Inner, type Outer } from "./three-body";
import { visibleTimes } from "./planner";

type Site = { ra: number; dec: number; lat: number; lon: number; start: string };
export function testTriples(
  raw: GroundRV[],
  initial: Outer,
  mStar: number,
  mDark: number,
  innerPeriod: number,
  site: Site | null,
) {
  const usable = raw
    .filter((p) => p.error > 0 && Number.isFinite(p.error) && Number.isFinite(p.rv) && Number.isFinite(p.time))
    .sort((a, b) => a.time - b.time);
  const calibrated = new Set(usable.filter((p) => p.use !== "held-out").map((p) => p.instrument));
  const points = usable.filter((p) => calibrated.has(p.instrument));
  const groups = [...calibrated],
    training = points.map((p) => p.use !== "held-out");
  for (const instrument of groups) {
    const indices = points.map((p, i) => (p.instrument === instrument ? i : -1)).filter((i) => i >= 0);
    if (!indices.some((i) => !training[i]) && indices.length >= 4)
      for (const i of indices.slice(-Math.floor(indices.length / 4))) training[i] = false;
  }
  const train = points.map((_, i) => i).filter((i) => training[i]),
    test = points.map((_, i) => i).filter((i) => !training[i]);
  if (train.length < groups.length + 7 || test.length < 2) return null;
  const decode = (x: number[]): Outer => ({
    period: initial.period * Math.exp(x[0]),
    tPeri: initial.tPeri + initial.period * x[1],
    e: x[2],
    omegaDeg: (x[3] * 180) / Math.PI,
    k: Math.exp(x[4]),
  });
  const seed = [
    0,
    0,
    Math.min(0.99, Math.max(0.001, initial.e)),
    ((initial.omegaDeg ?? 0) * Math.PI) / 180,
    Math.log(initial.k),
  ];
  const predict = (t: number, x: number[]) => {
    const el = decode(x);
    return rvModel(t, el, el.k, 0);
  };
  const offsets = (values: number[]) =>
    groups.map((g) => {
      let sw = 0,
        sv = 0;
      for (const i of train)
        if (points[i].instrument === g) {
          const w = 1 / points[i].error ** 2;
          sw += w;
          sv += values[i] * w;
        }
      return sv / sw;
    });
  const residual = (x: number[]) => {
    if (Math.abs(x[0]) > 0.7 || Math.abs(x[1]) > 1 || x[2] < 0 || x[2] >= 0.99 || Math.abs(x[4]) > 10) return null;
    const v = points.map((p) => p.rv - predict(p.time, x)),
      z = offsets(v);
    return train.map((i) => (v[i] - z[groups.indexOf(points[i].instrument)]) / points[i].error);
  };
  const fit = leastSquares(seed, residual);
  if (!fit) return null;
  const outer = decode(fit.x),
    times = points.map((p) => p.time),
    y = points.map((p) => p.rv - rvModel(p.time, outer, outer.k, 0)),
    weights = points.map((p) => 1 / p.error ** 2);
  const jac = (t: number) =>
    fit.x.map((v, j) => {
      const xx = fit.x.slice(),
        h = 1e-6 * Math.max(1, Math.abs(v));
      xx[j] += h;
      return (predict(t, xx) - predict(t, fit.x)) / h;
    });
  const X = points.map((p) => [...groups.map((g) => Number(p.instrument === g)), ...jac(p.time)]);
  const trainX = train.map((i) => X[i]),
    trainW = train.map((i) => weights[i]);
  const lin = (signal: number[]) =>
    wls(
      trainX,
      train.map((i) => y[i] - signal[i]),
      trainW,
    );
  const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);
  const counts = groups.map((g) => train.filter((i) => points[i].instrument === g).length);
  const reference = counts.indexOf(Math.max(...counts));
  const zero = lin(times.map(() => 0));
  if (!zero) return null;
  const chis = (beta: number[], signal: number[]) =>
    test.reduce((s, i) => s + (y[i] - signal[i] - dot(X[i], beta)) ** 2 * weights[i], 0);
  const nullTest = chis(
    zero.beta,
    times.map(() => 0),
  );
  const cells: { period: number; q: number; tried: number; detectable: number }[] = [];
  let best: { inner: Inner; chi: number; valid: number; beta: number[]; signal: number[] } | undefined;
  for (const period of [0.5 * innerPeriod, innerPeriod, 2 * innerPeriod])
    for (const q of [0.25, 0.5, 1]) {
      const cell = { period, q, tried: 0, detectable: 0 };
      for (const tilt of [0, Math.PI / 4])
        for (const phase of [0, Math.PI / 2, Math.PI, 1.5 * Math.PI]) {
          const inner = { period, q, tilt, phase },
            dv = tripleSignal(times, outer, inner, mStar, mDark);
          if (!dv) continue;
          const alternative = lin(dv),
            detect = wls(X, dv, weights);
          if (!alternative || !detect) continue;
          cell.tried++;
          if (detect.chi2 >= 25) cell.detectable++;
          if (!best || alternative.chi2 < best.chi)
            best = {
              inner,
              chi: alternative.chi2,
              valid: chis(alternative.beta, dv),
              beta: alternative.beta,
              signal: dv,
            };
        }
      cells.push(cell);
    }
  const nights: { time: number; delta: number }[] = [];
  let integrationError: number | null = null;
  if (best) {
    const windows = site
      ? visibleTimes(site.ra, site.dec, site.lat, site.lon, site.start, 30).filter((w) => w.t > times.at(-1)!)
      : [];
    const future = [...times, ...windows.map((w) => w.t)],
      fine = tripleSignal(future, outer, best.inner, mStar, mDark, 32),
      coarse = tripleSignal(future, outer, best.inner, mStar, mDark);
    if (fine && coarse) {
      integrationError = Math.max(...times.map((_, i) => Math.abs(fine[i] - coarse[i])));
      const byNight = new Map<number, { time: number; delta: number }>();
      windows.forEach((w, i) => {
        const j = times.length + i,
          b = best!.beta.slice(groups.length),
          z = zero.beta.slice(groups.length);
        const delta = Math.abs(
          fine[j] +
            best!.beta[reference] -
            zero.beta[reference] +
            dot(
              jac(w.t),
              b.map((v, k) => v - z[k]),
            ),
        );
        if (delta > 3 * Math.abs(fine[j] - coarse[j]) && delta > (byNight.get(w.night)?.delta ?? -1))
          byNight.set(w.night, { time: w.time, delta });
      });
      nights.push(...[...byNight.values()].sort((a, b) => b.delta - a.delta).slice(0, 3));
    }
  }
  return {
    cells,
    reference: groups[reference],
    excluded: usable.length - points.length,
    train: train.length,
    test: test.length,
    outer,
    best: best ? { inner: best.inner, training: zero.chi2 - best.chi, heldOut: nullTest - best.valid } : null,
    nights,
    integrationError,
    converged: fit.converged,
  };
}
