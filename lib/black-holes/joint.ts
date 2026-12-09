import {
  campbellFromThieleInnes,
  jyearToGaiaTime,
  num,
  rvModel,
  thieleInnesFromRow,
  thieleInnesOffset,
  wls,
} from "../astro";
import type { AstroObs, EpochRv } from "../products";
import type { Row } from "../types";
import { orbitDesign } from "./stress";
import { transitMeans } from "./orbit-audit";
import { leastSquares } from "./least-squares";
import { companionMass } from "./mass";

export function jointMass(
  row: Row,
  raw: AstroObs[],
  rv: EpochRv,
  primary: number,
  primaryError: number,
  light: number,
) {
  const obs = transitMeans(raw),
    idx = rv.t.map((_, i) => i).filter((i) => !rv.outlier[i] && Number.isFinite(rv.err[i]) && rv.err[i] > 0);
  const period = num(row.period),
    ecc = num(row.eccentricity),
    dt = num(row.t_periastron);
  if (
    obs.length < 12 ||
    idx.length < 6 ||
    !period ||
    period <= 0 ||
    ecc === null ||
    ecc < 0 ||
    ecc >= 1 ||
    dt === null ||
    !(primary > 0 && primaryError > 0 && light >= 0 && light < 0.5)
  )
    return null;
  const t0 = jyearToGaiaTime(2017.5) + dt,
    base = { period, e: ecc, tPeri: t0 };
  const X = obs.map((o) => orbitDesign(o, base)),
    weights = obs.map((o) => 1 / o.werr ** 2);
  const initial = wls(
    X,
    obs.map((p) => p.w),
    weights,
  );
  if (!initial) return null;
  const sky = campbellFromThieleInnes(initial.beta[5], initial.beta[6], initial.beta[7], initial.beta[8]);
  const plx = num(row.parallax) ?? initial.beta[2];
  if (!(plx > 0)) return null;
  const m2 = num(row.m2) ?? companionMass((sky.a0 / plx) ** 3 / (period / 365.25) ** 2, primary, 90, light) ?? 5;
  const inc = num(row.inclination) ?? sky.inc,
    omega = num(row.arg_periastron) ?? sky.omega,
    node = num(row.pos_ascending_node) ?? sky.Omega;
  const rad = Math.PI / 180;
  const start = [
    0,
    0,
    Math.min(0.98, Math.max(0.001, ecc)),
    omega * rad,
    node * rad,
    inc * rad,
    Math.log(primary),
    Math.log(m2),
    Math.log(plx),
    ...initial.beta.slice(0, 2),
    ...initial.beta.slice(3, 5),
    idx.reduce((s, i) => s + rv.rv[i], 0) / idx.length,
  ];
  function residual(x: number[]) {
    const [lp, phase, e, w, n, i, lm1, lm2, lpx, dx, dy, mx, my, gamma] = x;
    if (
      Math.abs(lp) > Math.log(2) ||
      Math.abs(phase) > 1 ||
      e < 0 ||
      e >= 0.995 ||
      i <= 0 ||
      i >= Math.PI ||
      lm2 > Math.log(300) ||
      lm2 < Math.log(0.03) ||
      Math.abs(lpx) > 12 ||
      Math.abs(lm1) > 8
    )
      return null;
    const p = period! * Math.exp(lp),
      parallax = Math.exp(lpx),
      m1 = Math.exp(lm1),
      mass = Math.exp(lm2);
    const a = Math.cbrt((m1 + mass) * (p / 365.25) ** 2),
      fraction = mass / (m1 + mass);
    const ti = thieleInnesFromRow({
      semi_major_axis: a * (fraction - light) * parallax,
      inclination: i / rad,
      arg_periastron: w / rad,
      pos_ascending_node: n / rad,
    })!;
    const el = { period: p, e, tPeri: t0 + phase * period!, omegaDeg: w / rad };
    const k = (2 * Math.PI * 149597870.7 * a * fraction * Math.sin(i)) / (86400 * p * Math.sqrt(1 - e * e));
    const res = obs.map((o, j) => {
      const at = thieleInnesOffset(o.t, el, ti.A, ti.B, ti.F, ti.G),
        b = X[j];
      return (
        (o.w - (dx + at.dra) * b[0] - (dy + at.ddec) * b[1] - parallax * b[2] - mx * b[3] - my * b[4]) / o.werr
      );
    });
    for (const j of idx) res.push((rv.rv[j] - rvModel(rv.t[j], el, k, gamma)) / rv.err[j]);
    res.push((m1 - primary) / primaryError);
    return res;
  }
  const fits = [0, Math.PI]
    .flatMap((delta) => {
      const seed = start.slice();
      seed[3] += delta;
      seed[4] += delta;
      const f = leastSquares(seed, residual);
      return f ? [f] : [];
    })
    .sort((a, b) => a.chi - b.chi);
  const best = fits[0];
  if (!best) return null;
  const x = best.x,
    dof = obs.length + idx.length + 1 - x.length,
    scale = Math.sqrt(Math.max(1, best.chi / dof));
  const err = best.errors?.[7],
    sigma = err != null ? err * scale : null,
    mass = Math.exp(x[7]);
  return {
    mass,
    lower: best.converged && sigma !== null && sigma < 2 ? mass * Math.exp(-sigma) : null,
    upper: best.converged && sigma !== null && sigma < 2 ? mass * Math.exp(sigma) : null,
    inc: x[5] / rad,
    parallax: Math.exp(x[8]),
    primary: Math.exp(x[6]),
    period: period * Math.exp(x[0]),
    chi: best.chi / dof,
    nSky: obs.length,
    nRV: idx.length,
    converged: best.converged,
  };
}
