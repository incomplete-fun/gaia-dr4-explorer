import { num } from "./astro";
import type { Row } from "./types";

export type Region = { x: number[]; y: number[] };
export function insideRegion(x: number, y: number, polygon: Region) {
  let inside = false;
  for (let i = 0, j = polygon.x.length - 1; i < polygon.x.length; j = i++) {
    const xi = polygon.x[i], xj = polygon.x[j], yi = polygon.y[i], yj = polygon.y[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function clusterMembers(rows: Row[], region: Region | null, min: number | null, max: number | null) {
  return rows.filter(row => {
    const p = num(row.parallax), x = num(row.pmra), y = num(row.pmdec);
    return x != null && y != null && (!region || insideRegion(x,y,region)) &&
      (min == null || (p != null && p >= min)) && (max == null || (p != null && p <= max));
  });
}
