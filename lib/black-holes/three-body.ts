import { solveKepler, rvModel, type OrbitElements } from "../astro";

const G = (4 * Math.PI ** 2) / 365.25 ** 2,
  AUperDay = 149597870.7 / 86400;
type State = number[]; // x,y,z in au, vx,vy,vz in au/day
export type Outer = OrbitElements & { k: number };
export type Inner = { period: number; q: number; tilt: number; phase: number };
function length(v: State) {
  return Math.hypot(v[0], v[1], v[2]);
}
function elements(p: number, e: number, M: number, w: number, inc: number, mass: number): State {
  const a = Math.cbrt(G * mass * (p / (2 * Math.PI)) ** 2),
    E = solveKepler(((M % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), e);
  const n = (2 * Math.PI) / p,
    s = Math.sqrt(1 - e * e),
    de = n / (1 - e * Math.cos(E));
  const rotate = (x: number, y: number) => {
    const u = x * Math.cos(w) - y * Math.sin(w),
      v = x * Math.sin(w) + y * Math.cos(w);
    return [u, v * Math.cos(inc), v * Math.sin(inc)];
  };
  return [
    ...rotate(a * (Math.cos(E) - e), a * s * Math.sin(E)),
    ...rotate(-a * Math.sin(E) * de, a * s * Math.cos(E) * de),
  ];
}
// Exact bound Kepler drift in Jacobi coordinates. Interactions are applied as symmetric half-kicks.
function drift(v: State, mu: number, h: number) {
  const r = length(v),
    v2 = v[3] ** 2 + v[4] ** 2 + v[5] ** 2,
    a = 1 / (2 / r - v2 / mu);
  if (!(a > 0)) return false;
  const n = Math.sqrt(mu / a ** 3),
    A = 1 - r / a,
    B = (v[0] * v[3] + v[1] * v[4] + v[2] * v[5]) / (n * a * a);
  let d = n * h;
  for (let i = 0; i < 15; i++) {
    const step = (d - A * Math.sin(d) + B * (1 - Math.cos(d)) - n * h) / (1 - A * Math.cos(d) + B * Math.sin(d));
    d -= step;
    if (Math.abs(step) < 1e-13) break;
  }
  const c = 1 - Math.cos(d),
    s = Math.sin(d),
    f = 1 - (a * c) / r,
    g = h + (s - d) / n;
  const x = f * v[0] + g * v[3],
    y = f * v[1] + g * v[4],
    z = f * v[2] + g * v[5],
    r1 = Math.hypot(x, y, z);
  const fd = (-Math.sqrt(mu * a) * s) / (r * r1),
    gd = 1 - (a * c) / r1;
  for (let j = 0; j < 3; j++) v[3 + j] = fd * v[j] + gd * v[3 + j];
  v[0] = x;
  v[1] = y;
  v[2] = z;
  return true;
}
export function tripleSignal(
  times: number[],
  outer: Outer,
  inner: Inner,
  mStar: number,
  mDark: number,
  resolution = 16,
) {
  if (
    !times.length ||
    !(
      mStar > 0 &&
      mDark > 0 &&
      inner.q > 0 &&
      inner.q <= 1 &&
      inner.period > 0 &&
      outer.period > 0 &&
      outer.e >= 0 &&
      outer.e < 1
    )
  )
    return null;
  const total = mStar + mDark,
    aOut = Math.cbrt(total * (outer.period / 365.25) ** 2),
    aIn = Math.cbrt(mDark * (inner.period / 365.25) ** 2);
  const sinI =
    outer.k / ((((2 * Math.PI * aOut) / outer.period) * AUperDay * mDark) / total / Math.sqrt(1 - outer.e ** 2));
  if (!(sinI > 0 && sinI <= 1.000001)) return null;
  const iOut = Math.asin(Math.min(1, sinI)),
    mu = inner.q / (1 + inner.q);
  if (
    aOut / aIn <=
    ((2.8 * (1 + mStar / mDark) ** 0.4 * (1 + outer.e) ** 0.4) / (1 - outer.e) ** 1.2) *
      (1 - (0.3 * Math.abs(inner.tilt)) / Math.PI)
  )
    return null;
  let at = times[0];
  const R = elements(
    outer.period,
    outer.e,
    (2 * Math.PI * (at - outer.tPeri)) / outer.period,
    ((outer.omegaDeg ?? 0) * Math.PI) / 180,
    iOut,
    total,
  );
  const r = elements(inner.period, 0, inner.phase, 0, iOut + inner.tilt, mDark);
  const hmax = Math.min(inner.period, outer.period * (1 - outer.e) ** 1.5) / resolution;
  if ((times.at(-1)! - at) / hmax > 250000) return null;
  function kick(h: number) {
    const a = [R[0] + mu * r[0], R[1] + mu * r[1], R[2] + mu * r[2]],
      b = [R[0] - (1 - mu) * r[0], R[1] - (1 - mu) * r[1], R[2] - (1 - mu) * r[2]];
    const ia = length(a) ** -3,
      ib = length(b) ** -3,
      ic = length(R) ** -3;
    for (let j = 0; j < 3; j++) {
      r[3 + j] += h * G * mStar * (b[j] * ib - a[j] * ia);
      R[3 + j] -= h * G * total * ((1 - mu) * a[j] * ia + mu * b[j] * ib - R[j] * ic);
    }
  }
  const out: number[] = [];
  for (const t of times) {
    if (t < at) return null;
    const steps = Math.ceil((t - at) / hmax),
      h = steps ? (t - at) / steps : 0;
    for (let j = 0; j < steps; j++) {
      kick(h / 2);
      if (!drift(r, G * mDark, h) || !drift(R, G * total, h)) return null;
      kick(h / 2);
    }
    at = t;
    const dv = ((R[5] * mDark) / total) * AUperDay - rvModel(t, outer, outer.k, 0);
    if (!Number.isFinite(dv)) return null;
    out.push(dv);
  }
  return out;
}
