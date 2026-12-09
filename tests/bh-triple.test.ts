import { test } from "node:test";
import assert from "node:assert/strict";
import { tripleSignal } from "../lib/black-holes/three-body";
import { testTriples } from "../lib/black-holes/triple-search";
import { rvModel } from "../lib/astro";
const outer = { period: 180, e: 0.22, omegaDeg: 38, tPeri: 40, k: 35 },
  inner = { period: 11, q: 0.5, tilt: 0, phase: Math.PI / 2 };
const times = Array.from({ length: 48 }, (_, i) => i * 4.7 + Math.sin(i) * 1.1);
test("Jacobi integration converges and rejects unstable or impossible configurations", () => {
  const coarse = tripleSignal(times, outer, inner, 1, 9)!,
    fine = tripleSignal(times, outer, inner, 1, 9, 32)!;
  assert.ok(Math.abs(fine[0]) < 1e-10);
  const signal = Math.max(...fine.map(Math.abs));
  assert.ok(signal > 0.01);
  assert.ok(Math.max(...fine.map((v, i) => Math.abs(v - coarse[i]))) < signal * 0.02);
  assert.equal(tripleSignal(times, outer, { ...inner, period: 150 }, 1, 9), null);
  assert.equal(tripleSignal(times, { ...outer, k: 800 }, inner, 1, 9), null);
});
test("a pure Keplerian has no training improvement from inner binaries", () => {
  const points = times.map((t) => ({
    time: t,
    rv: rvModel(t, outer, 35, 10),
    error: 0.02,
    instrument: "test",
    use: "test",
  }));
  points[0].use = "held-out";
  points[1].use = "held-out";
  const result = testTriples([...points, { ...points[0], instrument: "uncalibrated" }], outer, 1, 9, 11, null);
  assert.ok(result?.best);
  assert.ok(result.best.training <= 0.001);
  assert.equal(result.test, 2);
  assert.equal(result.excluded, 1);
  assert.equal(result.reference, "test");
});
