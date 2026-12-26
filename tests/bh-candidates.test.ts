import assert from "node:assert/strict";
import { test } from "node:test";
import { isValidSourceId } from "../lib/ids";
import candidates from "../lib/black-holes/candidates.json";
import { BHOI_027_SOURCE_ID } from "../lib/black-holes/catalogue-errata";
import limits from "../lib/black-holes/light-limits.json";

test("the DR4 candidate snapshot preserves uncertain systems with incomplete mass estimates", () => {
  assert.equal(candidates.published.length, 28);
  const byId = new Map(candidates.published.map((r) => [r.gaia_black_hole_candidate_id, r]));
  assert.equal(byId.get("Gaia-BHOI-042")?.m2_lower, null);
  const singleLined = byId.get("Gaia-BHOI-108");
  assert.equal(singleLined?.m2, null);
  assert.ok(singleLined && singleLined.m2_lower !== null && singleLined.m2_lower > 5);
  assert.equal(singleLined.m2_upper, null);
});

test("screening leads have exact unique source IDs, pass the mass and orbit cuts, and exclude catalogue systems", () => {
  const ids = [...candidates.published, ...candidates.leads, ...candidates.sky].map((r) => r.source_id);
  assert.ok(ids.every((id) => typeof id === "string" && isValidSourceId(id)));
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(!ids.includes(BHOI_027_SOURCE_ID));
  assert.ok(!Object.hasOwn(limits, BHOI_027_SOURCE_ID));
  assert.ok(!ids.includes("1967933059893033472")); // Gaia BH9, confidence level 1
  assert.ok(!ids.includes("440950243448389760")); // Gaia-BHOI-081, refuted
  assert.equal(candidates.sky.length, 3);
  for (const r of candidates.sky) {
    assert.ok(r.m1 > 0 && r.m2_lower > 5 && r.m2_lower > 2 * r.m1 && r.significance >= 5 && r.period > 0);
    assert.ok(["Orbital", "AstroSpectroSB1"].includes(r.solution_type));
  }
  assert.equal(candidates.sky.filter((r) => r.flag === "M").length, 2);
  assert.equal(candidates.leads.length, 7);
  for (const r of candidates.leads) {
    assert.ok(r.m1 > 0 && r.m2_lower > 5 && r.m2_lower > 2 * r.m1);
    assert.ok(r.period > 0 && r.significance >= 10 && r.rv_n_good_obs_primary >= 20);
  }
});
