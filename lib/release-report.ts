import { num } from "./astro";
import type { Position } from "./search";
import type { Row } from "./types";

export function movePosition(ra: number, dec: number, east: number, north: number, years: number): Position {
  const rad = Math.PI / 180, a = ra * rad, d = dec * rad, step = years * rad / 3_600_000;
  const xy = Math.cos(d) - step * north * Math.sin(d);
  const x = xy * Math.cos(a) - step * east * Math.sin(a);
  const y = xy * Math.sin(a) + step * east * Math.cos(a);
  const z = Math.sin(d) + step * north * Math.cos(d);
  return { ra: (Math.atan2(y, x) / rad + 360) % 360, dec: Math.atan2(z, Math.hypot(x, y)) / rad };
}

export function epochPosition(row: Row, prefix: string): Position | null {
  const value = (key: string) => num(row[prefix + key]);
  const ra = value("ra"), dec = value("dec"), epoch = value("ref_epoch");
  if (ra == null || dec == null || epoch == null) return null;
  if (epoch === 2017.5) return { ra, dec };
  const east = value("pmra"), north = value("pmdec");
  return east == null || north == null ? null : movePosition(ra, dec, east, north, 2017.5 - epoch);
}

export function skyOffset(point: Position, origin: Position) {
  const rad = Math.PI / 180, delta = (point.ra - origin.ra) * rad;
  const d = point.dec * rad, d0 = origin.dec * rad;
  const cosSep = Math.sin(d0) * Math.sin(d) + Math.cos(d0) * Math.cos(d) * Math.cos(delta);
  const scale = 3600 / (cosSep * rad);
  return { east: scale * Math.cos(d) * Math.sin(delta),
    north: scale * (Math.cos(d0) * Math.sin(d) - Math.sin(d0) * Math.cos(d) * Math.cos(delta)) };
}
