import { test } from "node:test";
import assert from "node:assert/strict";
import { continuum, dwarfLight } from "../lib/black-holes/stellar-light";
test("stellar continuum observes inverse-square dimming, G extinction and template boundaries", () => {
  const f = continuum(640, 5772, 1, 10, 0);
  assert.ok(Math.abs(continuum(640, 5772, 1, 20, 0) / f - 0.25) < 1e-12);
  assert.ok(Math.abs(continuum(640, 5772, 1, 10, 1) / f - 10 ** -0.4) < 1e-12);
  assert.equal(dwarfLight(0.01), null);
  assert.equal(dwarfLight(60), null);
  assert.equal(dwarfLight(1.06)?.g, 4.325);
});
