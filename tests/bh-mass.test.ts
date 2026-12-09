import { test } from "node:test";
import assert from "node:assert/strict";
import { companionMass, massFunctions } from "../lib/black-holes/mass";
test("mass inversion recovers dark and luminous photocentre solutions and the edge-on RV limit", () => {
  const m = 8,
    m1 = 1.2,
    beta = 0.18,
    i = 43;
  const f = ((m - beta * (m1 + m)) * Math.sin((i * Math.PI) / 180)) ** 3 / (m1 + m) ** 2;
  assert.ok(Math.abs(companionMass(f, m1, i, beta)! - m) < 1e-10);
  assert.ok(companionMass(f, m1, 90)! < companionMass(f, m1, i)!);
  assert.equal(companionMass(f, m1, 0), null);
  assert.equal(massFunctions({ period: 1, semi_amplitude_primary: 10 }).rv, null);
});
