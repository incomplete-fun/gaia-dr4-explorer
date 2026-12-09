import { campbellFromThieleInnes, num, thieleInnesFromRow } from "../astro";
import type { Row } from "../types";

export function skyElements(r: Row) {
  const ti = thieleInnesFromRow(r);
  if (!ti) return null;
  const camp = campbellFromThieleInnes(ti.A, ti.B, ti.F, ti.G);
  return { ...camp, omega: num(r.arg_periastron) ?? camp.omega, inc: num(r.inclination) ?? camp.inc };
}
export function massFunctions(r: Row) {
  const period = num(r.period),
    parallax = num(r.parallax),
    k = num(r.semi_amplitude_primary),
    e = num(r.eccentricity);
  const sky = skyElements(r);
  const astro =
    period && period > 0 && parallax && parallax > 0 && sky
      ? (sky.a0 / parallax) ** 3 / (period / 365.25) ** 2
      : null;
  const rv =
    k && k > 0 && period && period > 0 && e !== null && e >= 0 && e < 1
      ? 1.036149e-7 * period * k ** 3 * (1 - e * e) ** 1.5
      : null;
  return { astro, rv, sky };
}
// Invert Kepler's mass function on the branch where the secondary's mass fraction exceeds its light fraction.
export function companionMass(f: number, m1: number, inclination: number, lightFraction = 0) {
  if (!(f > 0 && m1 > 0 && inclination > 0 && inclination < 180 && lightFraction >= 0 && lightFraction < 1))
    return null;
  const sin = Math.sin((inclination * Math.PI) / 180);
  const value = (m: number) => ((m - lightFraction * (m1 + m)) * sin) ** 3 / (m1 + m) ** 2;
  let lo = (m1 * lightFraction) / (1 - lightFraction),
    hi = Math.max(1, lo * 2);
  while (value(hi) < f && hi < 1e15) hi *= 2;
  if (value(hi) < f) return null;
  for (let i = 0; i < 72; i++) {
    const mid = (lo + hi) / 2;
    if (value(mid) < f) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
