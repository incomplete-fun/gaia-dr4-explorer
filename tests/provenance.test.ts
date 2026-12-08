import assert from "node:assert/strict";
import test from "node:test";
import { gFlagComparison, supplier } from "../lib/provenance";

test("uses the winning source ID for a crowded-field measurement", () => {
  const id = "2014658283977848192";
  const main = { astrometry_origin: "crowded_field_source", winning_source_id_astro: "2014658283977848193" };
  assert.deepEqual(supplier(main, "parallax", id), { table: main.astrometry_origin, id: main.winning_source_id_astro });
  assert.equal(supplier({ ...main, winning_source_id_astro: null }, "parallax", id).id, null);
});
test("applies ESA's G flag interpretation only to the documented discrepancy", () => {
  const main = { unreliable_g_photometry: "f", g_photometry_origin: "all_source_photometry" };
  assert.equal(gFlagComparison(main, { unreliable_g: true }).documented, true);
  assert.equal(gFlagComparison(main, null).disagree, false);
  assert.equal(gFlagComparison({ ...main, g_photometry_origin: "crowded_field_source" }, { unreliable_g: true }).documented, false);
});
