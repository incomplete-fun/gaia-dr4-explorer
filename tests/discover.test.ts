import assert from "node:assert/strict";
import { test } from "node:test";
import { discoveryQuery, RECIPES } from "../lib/discover";

test("discovery recipes filter the archive sample and validate criteria", () => {
  for (const recipe of Object.values(RECIPES)) assert.match(discoveryQuery(new URLSearchParams(recipe)), /TOP 301.*\nFROM/);
  const params = new URLSearchParams(RECIPES.rr);
  assert.match(discoveryQuery(params), /f.has_epoch_photometry = 'true'/);
  params.set("product", "made_up");
  assert.throws(() => discoveryQuery(params), /Unknown/);
  assert.throws(() => discoveryQuery(new URLSearchParams("ra=1&dec=-2&radius=999")), /radius/);
});

test("epoch velocities require the ESA magnitude cut, independently of mean radial velocities", () => {
  const cone = new URLSearchParams("ra=217.39&dec=-62.68&radius=0.1&product=has_epoch_rv");
  const join = /JOIN gaiadr4\.all_source_rvs AS r ON r\.source_id = g\.source_id/;
  const cut = /r\.external_apparent_grvs < 14(?:\n|$)/;
  const query = discoveryQuery(cone);
  assert.match(query, /f.has_epoch_rv = 'true'/);
  assert.match(query, join);
  assert.match(query, cut);
  assert.doesNotMatch(query, /g.radial_velocity IS NOT NULL/);
  for (const recipe of [RECIPES.rr, RECIPES.nearby, RECIPES.diffuse]) {
    const other = discoveryQuery(new URLSearchParams(recipe));
    assert.doesNotMatch(other, join);
    assert.doesNotMatch(other, cut);
  }
  assert.doesNotMatch(discoveryQuery(cone, true), join);
  assert.doesNotMatch(discoveryQuery(cone, true), cut);
  cone.set("rv", "1");
  assert.match(discoveryQuery(cone), /g.radial_velocity IS NOT NULL/);
});
