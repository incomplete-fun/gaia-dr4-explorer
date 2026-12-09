import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fetchFromCdn } from "../lib/server/cdn";
import { rowsAsObjects, type DatalinkResult } from "../lib/types";
import { submitJob, waitForJob } from "../lib/server/tap";
export async function archiveRows(query: string) {
  const job = await submitJob(query),
    { result } = await waitForJob(job, 180000);
  if (!result) throw Error("Archive query timed out: " + job);
  return rowsAsObjects(result);
}

export async function candidateProduct(type: string, id: string): Promise<DatalinkResult> {
  const dir = process.env.GAIA_PRODUCT_DIR;
  if (dir) {
    try {
      return JSON.parse(await readFile(join(dir, type + id + ".json"), "utf8"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  const table = await fetchFromCdn(type, id);
  return { type, source: "cdn", tables: [table] };
}
