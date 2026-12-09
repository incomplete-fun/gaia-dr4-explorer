import { test } from "node:test";
import assert from "node:assert/strict";
import { externalFit, groundRVs, readGroundCSV } from "../lib/black-holes/followup";
import { jyearToGaiaTime } from "../lib/astro";
test("an independent epoch cannot set the velocity zero point or choose an ambiguous node", () => {
  const row = { period: 50, eccentricity: 0, t_periastron: 0, semi_amplitude_primary: 10, arg_periastron: 0 };
  const t = jyearToGaiaTime(2017.5),
    a = { time: t, rv: 12, error: 1, instrument: "A", use: "in-fit" },
    b = { ...a, rv: 80, use: "held-out" };
  assert.equal(externalFit([a, b], row)?.offset, 2);
  assert.equal(externalFit([b], row), null);
  assert.equal(externalFit([b], { ...row, center_of_mass_velocity: 2 })?.residual[0], 68);
  assert.ok(groundRVs("4144158418573343744").every((p) => p.use.includes("dedicated")));
  const bh1 = groundRVs("4373465352415301632");
  assert.equal(bh1.length, 115);
  assert.equal(bh1.filter((p) => p.instrument === "ESPRESSO").length, 40);
  assert.ok(bh1.every((p) => p.time > 4500 && p.time < 5500 && p.error > 0));
  assert.throws(() => readGroundCSV("bjd_tcb,rv_kms,error_kms,instrument,use\n2458000,1,0,Keck,held-out"));
});
