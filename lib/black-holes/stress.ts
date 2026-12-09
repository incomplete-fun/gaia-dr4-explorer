import { campbellFromThieleInnes, jyearToGaiaTime, solve, solveKepler, wls, type OrbitElements } from "../astro";
import { companionMass } from "./mass";
import type { AstroObs } from "../products";

// Nine linear coefficients at each trial period: position, proper motion, parallax and four orbit constants.
export function orbitDesign(o: AstroObs, el: OrbitElements) {
  const angle = (o.theta * Math.PI) / 180,
    s = Math.sin(angle),
    c = Math.cos(angle),
    dt = (o.t - jyearToGaiaTime(2017.5)) / 365.25;
  const E = solveKepler((((o.t - el.tPeri) / el.period) % 1) * 2 * Math.PI, el.e),
    x = Math.cos(E) - el.e,
    y = Math.sqrt(1 - el.e ** 2) * Math.sin(E);
  return [s, c, o.pf, dt * s, dt * c, x * c, x * s, y * c, y * s];
}
const blank = () => new Float64Array(55); // upper triangle (45), RHS (9), weighted sum of y²
function accumulate(a: Float64Array, x: number[], y: number, w: number) {
  let k = 0;
  for (let i = 0; i < 9; i++) {
    for (let j = i; j < 9; j++) a[k++] += w * x[i] * x[j];
    a[45 + i] += w * x[i] * y;
  }
  a[54] += w * y * y;
}
function fit(a: Float64Array, b: Float64Array | undefined) {
  const entry = (i: number) => a[i] - (b?.[i] ?? 0);
  const mat = Array.from({ length: 9 }, () => Array(9).fill(0) as number[]);
  let k = 0;
  for (let i = 0; i < 9; i++) for (let j = i; j < 9; j++) mat[i][j] = mat[j][i] = entry(k++);
  const rhs = Array.from({ length: 9 }, (_, i) => entry(45 + i));
  const beta = solve(mat, rhs);
  if (!beta) return null;
  return { beta, chi: entry(54) - beta.reduce((s, v, i) => s + v * rhs[i], 0) };
}
export function stressOrbit(raw: AstroObs[], el: OrbitElements, m1: number, mode: "visit" | "season") {
  const obs = raw.filter((o) => o.used && o.werr > 0 && Number.isFinite(o.werr) && o.transit);
  if (new Set(obs.map((o) => o.transit)).size < 12) return null;
  const base = obs.map((o) => orbitDesign(o, el).slice(0, 5)),
    weights = obs.map((o) => 1 / o.werr ** 2);
  const single = wls(
    base,
    obs.map((o) => o.w),
    weights,
  );
  if (!single) return null;
  const group = (o: AstroObs) => (mode === "visit" ? o.transit : String(Math.floor(o.t / 182.625)));
  const labels = [...new Set(obs.map(group))];
  type Trial = { period: number; chi: number; mass: number | null; beta: number[] };
  const best = new Map<string, Trial>();
  function evaluate(period: number, targets: string[]) {
    const trial = { ...el, period },
      all = blank(),
      parts = new Map<string, Float64Array>();
    obs.forEach((o, i) => {
      const id = group(o),
        p = parts.get(id) ?? blank();
      parts.set(id, p);
      const x = orbitDesign(o, trial);
      accumulate(all, x, single!.resid[i], weights[i]);
      accumulate(p, x, single!.resid[i], weights[i]);
    });
    for (const id of targets) {
      const f = fit(all, parts.get(id));
      if (!f || (best.get(id)?.chi ?? Infinity) <= f.chi) continue;
      const [A, B, F, G] = f.beta.slice(5),
        a = campbellFromThieleInnes(A, B, F, G).a0,
        plx = single!.beta[2] + f.beta[2];
      const mass = plx > 0 ? companionMass((a / plx) ** 3 / (period / 365.25) ** 2, m1, 90) : null;
      best.set(id, { period, chi: f.chi, mass, beta: f.beta });
    }
  }
  const allLabels = ["all", ...labels];
  for (let n = -15; n <= 15; n++) evaluate(el.period * (1 + n / 100), allLabels);
  // Each omitted set can favour a different period. Refine those local minima independently,
  // sharing normal equations when several omissions request the same trial period.
  let step = el.period / 100;
  for (let level = 0; level < 4; level++) {
    step /= 5;
    const trials = new Map<number, string[]>();
    for (const [id, f] of best)
      for (let n = -4; n <= 4; n++) {
        if (!n) continue;
        const p = Number((f.period + n * step).toPrecision(14));
        if (p < el.period * 0.85 || p > el.period * 1.15) continue;
        const list = trials.get(p) ?? [];
        list.push(id);
        trials.set(p, list);
      }
    for (const [p, ids] of trials) evaluate(p, ids);
  }
  const full = best.get("all");
  if (!full) return null;
  return {
    full,
    omissions: labels.flatMap((id) => {
      const f = best.get(id);
      return f ? [{ id, ...f }] : [];
    }),
    theta: obs.map((o) => o.theta),
    residuals: obs.map(
      (o, i) =>
        single.resid[i] - orbitDesign(o, { ...el, period: full.period }).reduce((s, v, j) => s + v * full.beta[j], 0),
    ),
  };
}
