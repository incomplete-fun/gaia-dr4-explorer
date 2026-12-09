import assert from "node:assert/strict";
import { test } from "node:test";
import { planNights } from "../lib/black-holes/planner";
test("planner rejects unobservable targets and ranks each visible night once", () => {
  const a = { period: 21, e: 0.2, tPeri: 2300, omegaDeg: 75, k: 30, gamma: 7 };
  assert.deepEqual(planNights(a, a, 0, -80, 65, 10, "2027-01-01", 30), []);
  const nights = planNights(a, { ...a, k: 60 }, 80, 0, 28, -17, "2027-01-01", 18);
  assert.ok(nights.length > 4);
  assert.ok(nights.every((n, i) => n.alt >= 30 && n.delta >= 0 && (!i || nights[i - 1].delta >= n.delta)));
  assert.equal(new Set(nights.map((n) => Math.floor(n.time / 86400000 - 17 / 360 - 0.5))).size, nights.length);
});
