import { isValidSourceId } from "../ids";
import { num } from "../astro";
import type { Row } from "../types";

export const CELL_COUNT = 3072; // Nested HEALPix, level 4
export const PAGE_SIZE = 500;
export const cellFor = (id: string) => Number(BigInt(id) >> 51n);
export function regionBounds(sp: URLSearchParams) {
  const raw = sp.get("cell") ?? "";
  if (!/^\d+$/.test(raw) || +raw >= CELL_COUNT) throw Error("Choose a sky cell from 0 to 3071.");
  return [BigInt(raw) << 51n, ((BigInt(raw) + 1n) << 51n) - 1n];
}
export function binarySample(sp: URLSearchParams) {
  const [low, high] = regionBounds(sp),
    after = sp.get("after");
  if (after && !isValidSourceId(after)) throw Error("Invalid page cursor.");
  const table = sp.get("supp") === "1" ? "nss_masses_supp" : "nss_masses";
  return `SELECT TOP ${PAGE_SIZE + 1} source_id,combination_method,m1,m2,m2_lower FROM gaiadr4.${table}
    WHERE source_id BETWEEN ${low} AND ${high} ${after ? "AND source_id > " + after : ""} ORDER BY source_id`;
}
export function orbitBatch(sp: URLSearchParams) {
  const ids = (sp.get("ids") ?? "").split(",");
  if (ids.length > 80 || !ids.every(isValidSourceId)) throw Error("Invalid source list.");
  const table = sp.get("supp") === "1" ? "nss_two_body_orbit_supp" : "nss_two_body_orbit";
  return `SELECT source_id,solution_type,significance,period FROM gaiadr4.${table} WHERE source_id IN (${ids.join(",")})`;
}
export function massValue(row: Row) {
  return num(row.m2) ?? num(row.m2_lower);
}
export function massCuts(row: Row, min: number, ratio: number) {
  const m = massValue(row),
    primary = num(row.m1);
  if (m === null || m <= min) return 0;
  return primary !== null && primary > 0 && m > ratio * primary ? 2 : 1;
}
export function matchingOrbit(m: Row, o: Row) {
  const method = String(m.combination_method).toUpperCase().split("_");
  const type = String(o.solution_type).toUpperCase();
  return (
    m.source_id === o.source_id &&
    (method.includes(type) || (type.startsWith("ORBITAL") && method.includes("ORBITAL")))
  );
}
