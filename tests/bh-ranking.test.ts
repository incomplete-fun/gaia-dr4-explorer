import assert from "node:assert/strict";
import { test } from "node:test";
import { benchmark, priority } from "../lib/black-holes/ranking";
import snapshot from "../lib/black-holes/rank-results.json";
import { BHOI_027_SOURCE_ID, correctedBhConfidence } from "../lib/black-holes/catalogue-errata";
test("follow-up checks depend only on orbit measurements and count every labelled source in the benchmark", () => {
  const orbit = { m2_lower: 8, m1: 1, period: 30, period_error: 2, significance: 10, flag: "", flags: 0 };
  assert.deepEqual(priority({ ...orbit, confidence_level: 3 }), priority({ ...orbit, confidence_level: 1 }));
  assert.equal(priority(orbit)?.score, 5);
  assert.equal(priority({ ...orbit, flags: 2, flag: "M" })?.score, 4);
  assert.equal(priority({ ...orbit, m2_lower: null }), null);
  assert.deepEqual(benchmark(snapshot.ranked, 10, "score"), { solid: 10, refuted: 0, scorable: 86, total: 98 });
  assert.deepEqual(benchmark(snapshot.ranked, 10, "lower"), { solid: 5, refuted: 5, scorable: 86, total: 98 });
  assert.equal(snapshot.injections.length, 6);
  for (const r of snapshot.injections) {
    assert.equal(r.trials, 56);
    assert.ok(r.recovered <= r.trials && r.promoted <= r.trials);
  }
});

test("ESA confidence correction uses the exact source ID and leaves other labels intact", () => {
  assert.equal(correctedBhConfidence(BHOI_027_SOURCE_ID, 2), 3);
  assert.equal(correctedBhConfidence(BHOI_027_SOURCE_ID, "2"), 3);
  assert.equal(correctedBhConfidence(BHOI_027_SOURCE_ID, 3), 3);
  assert.equal(correctedBhConfidence("1375023957225438977", 2), 2);
  assert.equal(correctedBhConfidence("1375023957225438977", null), null);
  const corrected = snapshot.ranked.find((r) => r.id === BHOI_027_SOURCE_ID);
  assert.equal(corrected?.grade, 3);
  assert.equal(corrected?.score, 1);
});
