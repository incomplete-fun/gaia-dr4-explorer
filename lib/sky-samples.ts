import { num } from "./astro";
import { healpixFromSourceId, isValidSourceId } from "./ids";

export function twinSampleQuery(params: URLSearchParams) {
  const id = params.get("id") ?? "";
  const colour = num(params.get("colour"));
  if (!isValidSourceId(id) || (params.has("colour") && (colour == null || Math.abs(colour) > 100)))
    throw new Error("Invalid spectral search.");
  const cell = BigInt(healpixFromSourceId(id,6));
  const shift = 35n + 2n * (12n - 6n);
  const low = cell << shift, high = ((cell + 1n) << shift) - 1n;
  const order = colour == null ? "g.random_index + 0" : `ABS(g.bp_rp - (${colour}))`;
  return `SELECT TOP 200 g.source_id, ${order} AS sample_order FROM gaiadr4.gaia_source AS g
    WHERE g.source_id BETWEEN ${low} AND ${high} AND g.source_id <> ${id} AND g.phot_g_mean_mag < 17.5
    ${colour == null ? "" : "AND g.bp_rp IS NOT NULL"} ORDER BY sample_order`;
}

export function sampleDetailsQuery(params: URLSearchParams) {
  const ids = [...new Set((params.get("ids") ?? "").split(","))].sort();
  if (ids.length > 100 || ids.some(id => !isValidSourceId(id))) throw new Error("Supply 1–100 valid DR4 identifiers.");
  const where = "source_id IN (" + ids.join(",") + ")";
  switch (params.get("preset")) {
    case "dust-values":
      return `SELECT source_id, distance_gspphot, distance_gspphot_lower, distance_gspphot_upper,
        ag_gspphot, ag_gspphot_lower, ag_gspphot_upper FROM gaiadr4.ap_xp WHERE ${where} AND ag_gspphot IS NOT NULL AND distance_gspphot > 0`;
    case "xp-available": return `SELECT source_id FROM gaiadr4.all_source_flags WHERE ${where} AND has_xp = 'true'`;
    case "image-available": return `SELECT source_id FROM gaiadr4.all_source_flags WHERE ${where} AND has_residual_image = 'true'`;
    default: throw new Error("Unknown sample details.");
  }
}
