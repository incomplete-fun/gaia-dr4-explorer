import { test } from "node:test";
import assert from "node:assert/strict";
import { spectralLimits, absorption } from "../lib/black-holes/spectral-limit";
import { RVS_WAVELENGTH } from "../lib/products";
import type { DatalinkResult } from "../lib/types";
test("injection limits distinguish weak undetected light from a pre-existing shifted companion", () => {
  const result = (frac: number) =>
    spectralLimits({
      type: "MEAN_SPECTRUM_RVS",
      tables: [
        {
          file: "mean",
          columns: ["flux", "flux_error"].map((name) => ({ name })),
          rows: [
            [
              RVS_WAVELENGTH.map(
                (w) => 1 - absorption(w, 0, "Cool star") * 0.5 - frac * absorption(w, 140, "Cool star"),
              ),
              RVS_WAVELENGTH.map(() => 0.005),
            ],
          ],
        },
      ],
    } as DatalinkResult);
  assert.ok(result(0)?.[0].limit);
  assert.ok(result(0.35)![0].peak > 5);
  assert.equal(result(0.35)![0].limit, null);
});
