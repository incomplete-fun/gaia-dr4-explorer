import { test } from "node:test";
import assert from "node:assert/strict";
import {
  binarySample,
  cellFor,
  massCuts,
  matchingOrbit,
  orbitBatch,
  regionBounds,
} from "../lib/black-holes/search";
test("binary search preserves exact region and cursor IDs and matches compatible orbit methods", () => {
  const id = "1967933059893033472",
    sp = new URLSearchParams({ cell: String(cellFor(id)), after: id });
  const [low, high] = regionBounds(sp);
  assert.ok(low <= BigInt(id) && high >= BigInt(id));
  assert.ok(binarySample(sp).includes("source_id > " + id));
  assert.throws(() => orbitBatch(new URLSearchParams("ids=3,xyz")));
  assert.throws(() => regionBounds(new URLSearchParams("cell=3072")));
  assert.equal(massCuts({ m1: 1, m2_lower: 6 }, 5, 2), 2);
  assert.equal(massCuts({ m1: 4, m2: 6 }, 5, 2), 1);
  const m = { source_id: id, combination_method: "ORBITAL_M1" };
  assert.ok(matchingOrbit(m, { source_id: id, solution_type: "Orbital" }));
  assert.ok(!matchingOrbit(m, { source_id: id, solution_type: "SB1" }));
});
