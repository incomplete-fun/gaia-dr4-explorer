import { test } from "node:test";
import assert from "node:assert/strict";
import { rvModel } from "../lib/astro";
import { compareVelocity, skyOrbit } from "../lib/black-holes/velocity";
test("an independent sky orbit resolves the sky-node ambiguity against held-out velocities", () => {
  const o = skyOrbit({
    period: 111,
    parallax: 2,
    t_periastron: 0,
    eccentricity: 0.2,
    semi_major_axis: 1,
    inclination: 60,
    arg_periastron: 24,
    pos_ascending_node: 120,
    solution_type: "Orbital",
  })!;
  const t = Array.from({ length: 19 }, (_, i) => o.el.tPeri + i * 9);
  const points = {
    t,
    rv: t.map((x) => rvModel(x, o.el, -o.k, 30)),
    err: t.map(() => 1),
    outlier: t.map(() => false),
    grvs: [],
    vbroad: [],
    transit: [],
  };
  const fit = compareVelocity(o, points)!;
  assert.equal(fit.best.sign, -1);
  assert.ok(Math.abs(fit.peakOffset) < 1e-10);
  assert.ok(fit.rms < 1e-10 && Math.abs(fit.amplitude - o.k) < 1e-10);
  points.outlier.fill(true);
  assert.equal(compareVelocity(o, points), null);
});
