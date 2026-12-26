import { writeFile } from "node:fs/promises";
import candidates from "../lib/black-holes/candidates.json";
import { archiveRows, candidateProduct } from "./candidate-products";
import { priority, injectRank, type Ranked } from "../lib/black-holes/ranking";
import { matchingOrbit } from "../lib/black-holes/search";
import { correctedBhConfidence } from "../lib/black-holes/catalogue-errata";
import { epochRv } from "../lib/products";

async function main() {
  const sample = [...candidates.published, ...candidates.leads, ...candidates.sky];
  const labels = await archiveRows("SELECT source_id,confidence_level FROM gaiadr4.bh_two_body_orbit");
  const ids = [...new Set([...labels.map((r) => String(r.source_id)), ...sample.map((r) => r.source_id)])];
  const rows = await archiveRows(
    "SELECT m.source_id,m.combination_method,m.m1,m.m2_lower,m.flag,o.solution_type,o.period,o.period_error,o.significance,o.flags FROM gaiadr4.nss_masses m JOIN gaiadr4.nss_two_body_orbit o ON m.source_id=o.source_id WHERE m.source_id IN (" +
      ids.join(",") +
      ")",
  );
  const grades = new Map(labels.map((r) => [String(r.source_id), correctedBhConfidence(r.source_id, Number(r.confidence_level))]));
  const ranked: Ranked[] = ids.sort().map((id) => {
    const available = rows.filter(
      (r) =>
        r.source_id === id &&
        ["ORBITAL_M1", "ASTROSPECTROSB1_M1", "SB1_M1"].includes(String(r.combination_method)) &&
        matchingOrbit(r, r),
    );
    const best = available
      .flatMap((r) => {
        const rank = priority(r);
        return rank ? [rank] : [];
      })
      .sort((a, b) => b.score - a.score || b.lower - a.lower)[0];
    return { id, grade: grades.get(id) ?? null, score: best?.score ?? null, lower: best?.lower ?? null };
  });
  const injections = [];
  // Use every source in the original single-lined discovery screen, independent of its outcome.
  for (const period of [30, 365, 1000])
    for (const mass of [2, 8]) {
      let trials = 0,
        recovered = 0,
        promoted = 0;
      for (const [j, r] of candidates.leads.entries()) {
        const dl = await get(r.source_id),
          rv = epochRv(dl);
        if (!rv) throw Error("Missing measured injection cadence for " + r.source_id);
        for (let draw = 0; draw < 8; draw++) {
          const s = injectRank(rv, period, mass, 91293 + j * 719 + draw * 1429);
          trials++;
          if (!s) continue;
          if (s.periodRecovered) recovered++;
          if (s.score === 5) promoted++;
        }
      }
      injections.push({ period, mass, trials, recovered, promoted });
    }
  if (injections.some((i) => !i.trials)) throw Error("No usable injection cadences");
  await writeFile("lib/black-holes/rank-results.json", JSON.stringify({ ranked, injections }, null, 2) + "\n");
}
const products = new Map<string, ReturnType<typeof candidateProduct>>();
function get(id: string) {
  if (!products.has(id)) products.set(id, candidateProduct("EPOCH_PARAMETERS_RVS_SINGLE", id));
  return products.get(id)!;
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
