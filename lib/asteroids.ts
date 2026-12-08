export function asteroidQuery(sp:URLSearchParams) {
  if (sp.get("preset")==="asteroids") {
    const name=(sp.get("q") ?? "").trim();
    if (!name || name.length>80 || !/^[\p{L}\p{N} .()'-]+$/u.test(name)) throw new Error("Enter an asteroid name or MPC number.");
    const number=/^\d+$/.test(name);
    if (number && (!Number.isSafeInteger(+name) || +name<1)) throw new Error("Invalid MPC number.");
    const where=number ? "number_mp = "+Number(name) : "UPPER(denomination) = '"+name.toUpperCase().replaceAll("'","''")+"'";
    return `SELECT source_id, denomination, number_mp FROM gaiadr4.sso_source WHERE type = 3 AND ${where} ORDER BY source_id`;
  }
  const id=sp.get("id") ?? "";
  if (!/^-[1-9]\d{0,18}$/.test(id) || BigInt(id)< -9223372036854775808n) throw new Error("Invalid Solar System source ID.");
  if (sp.get("preset")==="asteroid-track") return `SELECT transit_id, observation_id, epoch_utc, ra, dec, g_mag FROM gaiadr4.sso_observation WHERE source_id = ${id} ORDER BY epoch_utc, observation_id`;
  if (sp.get("preset")==="asteroid-spectrum") return `SELECT wavelength, reflectance_spectrum, reflectance_spectrum_error, reflectance_spectrum_flag FROM gaiadr4.sso_reflectance_spectrum WHERE source_id = ${id}`;
  throw new Error("Unknown asteroid query.");
}
