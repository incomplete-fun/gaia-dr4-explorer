import { isValidSourceId } from "../ids";
import { regionBounds } from "./search";
export function trendQuery(sp: URLSearchParams) {
  if (sp.get("preset") === "bh-trends") {
    const [lo, hi] = regionBounds(sp);
    return `SELECT source_id,degree_of_trend,first_derivative_velocity,first_derivative_velocity_error FROM gaiadr4.nss_non_linear_spectro WHERE source_id BETWEEN ${lo} AND ${hi}`;
  }
  const ids = (sp.get("ids") ?? "").split(",");
  if (ids.length > 80 || !ids.every(isValidSourceId)) throw Error("Invalid source list.");
  const where = " WHERE source_id IN (" + ids.join(",") + ")";
  if (sp.get("preset") === "bh-complete") {
    return [
      "nss_two_body_orbit",
      "nss_two_body_orbit_supp",
      "nss_multiple_orbits",
      "nss_multiple_orbits_supp",
      "rvs_two_body_orbit",
    ]
      .map((t) => "SELECT source_id FROM gaiadr4." + t + where)
      .join(" UNION ALL ");
  }
  return ["nss_acceleration_astro", "nss_acceleration_astro_supp"]
    .map((t) => "SELECT source_id,acceleration_ra,acceleration_dec,significance FROM gaiadr4." + t + where)
    .join(" UNION ALL ");
}
