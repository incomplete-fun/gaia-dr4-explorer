import { GAIA_T0_JD, J2000_JD, observerPosition, rvModel, type OrbitElements } from "../astro";
export type Prediction = OrbitElements & { k: number; gamma: number };
const rad = Math.PI / 180;
function altitude(ra: number, dec: number, lst: number, lat: number) {
  return (
    Math.asin(
      Math.max(
        -1,
        Math.min(
          1,
          Math.sin(lat * rad) * Math.sin(dec * rad) +
            Math.cos(lat * rad) * Math.cos(dec * rad) * Math.cos((lst - ra) * rad),
        ),
      ),
    ) / rad
  );
}
export function visibleTimes(ra: number, dec: number, lat: number, lon: number, start: string, days: number) {
  const initial = Date.parse(start + "T00:00:00Z");
  if (!Number.isFinite(initial) || days < 1 || days > 366 || !Number.isInteger(days)) return [];
  const windows = [];
  for (let step = 0; step < days * 48; step++) {
    const time = initial + step * 1800000,
      jd = time / 86400000 + 2440587.5;
    const lst = (280.46061837 + 360.98564736629 * (jd - J2000_JD) + lon) % 360;
    const earth = observerPosition(jd),
      sunRA = Math.atan2(-earth.Y, -earth.X) / rad,
      sunDec = Math.atan2(-earth.Z, Math.hypot(earth.X, earth.Y)) / rad;
    const alt = altitude(ra, dec, lst, lat);
    if (alt < 30 || altitude(sunRA, sunDec, lst, lat) > -18) continue;
    const lightDays =
      (((earth.X * Math.cos(ra * rad) * Math.cos(dec * rad) +
        earth.Y * Math.sin(ra * rad) * Math.cos(dec * rad) +
        earth.Z * Math.sin(dec * rad)) /
        1.01) *
        499.00478) /
      86400;
    const t = jd - GAIA_T0_JD + lightDays + 69.184 / 86400 + 1.550519768e-8 * (jd - 2443144.5);
    windows.push({ time, t, alt, night: Math.floor(time / 86400000 + lon / 360 - 0.5) });
  }
  return windows;
}
export function planNights(
  a: Prediction,
  b: Prediction,
  ra: number,
  dec: number,
  lat: number,
  lon: number,
  start: string,
  days: number,
) {
  const nights = new Map<number, { time: number; alt: number; v1: number; v2: number; delta: number }>();
  for (const { time, t, alt, night } of visibleTimes(ra, dec, lat, lon, start, days)) {
    const v1 = rvModel(t, a, a.k, a.gamma),
      v2 = rvModel(t, b, b.k, b.gamma),
      delta = Math.abs(v1 - v2);
    if (delta > (nights.get(night)?.delta ?? -1)) nights.set(night, { time, alt, v1, v2, delta });
  }
  return [...nights.values()].sort((a, b) => b.delta - a.delta);
}
