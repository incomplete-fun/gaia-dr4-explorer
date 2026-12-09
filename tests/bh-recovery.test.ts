import { test } from "node:test";
import assert from "node:assert/strict";
import { injectVelocities } from "../lib/black-holes/recovery";
test("seeded circular injections recover a strong signal on irregular measured cadence", () => {
  const t = Array.from({ length: 80 }, (_, i) => i * 6.4 + 3 * Math.sin(i * 0.7));
  const rv = {
    t,
    err: t.map(() => 0.3),
    rv: t.map(() => 0),
    outlier: t.map(() => false),
    vbroad: [],
    grvs: [],
    transit: [],
  };
  const result = injectVelocities(rv, 51, 4, 60, 3)!;
  assert.ok(result.results.every((r) => r.recovered));
  assert.deepEqual(injectVelocities(rv, 51, 4, 60, 3), result);
  assert.equal(injectVelocities(rv, 51, 4, 0), null);
});
