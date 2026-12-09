import { createLimiter, tapQuery } from "./api";
import { rowsAsObjects, type Row } from "../types";
import { PAGE_SIZE, massCuts, matchingOrbit } from "../black-holes/search";

export async function searchBinaries(cell: number, min: number, ratio: number, sig: number, signal: AbortSignal) {
  const catalogue = await tapQuery({ preset: "black-holes" }, signal);
  const listed = new Map(
    rowsAsObjects(catalogue).map((r) => [String(r.source_id), String(r.gaia_black_hole_candidate_id)]),
  );
  const limit = createLimiter(3);
  const samples = await Promise.all(
    ["0", "1"].map(async (supp) => {
      const rows: Row[] = [];
      let after = "";
      for (;;) {
        signal.throwIfAborted();
        const page = rowsAsObjects(
          await tapQuery({ preset: "bh-sample", cell: String(cell), supp, after }, signal),
        );
        if (page.length <= PAGE_SIZE) return rows.concat(page);
        const complete = page.filter((r) => r.source_id !== page[PAGE_SIZE].source_id);
        if (!complete.length) throw Error("Too many solutions for one identifier.");
        rows.push(...complete);
        after = String(complete.at(-1)!.source_id);
      }
    }),
  );
  const sample = samples.flat();
  const massive = sample.filter((r) => massCuts(r, min, ratio) > 0);
  const pairs = massive.filter((r) => massCuts(r, min, ratio) === 2);
  const ids = [...new Set(pairs.map((r) => String(r.source_id)))];
  const jobs: Promise<Row[]>[] = [];
  for (let i = 0; i < ids.length; i += 80)
    for (const supp of ["0", "1"])
      jobs.push(
        limit(async () => {
          signal.throwIfAborted();
          return rowsAsObjects(
            await tapQuery({ preset: "bh-orbits", ids: ids.slice(i, i + 80).join(","), supp }, signal),
          );
        }),
      );
  const orbits = (await Promise.all(jobs)).flat();
  const selected: (Row & { published: string | undefined })[] = pairs.flatMap((m) =>
    orbits
      .filter((o) => matchingOrbit(m, o) && o.significance != null && Number(o.significance) >= sig)
      .map((o) => ({ ...m, ...o, published: listed.get(String(m.source_id)) })),
  );
  return { sample: sample.length, massive: massive.length, pairs: pairs.length, selected };
}
