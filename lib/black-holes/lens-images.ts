// Complex polynomial elimination of the two point-mass lens equation (Witt 1990).
type C = [number, number];
const add = (a: C, b: C): C => [a[0] + b[0], a[1] + b[1]];
const sub = (a: C, b: C): C => [a[0] - b[0], a[1] - b[1]];
const mul = (a: C, b: C): C => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const scale = (a: C, k: number): C => [a[0] * k, a[1] * k];
const abs2 = (a: C) => a[0] ** 2 + a[1] ** 2;
const div = (a: C, b: C): C => scale(mul(a, [b[0], -b[1]]), 1 / abs2(b));
const sqrt = (a: C): C => {
  const r = Math.hypot(...a);
  return [Math.sqrt(Math.max(0, (r + a[0]) / 2)), (a[1] < 0 ? -1 : 1) * Math.sqrt(Math.max(0, (r - a[0]) / 2))];
};
function product(a: C[], b: C[]) {
  const out: C[] = Array.from({ length: a.length + b.length - 1 }, () => [0, 0]);
  a.forEach((x, i) => b.forEach((y, j) => (out[i + j] = add(out[i + j], mul(x, y)))));
  return out;
}
function root(poly: C[], guess: C): C {
  const n = poly.length - 1;
  let z = guess;
  for (let it = 0; it < 60; it++) {
    let p = poly[n],
      d: C = [0, 0],
      dd: C = [0, 0],
      bound = Math.sqrt(abs2(p));
    for (let j = n - 1; j >= 0; j--) {
      dd = add(mul(z, dd), d);
      d = add(mul(z, d), p);
      p = add(mul(z, p), poly[j]);
      bound = Math.hypot(...z) * bound + Math.hypot(...poly[j]);
    }
    if (Math.hypot(...p) < 1e-15 * Math.max(bound, 1e-14)) break;
    const g = div(d, p),
      g2 = mul(g, g),
      h = sub(g2, scale(div(dd, p), 2)),
      s = sqrt(scale(sub(scale(h, n), g2), n - 1));
    const a = add(g, s),
      b = sub(g, s),
      den = abs2(a) > abs2(b) ? a : b;
    const step = abs2(den) > 1e-30 ? div([n, 0], den) : ([Math.cos(it), Math.sin(it)] as C);
    z = sub(z, it % 12 === 11 ? scale(step, 0.5) : step);
    if (abs2(step) < 1e-26) break;
  }
  return z;
}
export function singleImage(x: number, y: number) {
  const u = x * x + y * y;
  if (u < 1e-16) return null;
  return { A: (u + 2) / Math.sqrt(u * (u + 4)), dx: x / (u + 2), dy: y / (u + 2), images: 2 };
}
export function binaryImages(x: number, y: number, s: number, q: number) {
  if (!(s > 0 && q > 0 && q <= 1)) return null;
  const m = 1 / (1 + q),
    n = 1 - m,
    a = -n * s,
    b = m * s,
    z: C = [x, y],
    D: C[] = [
      [a * b, 0],
      [-a - b, 0],
      [1, 0],
    ],
    H: C[] = [
      [-m * b - n * a, 0],
      [1, 0],
      [0, 0],
    ];
  const numerator = (l: number) => D.map((d, i) => add(mul([x - l, -y], d), H[i]));
  const U = numerator(a),
    V = numerator(b),
    P = product([scale(z, -1), [1, 0]], product(U, V));
  const subtract = product(
    D,
    U.map((u, i) => add(scale(u, n), scale(V[i], m))),
  );
  subtract.forEach((c, i) => (P[i] = sub(P[i], c)));
  const work = P.slice();
  while (work.length > 1 && abs2(work.at(-1)!) < 1e-28) work.pop();
  const roots: C[] = [];
  while (work.length > 1) {
    const estimate = root(work, [0, 0]),
      im = root(P, estimate);
    const j = work.length - 1;
    let value = work[j];
    for (let k = j - 1; k >= 0; k--) {
      const next = add(work[k], mul(estimate, value));
      work[k] = value;
      value = next;
    }
    work.pop();
    const [ix, iy] = im,
      da = (ix - a) ** 2 + iy ** 2,
      db = (ix - b) ** 2 + iy ** 2;
    if (
      Math.hypot(ix - (m * (ix - a)) / da - (n * (ix - b)) / db - x, iy - (m * iy) / da - (n * iy) / db - y) >
        1e-6 ||
      !Number.isFinite(ix + iy)
    )
      continue;
    if (roots.every((r) => Math.hypot(r[0] - ix, r[1] - iy) > 1e-7)) roots.push(im);
  }
  if (roots.length !== 3 && roots.length !== 5) return null;
  let A = 0,
    cx = 0,
    cy = 0;
  for (const [ix, iy] of roots) {
    const da = (ix - a) ** 2 + iy ** 2,
      db = (ix - b) ** 2 + iy ** 2;
    const re = (m * ((ix - a) ** 2 - iy ** 2)) / da ** 2 + (n * ((ix - b) ** 2 - iy ** 2)) / db ** 2;
    const im = 2 * iy * ((m * (ix - a)) / da ** 2 + (n * (ix - b)) / db ** 2);
    const mag = 1 / Math.abs(1 - re ** 2 - im ** 2);
    A += mag;
    cx += ix * mag;
    cy += iy * mag;
  }
  return Number.isFinite(A) && A > 0 ? { A, dx: cx / A - x, dy: cy / A - y, images: roots.length } : null;
}
