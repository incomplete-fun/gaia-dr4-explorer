import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { Row } from "../lib/types";
import { calibrateXp, readCalibration } from "../lib/xp-calibration";

const bytes = readFileSync("public/calibration/dr4-basic-v1.bin");
const model = readCalibration(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
const row: Row = {};
for (const [b, n, id] of [["bp", 51, 0], ["rp", 55, 1]] as const) {
  row[b + "_basis_function_id"] = id;
  row[b + "_coefficients"] = Array.from({ length: n }, (_, i) => i + 15);
  row[b + "_coefficient_errors"] = Array(n).fill(1);
  row[b + "_coefficient_correlations"] = Array(n * (n - 1) / 2).fill(0.125);
}
test("matches GaiaXPy 3.0.0 calibrate with input correction and full covariance", () => {
  const s = calibrateXp(row, model);
  for (const [i, f, e] of [[0, 3.272677068036322e-17, 2.2380183744694075e-18],
    [301, -1.2217832312779424e-18, 6.005928010623103e-20], [684, -3.990453742023081e-17, 1.5761309550665658e-18]]) {
    assert.ok(Math.abs(s.flux[i] / f - 1) < 1e-10);
    assert.ok(Math.abs(s.error[i]! / e - 1) < 1e-10);
  }
});
test("masks the unsupported end of a single band and omits unknown uncertainties", () => {
  const s = calibrateXp({ ...row, rp_coefficients: null, bp_coefficient_correlations: null }, model);
  assert.equal(s.wavelength.at(-1), 641);
  assert.ok(s.error.every(e => e === null));
  assert.equal(calibrateXp({ ...row, bp_coefficients: null }, model).wavelength[0], 635);
  assert.throws(() => calibrateXp({ ...row, bp_basis_function_id: 99 }, model), /basis/);
});
