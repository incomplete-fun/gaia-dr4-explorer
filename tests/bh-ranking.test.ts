import assert from "node:assert/strict";
import { test } from "node:test";
import { benchmark, priority } from "../lib/black-holes/ranking";
import snapshot from "../lib/black-holes/rank-results.json";
test("follow-up checks depend only on orbit measurements and count every labelled source in the benchmark", () => {
  const orbit = { m2_lower: 8, m1: 1, period: 30, period_error: 2, significance: 10, flag: "", flags: 0 };
  assert.deepEqual(priority({ ...orbit, confidence_level: 3 }), priority({ ...orbit, confidence_level: 1 }));
  assert.equal(priority(orbit)?.score, 5);
  assert.equal(priority({ ...orbit, flags: 2, flag: "M" })?.score, 4);
  assert.equal(priority({ ...orbit, m2_lower: null }), null);
  assert.deepEqual(benchmark(snapshot.ranked, 10, "score"), { solid: 10, refuted: 0, scorable: 85, total: 97 });
  assert.deepEqual(benchmark(snapshot.ranked, 10, "lower"), { solid: 5, refuted: 5, scorable: 85, total: 97 });
  assert.equal(snapshot.injections.length, 6);
  for (const r of snapshot.injections) {
    assert.equal(r.trials, 56);
    assert.ok(r.recovered <= r.trials && r.promoted <= r.trials);
  }
});
