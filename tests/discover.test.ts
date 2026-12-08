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
