import { num, wls, lombScargle } from "../astro";
import type { Row } from "../types";
import { companionMass } from "./mass";
import type { EpochRv } from "../products";

export function priority(row: Row) {
  const lower = num(row.m2_lower),
    primary = num(row.m1),
    period = num(row.period),
    error = num(row.period_error);
  if (lower === null || lower <= 0 || !primary || primary <= 0 || !period || period <= 0) return null;
  const reasons = [
    [lower > 5, "lower mass >5 M☉"],
    [lower > 2 * primary, "lower mass >2× primary"],
    [(num(row.significance) ?? 0) >= 10, "orbit significance ≥10"],
    [error !== null && error > 0 && error / period <= 0.1, "period error ≤10%"],
    [row.flag === "" && num(row.flags) === 0, "clear mass and orbit flags"],
  ] as const;
  return {
    score: reasons.filter(([pass]) => pass).length,
    reasons: reasons.filter(([pass]) => pass).map(([, label]) => label),
    lower,
  };
}
export type Ranked = { id: string; grade: number | null; score: number | null; lower: number | null };
export function benchmark(rows: Ranked[], count: number, mode: "score" | "lower") {
  const known = rows.filter((r) => r.grade === 1 || r.grade === 3);
  const top = known
    .filter((r) => r[mode] !== null)
    .sort((a, b) => b[mode]! - a[mode]! || (b.lower ?? 0) - (a.lower ?? 0) || a.id.localeCompare(b.id))
    .slice(0, count);
  return {
    solid: top.filter((r) => r.grade === 1).length,
    refuted: top.filter((r) => r.grade === 3).length,
    scorable: known.filter((r) => r[mode] !== null).length,
    total: known.length,
  };
}

// Blind circular period search, then recover the uncertainty from the local RV design including period.
export function injectRank(rv: EpochRv, period: number, mass: number, seed: number) {
  const ix = rv.t.map((_, i) => i).filter((i) => !rv.outlier[i] && rv.err[i] > 0 && Number.isFinite(rv.err[i]));
  const t = ix.map((i) => rv.t[i] - rv.t[ix[0]]),
    err = ix.map((i) => rv.err[i]),
    span = Math.max(...t) - Math.min(...t);
  if (t.length < 8 || !(span > 0)) return null;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed + 0.5) / 4294967296;
  };
  const phase = 2 * Math.PI * random(),
    cosI = random(),
    k = Math.cbrt(mass ** 3 / (1 + mass) ** 2 / (1.036149e-7 * period)) * Math.sqrt(1 - cosI * cosI);
  const y = t.map(
    (v, i) =>
      k * Math.cos((2 * Math.PI * v) / period + phase) +
      err[i] * Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random()),
  );
  const lo = 1 / 2000,
    hi = 1 / 7,
    n = Math.min(10000, Math.ceil((hi - lo) * span * 6) + 1),
    freq = Array.from({ length: n }, (_, i) => lo + (i * (hi - lo)) / (n - 1));
  const power = lombScargle(t, y, err, freq),
    best = power.indexOf(Math.max(...power));
  const fine = Array.from({ length: 31 }, (_, i) => freq[best] + (((i - 15) / 15) * (hi - lo)) / (n - 1)).filter(
    (v) => v >= lo && v <= hi,
  );
  const refined = lombScargle(t, y, err, fine),
    p = 1 / fine[refined.indexOf(Math.max(...refined))],
    weight = err.map((e) => 1 / e ** 2);
  const x = t.map((v) => [1, Math.cos((2 * Math.PI * v) / p), Math.sin((2 * Math.PI * v) / p)]),
    fit = wls(x, y, weight);
  if (!fit) return null;
  const [, a, b] = fit.beta,
    amp = Math.hypot(a, b);
  const cov = wls(
    x.map((v, i) => [...v, ((2 * Math.PI * t[i]) / p ** 2) * (a * v[2] - b * v[1])]),
    y,
    weight,
  )?.cov;
  if (!cov || amp <= 0) return null;
  const se = Math.sqrt((a * a * cov[1][1] + 2 * a * b * cov[1][2] + b * b * cov[2][2]) / amp ** 2);
  if (!(se > 0)) return null;
  const lower = companionMass(1.036149e-7 * p * Math.max(0, amp - se) ** 3, 1, 90);
  const ranked = priority({
    m2_lower: lower,
    m1: 1,
    period: p,
    period_error: Math.sqrt(cov[3][3]),
    significance: amp / se,
    flags: 0,
    flag: "",
  });
  return { periodRecovered: Math.abs(p / period - 1) < 0.1, score: ranked?.score ?? 0 };
}
