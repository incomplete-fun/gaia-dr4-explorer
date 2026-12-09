import { jyearToGaiaTime, num, wls } from "../astro";
import type { AstroObs } from "../products";
import type { Row } from "../types";
export function lensMagnitude(row: Row, t: number, level: 0 | 1) {
  const val = (k: string) => num(row["paczynski" + level + "_" + k]);
  const te = val("te"),
    tmax = val("tmax"),
    u0 = val("u0"),
    g0 = val("g0"),
    fs = level === 0 ? 1 : val("fs_g");
  if (!te || te <= 0 || tmax === null || u0 === null || g0 === null || fs === null) return null;
  const u = Math.hypot(u0, (t - tmax) / te);
  const ratio = 1 + fs * ((u * u + 2) / (u * Math.sqrt(u * u + 4)) - 1);
  return u > 0 && ratio > 0 ? g0 - 2.5 * Math.log10(ratio) : null;
}
export function lensOffsets(obs: AstroObs[], event: Row) {
  const t0 = num(event.paczynski0_tmax),
    te = num(event.paczynski0_te);
  const pts = obs.filter((o) => o.used && o.werr > 0 && Number.isFinite(o.werr));
  const outside = pts.filter((o) => t0 !== null && te !== null && Math.abs(o.t - t0) > 2 * te);
  const design = (o: AstroObs) => {
    const th = (o.theta * Math.PI) / 180,
      s = Math.sin(th),
      c = Math.cos(th),
      t = (o.t - jyearToGaiaTime(2017.5)) / 365.25;
    return [s, c, o.pf, t * s, t * c];
  };
  const fit = (p: AstroObs[]) =>
    new Set(p.map((o) => o.transit)).size >= 8
      ? wls(
          p.map(design),
          p.map((o) => o.w),
          p.map((o) => 1 / o.werr ** 2),
        )
      : null;
  const baseline = fit(outside),
    solution = baseline ?? fit(pts);
  if (!solution) return null;
  return {
    outside: !!baseline,
    t: pts.map((o) => o.t),
    y: pts.map((o) => o.w - design(o).reduce((v, x, i) => v + x * solution.beta[i], 0)),
    angle: pts.map((o) => o.theta),
  };
}
export function lensMass(row: Row) {
  const radius = num(row.paczynski3_einstein_radius),
    north = num(row.paczynski2_parallax_north),
    east = num(row.paczynski2_parallax_east);
  if (radius === null || radius <= 0 || north === null || east === null) return null;
  const pi = Math.hypot(north, east);
  return pi > 0 ? radius / (8.144 * pi) : null;
}
