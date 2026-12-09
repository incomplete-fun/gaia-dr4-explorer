import { GAIA_T0_JD, num, observerPosition, wls } from "../astro";
import type { AstroObs } from "../products";
import type { Row } from "../types";
import { transitMeans } from "./orbit-audit";
import { binaryImages, singleImage } from "./lens-images";
import { leastSquares } from "./least-squares";

export type FluxPoint = { t: number; flux: number; error: number; band: string };
type Coordinate = { n: number; e: number };
function observer(t: number, ra: number, dec: number): Coordinate {
  const p = observerPosition(t + GAIA_T0_JD);
  return {
    n: (-p.X * Math.cos(ra) * Math.sin(dec) - p.Y * Math.sin(ra) * Math.sin(dec) + p.Z * Math.cos(dec)) / 1.01,
    e: (-p.X * Math.sin(ra) + p.Y * Math.cos(ra)) / 1.01,
  };
}
export function fitLens(event: Row, photo: FluxPoint[], raw: AstroObs[], raDeg: number, decDeg: number) {
  const val = (key: string) => num(event["paczynski2_" + key]) ?? num(event["paczynski0_" + key]);
  const t0 = val("tmax"),
    te = val("te"),
    u0 = val("u0");
  if (t0 === null || !te || te <= 0 || u0 === null || !Number.isFinite(raDeg + decDeg)) return null;
  const pts = photo.filter((p) => p.error > 0 && Number.isFinite(p.t + p.flux + p.error)),
    groups = [...new Set(pts.map((p) => p.band))]
      .map((b) => ({ band: b, pts: pts.filter((p) => p.band === b) }))
      .filter((g) => g.pts.length >= 4);
  const count = groups.reduce((s, g) => s + g.pts.length, 0);
  if (count < 12) return null;
  const visits = transitMeans(raw),
    sky = visits.length >= 12 ? visits : [];
  const ra = (raDeg * Math.PI) / 180,
    dec = (decDeg * Math.PI) / 180,
    ref = observer(t0, ra, dec),
    pre = observer(t0 - 0.05, ra, dec),
    post = observer(t0 + 0.05, ra, dec);
  const times = [...new Set([...groups.flatMap((g) => g.pts.map((p) => p.t)), ...sky.map((p) => p.t)])];
  const coords = new Map(
    times.map((t) => {
      const s = observer(t, ra, dec);
      return [
        t,
        {
          n: s.n - ref.n - ((t - t0) * (post.n - pre.n)) / 0.1,
          e: s.e - ref.e - ((t - t0) * (post.e - pre.e)) / 0.1,
        },
      ];
    }),
  );
  const skyX = sky.map((p) => {
    const th = (p.theta * Math.PI) / 180,
      s = Math.sin(th),
      c = Math.cos(th),
      dt = (p.t - t0) / 365.25;
    return [s, c, p.pf, dt * s, dt * c];
  });
  const weights = sky.map((p) => 1 / p.werr ** 2);
  const initial = [0, Math.log(te), u0, val("parallax_north") ?? 0.05, val("parallax_east") ?? 0.05];
  if (Math.hypot(initial[3], initial[4]) < 0.001) initial[3] = 0.03;
  if (sky.length) initial.push(Math.log(Math.max(0.1, Math.abs(num(event.paczynski3_einstein_radius) ?? 1))));
  const base = initial.length;
  function model(x: number[], binary: boolean, subset = groups, collect = false) {
    const [shift, logTe, u, n, e] = x,
      pi = Math.hypot(n, e),
      tE = Math.exp(logTe),
      radius = sky.length ? Math.exp(x[5]) : 0;
    const q = binary ? Math.exp(x[base]) : 0,
      s = binary ? Math.exp(x[base + 1]) : 0,
      alpha = binary ? x[base + 2] : 0,
      co = Math.cos(alpha),
      si = Math.sin(alpha);
    if (
      !Number.isFinite(tE + pi + radius + s + q) ||
      tE < 1 ||
      tE > 5000 ||
      Math.abs(shift) > 3 ||
      Math.abs(u) > 5 ||
      pi < 0.0001 ||
      pi > 4 ||
      radius > 100 ||
      (binary && (q < 0.03 || q > 1.000001 || s < 0.2 || s > 5))
    )
      return null;
    function imageAt(t: number) {
      const c = coords.get(t)!,
        tau = (t - t0! - shift * te!) / tE + n * c.n + e * c.e,
        beta = u + n * c.e - e * c.n;
      const a = tau * co - beta * si,
        b = tau * si + beta * co;
      const image =
        binary && Math.hypot(a, b) < Math.max(12, 8 * s) ? binaryImages(a, b, s, q) : singleImage(a, b);
      if (!image || image.A > 3000) return null;
      const dx = image.dx * co + image.dy * si,
        dy = -image.dx * si + image.dy * co;
      return { A: image.A, east: (e * dx + n * dy) / pi, north: (n * dx - e * dy) / pi };
    }
    const residual: number[] = [],
      curve: { t: number; flux: number; model: number; band: string }[] = [];
    let sourceG = 1,
      blendG = 0;
    for (const group of subset) {
      const A: number[] = [];
      let w = 0,
        wa = 0,
        waa = 0,
        wf = 0,
        waf = 0;
      for (const p of group.pts) {
        const im = imageAt(p.t);
        if (!im) return null;
        const a = im.A,
          v = 1 / p.error ** 2;
        A.push(a);
        w += v;
        wa += v * a;
        waa += v * a * a;
        wf += v * p.flux;
        waf += v * a * p.flux;
      }
      const det = w * waa - wa * wa;
      if (det <= 1e-14 * w * waa) return null;
      let source = (w * waf - wa * wf) / det,
        blend = (wf - source * wa) / w;
      if (blend < 0) {
        blend = 0;
        source = waf / waa;
      }
      if (!(source > 0)) return null;
      if (group.band === "Gaia G") {
        sourceG = source;
        blendG = blend;
      }
      group.pts.forEach((p, j) => {
        const predicted = source * A[j] + blend;
        residual.push((p.flux - predicted) / p.error);
        if (collect) curve.push({ t: p.t, flux: p.flux, model: predicted, band: group.band });
      });
    }
    if (sky.length) {
      const yy = [];
      for (const [j, p] of sky.entries()) {
        const im = imageAt(p.t);
        if (!im) return null;
        const dilution = (sourceG * im.A) / (sourceG * im.A + blendG);
        yy.push(p.w - radius * dilution * (skyX[j][0] * im.east + skyX[j][1] * im.north));
      }
      const fit = wls(skyX, yy, weights);
      if (!fit) return null;
      residual.push(...fit.resid.map((v, j) => v / sky[j].werr));
    }
    return { residual, curve, blendFraction: blendG / (sourceG + blendG) };
  }
  const search = (start: number[], binary: boolean, iterations: number) =>
    leastSquares(start, (x) => model(x, binary)?.residual ?? null, iterations);
  // Seed both impact-parameter signs.
  const flipped = initial.slice();
  flipped[2] *= -1;
  const one = [initial, flipped]
    .flatMap((seed) => {
      const f = search(seed, false, 35);
      return f ? [f] : [];
    })
    .sort((a, b) => a.chi - b.chi)[0];
  if (!one) return null;
  const sparse = groups.map((g) => ({
    ...g,
    pts: g.pts.filter((_, i) => i % Math.max(1, Math.ceil(g.pts.length / 80)) === 0),
  }));
  const seeds: { x: number[]; chi: number }[] = [];
  for (const trajectory of [initial, one.x])
    for (const sign of [1, -1])
      for (const q of [0.2, 0.65, 1])
        for (const s of [0.6, 1.1, 1.8])
          for (let a = 0; a < 6; a++) {
            const x = [...trajectory, Math.log(q), Math.log(s), (a * Math.PI) / 3];
            x[2] *= sign;
            const trial = model(x, true, sparse);
            if (trial) seeds.push({ x, chi: trial.residual.reduce((v, r) => v + r * r, 0) });
          }
  // Keep independent close/wide solutions in the local refinements.
  const modes = [false, true]
    .flatMap((wide) =>
      seeds
        .filter((r) => r.x[base + 1] > 0 === wide)
        .sort((a, b) => a.chi - b.chi)
        .slice(0, 2),
    )
    .flatMap((r) => {
      const fit = search(r.x, true, 24);
      return fit ? [fit] : [];
    })
    .sort((a, b) => a.chi - b.chi);
  const two = modes[0];
  if (!two) return null;
  const N = count + sky.length,
    deltaBIC = one.chi - two.chi - 3 * Math.log(N),
    x = two.x;
  const intervals = modes
    .filter((f) => f.chi <= two.chi + 9)
    .map((f) => {
      if (
        !sky.length ||
        !f.converged ||
        !f.covariance ||
        !f.errors ||
        [3, 4, 5, base].some((j) => f.errors![j] === null)
      )
        return null;
      const p = f.x,
        n = p[3],
        e = p[4],
        pi = Math.hypot(n, e),
        q = Math.exp(p[base]),
        theta = Math.exp(p[5]);
      const total = theta / (8.144 * pi),
        cov = f.covariance,
        inflate = Math.max(1, f.chi / Math.max(1, N - (base + 3 + 2 * groups.length + 5)));
      const variance = (g: number[]) =>
        g.reduce((s, a, i) => s + a * g.reduce((z, b, j) => z + b * cov[i][j], 0), 0) * inflate;
      const g = p.map(() => 0);
      g[3] = n / pi;
      g[4] = e / pi;
      if (!(pi > 3 * Math.sqrt(variance(g)) && Math.sqrt(cov[5][5] * inflate) < 1 / 3)) return null;
      return [1, q].map((part, j) => {
        const m = (total * part) / (1 + q);
        g[3] = -n / pi ** 2;
        g[4] = -e / pi ** 2;
        g[5] = 1;
        g[base] = j - q / (1 + q);
        const sigma = Math.sqrt(variance(g));
        return [m * Math.exp(-sigma), m * Math.exp(sigma)];
      });
    });
  const masses =
    deltaBIC > 10 && intervals.length && intervals.every((v) => v && v.flat().every(Number.isFinite))
      ? [0, 1].map((j) => [
          Math.min(...intervals.map((v) => v![j][0])),
          Math.max(...intervals.map((v) => v![j][1])),
        ])
      : null;
  const singleCurve = model(one.x, false, groups, true)!.curve,
    best = model(x, true, groups, true)!,
    curve = best.curve.map((r, i) => ({ ...r, single: singleCurve[i].model }));
  return {
    n: count,
    nSky: sky.length,
    one: one.chi,
    two: two.chi,
    deltaBIC,
    q: Math.exp(x[base]),
    separation: Math.exp(x[base + 1]),
    theta: sky.length ? Math.exp(x[5]) : null,
    pi: Math.hypot(x[3], x[4]),
    masses,
    curve,
    blend: groups.some((g) => g.band === "Gaia G") ? best.blendFraction : null,
    converged: two.converged,
  };
}
