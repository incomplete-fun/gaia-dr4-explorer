import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { isValidSourceId } from "../lib/ids";
import { BHOI_027_SOURCE_ID } from "../lib/black-holes/catalogue-errata";
import { submitJob, waitForJob } from "../lib/server/tap";
import { rowsAsObjects } from "../lib/types";

const published = `SELECT b.source_id, b.gaia_black_hole_candidate_id, b.solution_type, b.period,
    b.m2, b.m2_lower, b.m2_upper, b.notes
  FROM gaiadr4.bh_two_body_orbit AS b
  WHERE b.confidence_level = 2 AND b.source_id <> ${BHOI_027_SOURCE_ID}
  ORDER BY b.gaia_black_hole_candidate_id`;

const leads = `SELECT m.source_id, o.period, m.m1, m.m2_lower, o.significance, o.rv_n_good_obs_primary
  FROM gaiadr4.nss_masses AS m
  JOIN gaiadr4.nss_two_body_orbit AS o ON m.source_id = o.source_id
  LEFT OUTER JOIN gaiadr4.bh_two_body_orbit AS b ON m.source_id = b.source_id
  WHERE b.source_id IS NULL
    AND m.combination_method = 'SB1_M1' AND o.solution_type = 'SB1'
    AND m.m1 > 0 AND m.m2_lower > 5 AND m.m2_lower > 2 * m.m1
    AND (m.flag IS NULL OR m.flag = '') AND o.flags = 0
    AND o.period > 0 AND o.significance >= 10 AND o.rv_n_good_obs_primary >= 20
  ORDER BY m.source_id`;

const sky = `SELECT m.source_id, m.m1, m.m2, m.m2_lower, o.solution_type, o.significance,
    o.period, o.period_error, o.astrometric_n_good_obs_al, m.flag, o.flags
  FROM gaiadr4.nss_masses AS m
  JOIN gaiadr4.nss_two_body_orbit AS o ON o.source_id = m.source_id
  LEFT OUTER JOIN gaiadr4.bh_two_body_orbit AS b ON b.source_id = m.source_id
  WHERE b.source_id IS NULL AND m.m2_lower > 5 AND m.m1 > 0 AND m.m2_lower > 2 * m.m1
    AND o.significance >= 5 AND o.period > 0
    AND ((m.combination_method = 'ORBITAL_M1' AND o.solution_type = 'Orbital')
      OR (m.combination_method = 'ASTROSPECTROSB1_M1' AND o.solution_type = 'AstroSpectroSB1'))
  ORDER BY m.source_id`;

async function fetchSample(adql: string) {
  const job = await submitJob(adql);
  const { result } = await waitForJob(job, 180_000);
  if (!result) throw Error(`Gaia Archive job ${job} is still pending. Run the generator again later.`);
  const rows = rowsAsObjects(result);
  const ids = rows.map((row) => row.source_id);
  if (!ids.every((id) => typeof id === "string" && isValidSourceId(id)) || new Set(ids).size !== ids.length) {
    throw Error("Expected one row per exact Gaia source ID.");
  }
  return rows;
}

async function main() {
  const [candidates, screeningLeads, skyLeads] = await Promise.all([
    fetchSample(published),
    fetchSample(leads),
    fetchSample(sky),
  ]);
  const output = resolve("lib/black-holes/candidates.json");
  await writeFile(
    output,
    JSON.stringify({ published: candidates, leads: screeningLeads, sky: skyLeads }, null, 2) + "\n",
  );
  console.log(
    `Wrote ${candidates.length} published candidates, ${screeningLeads.length} RV leads and ${skyLeads.length} sky-orbit leads.`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
