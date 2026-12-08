import { isValidSourceId } from "./ids";
import type { Row } from "./types";

export const quantities = {
  g: { name: "G magnitude", field: "phot_g_mean_mag", origin: "g_photometry_origin", winner: "winning_source_id_phot", unit: "mag" },
  parallax: { name: "Parallax", field: "parallax", origin: "astrometry_origin", winner: "winning_source_id_astro", unit: "mas" },
  rv: { name: "Radial velocity", field: "radial_velocity", origin: "radial_velocity_origin", winner: null, unit: "km/s" },
} as const;
export type Quantity = keyof typeof quantities;

export function supplier(row: Row, quantity: Quantity, sourceId: string) {
  const { origin, winner } = quantities[quantity];
  const table = typeof row[origin] === "string" ? String(row[origin]) : null;
  const otherIdPossible = table === "crowded_field_source" || table === "gaia_source_environment";
  const value = winner ? row[winner] : null;
  const id = value == null ? (otherIdPossible ? null : sourceId) : String(value);
  return { table, id: id && isValidSourceId(id) ? id : null };
}

export function archiveFlag(v: unknown): boolean | null {
  const value = typeof v === "string" ? v.toLowerCase() : v;
  if (value === true || value === 1 || value === "1" || value === "true" || value === "t") return true;
  if (value === false || value === 0 || value === "0" || value === "false" || value === "f") return false;
  return null;
}

export function gFlagComparison(main: Row, phot: Row | null) {
  const consolidated = archiveFlag(main.unreliable_g_photometry);
  const original = archiveFlag(phot?.unreliable_g);
  const disagree = consolidated != null && original != null && consolidated !== original;
  const documented = disagree && original === true && main.g_photometry_origin === "all_source_photometry";
  return { consolidated, original, disagree, documented };
}
