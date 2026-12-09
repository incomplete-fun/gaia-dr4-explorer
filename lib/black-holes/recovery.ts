import { lombScargle } from "../astro";
import type { EpochRv } from "../products";
export function injectVelocities(
  rv: EpochRv,
  period: number,
  mass: number,
  inclination: number,
  trials = 8,
  seed = 813,
) {
  const idx = rv.t.map((_, i) => i).filter((i) => !rv.outlier[i] && rv.err[i] > 0 && Number.isFinite(rv.err[i]));
  const t = idx.map((i) => rv.t[i]),
    err = idx.map((i) => rv.err[i]);
  const span = Math.max(...t) - Math.min(...t);
  if (
    t.length < 8 ||
    !(span > 0) ||
    period < 2 ||
    period > 1500 ||
    !(mass > 0) ||
    inclination <= 0 ||
    inclination > 90
  )
    return null;
  const k =
    Math.cbrt(mass ** 3 / (1 + mass) ** 2 / (1.036149e-7 * period)) * Math.sin((inclination * Math.PI) / 180);
  const lo = 1 / 2000,
    hi = 1 / 1.5,
    n = Math.min(10000, Math.ceil((hi - lo) * span * 4) + 1);
  const frequencies = Array.from(
    { length: Math.max(n, 2) },
    (_, i) => lo + (i * (hi - lo)) / (Math.max(n, 2) - 1),
  );
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed + 0.5) / 4294967296;
  };
  const results = [];
  for (let trial = 0; trial < trials; trial++) {
    const phase = 2 * Math.PI * rand();
    const y = t.map(
      (time, i) =>
        k * Math.cos((2 * Math.PI * (time - t[0])) / period + phase) +
        err[i] * Math.sqrt(-2 * Math.log(rand())) * Math.cos(2 * Math.PI * rand()),
    );
    const powers = lombScargle(t, y, err, frequencies);
    const imax = powers.reduce((best, v, i) => (v > powers[best] ? i : best), 0),
      p = 1 / frequencies[imax];
    const weights = err.map((e) => 1 / e ** 2),
      sw = weights.reduce((a, b) => a + b, 0),
      mean = y.reduce((s, v, i) => s + v * weights[i], 0) / sw;
    const chi = y.reduce((s, v, i) => s + (v - mean) ** 2 * weights[i], 0),
      delta = powers[imax] * chi;
    results.push({ period: p, delta, recovered: Math.abs(p / period - 1) < 0.1 && delta >= 25 });
  }
  return { k, results, n: t.length };
}
