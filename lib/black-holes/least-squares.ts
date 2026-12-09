import { invert, solve } from "../astro";

// Damped Gauss–Newton with scaled normal equations and one-sided differences at domain edges.
export function leastSquares(start: number[], residual: (x: number[]) => number[] | null, iterations = 55) {
  let x = start.slice(),
    r = residual(x);
  if (!r?.length || !r.every(Number.isFinite)) return null;
  const norm = (v: number[]) => v.reduce((s, a) => s + a * a, 0);
  let chi = norm(r),
    damping = 0.01,
    converged = false;
  function linearize(p: number[], values: number[]) {
    const cols: number[][] = [];
    for (let j = 0; j < p.length; j++) {
      let h = 1e-5 * Math.max(1, Math.abs(p[j]));
      const evalAt = (step: number) => {
        const a = p.slice();
        a[j] += step;
        return residual(a);
      };
      let v = evalAt(h);
      if (!v) {
        h = -h;
        v = evalAt(h);
      }
      if (!v || v.length !== values.length) return null;
      cols.push(v.map((y, i) => (y - values[i]) / h));
    }
    const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i], 0);
    const scale = cols.map((c) => Math.sqrt(dot(c, c)));
    if (scale.some((v) => !(v > 0) || !Number.isFinite(v))) return null;
    const mat = cols.map((a, i) => cols.map((b, j) => dot(a, b) / (scale[i] * scale[j])));
    return { mat, scale, rhs: cols.map((c, i) => -dot(c, values) / scale[i]) };
  }
  for (let n = 0; n < iterations; n++) {
    const l = linearize(x, r);
    if (!l) break;
    const step = solve(
      l.mat.map((row, i) => row.map((v, j) => v + (i === j ? damping : 0))),
      l.rhs,
    );
    if (!step) break;
    if (Math.max(...l.rhs.map(Math.abs)) < 1e-5) {
      converged = true;
      break;
    }
    const next = x.map((v, i) => v + step[i] / l.scale[i]),
      nr = residual(next),
      nc = nr ? norm(nr) : Infinity;
    if (nr && nc < chi) {
      const improvement = chi - nc;
      x = next;
      r = nr;
      chi = nc;
      if (improvement < 1e-7 * (1 + chi) && damping < 0.1) {
        converged = true;
        break;
      }
      damping = Math.max(1e-7, damping / 3);
    } else {
      damping *= 5;
      if (damping > 1e10) break;
    }
  }
  const l = linearize(x, r),
    inv = l && invert(l.mat);
  const errors =
    inv && l ? inv.map((v, i) => (v[i] > 0 && v[i] < 1e9 ? Math.sqrt(v[i]) / l.scale[i] : null)) : null;
  const covariance = inv && l ? inv.map((row, i) => row.map((v, j) => v / (l.scale[i] * l.scale[j]))) : null;
  return { x, chi, errors, covariance, converged };
}
