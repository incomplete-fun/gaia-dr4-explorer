import { writeFile } from "node:fs/promises";
import candidates from "../lib/black-holes/candidates.json";
import { spectralLimits } from "../lib/black-holes/spectral-limit";
import { archiveRows, candidateProduct } from "./candidate-products";

async function main() {
  const output: Record<string, ReturnType<typeof spectralLimits>> = {};
  const ids = [...candidates.published, ...candidates.leads, ...candidates.sky].map((r) => r.source_id);
  const flags = new Map(
    (
      await archiveRows(
        "SELECT source_id,has_rvs FROM gaiadr4.all_source_flags WHERE source_id IN (" + ids.join(",") + ")",
      )
    ).map((r) => [r.source_id, r.has_rvs]),
  );
  for (const id of ids) {
    if (flags.get(id) === 0) {
      output[id] = null;
      continue;
    }
    const dl = await candidateProduct("MEAN_SPECTRUM_RVS", id);
    if (dl.truncated) throw Error("Incomplete product for " + id);
    output[id] = spectralLimits(dl);
  }
  await writeFile("lib/black-holes/light-limits.json", JSON.stringify(output, null, 2) + "\n");
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
