export const PLANET_METHODS = { TROI:"Transit photometry", ASOI:"Astrometry", RVOI:"Radial velocity" };
export function planetQuery(sp: URLSearchParams) {
  const method = sp.get("method") || "TROI";
  if (!Object.hasOwn(PLANET_METHODS,method)) throw new Error("Unknown detection method.");
  const after = sp.get("after") || "";
  if (after && !/^Gaia-(?:TROI|ASOI|RVOI)-[0-9A-Za-z-]{1,32}$/.test(after)) throw new Error("Invalid catalogue cursor.");
  const where = ["c.gaia_candidate_id LIKE 'Gaia-" + method + "-%'"];
  if (after) where.push("c.gaia_candidate_id > '" + after + "'");
  const transit = method === "TROI";
  const table = transit ? "vari_planetary_transit" : sp.get("orbits") === "multiple" ? "nss_multiple_orbits" : "nss_two_body_orbit";
  const period = transit ? "o.transit_period" : "o.period";
  const low = sp.get("min"), high = sp.get("max");
  for (const [value,op] of [[low,">="],[high,"<="]]) {
    if (!value) continue;
    if (!Number.isFinite(Number(value)) || Number(value)<=0) throw new Error("Enter a positive period in days.");
    where.push(`${period} ${op} ${Number(value)}`);
  }
  if (low && high && Number(low)>Number(high)) throw new Error("Minimum period exceeds maximum.");
  return `SELECT TOP 201 c.source_id, c.gaia_candidate_id, c.known_system, c.gaia_confirmed_id, c.comments, ${period} AS period_days,
    ${transit ? "o.transit_depth" : "o.solution_type"} FROM gaiadr4.gaia_exoplanet_candidates AS c
    LEFT OUTER JOIN gaiadr4.${table} AS o ON c.source_id = o.source_id${transit ? "" : " AND c.solution_type LIKE '%' || o.solution_type || '%'"}
    WHERE ${where.join(" AND ")} ORDER BY c.gaia_candidate_id`;
}

export function transitOffset(t:number, t0:number, period:number) {
  const cycles = (t-t0)/period;
  return (cycles-Math.round(cycles))*period;
}
