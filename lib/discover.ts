export const RECIPES = {
  diffuse: { label: "Stars with residual images", ra:"83.82", dec:"-5.39", radius:"1", product:"has_residual_image" },
  nearby: { label: "Nearby stars with radial velocities", ra: "217.39", dec: "-62.68", radius: "3", plx: "10", snr: "5", rv: "1" },
  rr: { label: "RR Lyrae with light curves", ra: "291.37", dec: "42.78", radius: "0.25", variability: "RR", product: "has_epoch_photometry" },
  binary: { label: "Double-lined binaries with orbital solutions", ra: "75.49", dec: "61.79", radius: "3", sb2: "1" },
};
export const PRODUCTS = { has_epoch_photometry: "Light curve", has_xp: "Mean BP/RP spectrum", has_epoch_xp: "Epoch BP/RP spectra", has_epoch_rv: "Epoch velocities", has_epoch_astrometry: "Epoch astrometry", has_residual_image: "Residual image" };
export const CLASSES = { RR: "RR Lyrae", CEP: "Cepheid", ECL: "Eclipsing binary", LPV: "Long-period variable" };
export const SAMPLE_LIMIT = 300;

export function discoveryQuery(sp: URLSearchParams, imageSample = false) {
  function number(key: string, min: number, max: number, required = false) {
    const raw = sp.get(key)?.trim();
    if (!raw && !required) return null;
    const n = Number(raw);
    if (!raw || !Number.isFinite(n) || n < min || n > max) throw new Error(`Enter ${key} between ${min} and ${max}.`);
    return n;
  }
  const ra = number("ra", 0, 360, true), dec = number("dec", -90, 90, true), radius = number("radius", 0.001, 10, true);
  const faint = number("faint", -10, 35), bright = number("bright", -10, 35);
  const plx = number("plx", -1000, 2000), snr = number("snr", 0, 100000);
  if (bright != null && faint != null && bright > faint) throw new Error("The bright magnitude limit must be smaller than the faint limit.");
  const conditions = [`1 = CONTAINS(POINT(g.ra, g.dec), CIRCLE(${ra}, ${dec}, ${radius}))`];
  const joins = [];
  if (bright != null) conditions.push(`g.phot_g_mean_mag >= ${bright}`);
  if (faint != null) conditions.push(`g.phot_g_mean_mag <= ${faint}`);
  if (plx != null) conditions.push(`g.parallax >= ${plx}`);
  if (snr != null) conditions.push(`g.parallax_over_error >= ${snr}`);
  const v = sp.get("variability"), p = sp.get("product");
  if (v) {
    if (!Object.hasOwn(CLASSES, v)) throw new Error("Unknown variability class.");
    conditions.push(`g.phot_variable_best_class = '${v}'`);
  }
  if (p && !imageSample) {
    if (!Object.hasOwn(PRODUCTS, p)) throw new Error("Unknown data product.");
    joins.push("JOIN gaiadr4.all_source_flags AS f ON f.source_id = g.source_id");
    conditions.push(`f.${p} = 'true'`);
    if (p === "has_epoch_rv") {
      // ESA DR4 known issues (2 Dec 2026): the flag also covers empty epoch RV products.
      // https://www.cosmos.esa.int/web/gaia/dr4-known-issues
      joins.push("JOIN gaiadr4.all_source_rvs AS r ON r.source_id = g.source_id");
      conditions.push("r.external_apparent_grvs < 14");
    }
  }
  if (sp.get("rv") === "1") conditions.push("g.radial_velocity IS NOT NULL");
  const binary = sp.get("sb2") === "1";
  if (binary) {
    joins.push("JOIN gaiadr4.nss_two_body_orbit AS o ON o.source_id = g.source_id");
    conditions.push("o.semi_amplitude_secondary IS NOT NULL");
  }
  return [`SELECT ${binary ? "DISTINCT " : ""}TOP ${imageSample ? 1001 : SAMPLE_LIMIT + 1} g.source_id, g.phot_g_mean_mag, g.bp_rp, g.parallax, g.radial_velocity, g.phot_variable_best_class${imageSample ? ", g.phot_g_mean_mag + 0 AS sample_order" : ""}`,
    "FROM gaiadr4.gaia_source AS g", ...joins, "WHERE " + conditions.join("\n  AND "), imageSample ? "ORDER BY sample_order" : "ORDER BY g.source_id"].join("\n");
}
