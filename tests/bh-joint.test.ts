import { test } from "node:test";
import assert from "node:assert/strict";
import { jointMass } from "../lib/black-holes/joint";
import { rvModel, thieleInnesFromRow, thieleInnesOffset } from "../lib/astro";
import type { EpochRv } from "../lib/products";
test("joint epoch fit recovers distance, inclination and mass without reusing a catalogue likelihood", () => {
  const p = 175,
    dt = 36,
    e = 0.22,
    m1 = 1,
    m2 = 6,
    inc = 56,
    omega = 21,
    parallax = 4;
  const a = (Math.cbrt((m1 + m2) * (p / 365.25) ** 2) * m2) / (m1 + m2),
    k = (2 * Math.PI * 149597870.7 * a * Math.sin((inc * Math.PI) / 180)) / (86400 * p * Math.sqrt(1 - e * e));
  const row = {
    period: p * 1.001,
    eccentricity: e,
    arg_periastron: omega,
    pos_ascending_node: 80,
    inclination: inc,
    parallax,
    m2: 5.9,
    t_periastron: dt,
    semi_major_axis: a * parallax,
  };
  const ti = thieleInnesFromRow(row)!,
    el = { period: p, tPeri: 2739.375 + dt, e, omegaDeg: omega };
  const obs = Array.from({ length: 54 }, (_, j) => {
    const t = 1900 + 28 * j + (j % 5),
      th = j * 2.27,
      ang = (th * 180) / Math.PI,
      pf = Math.sin(t * 0.012 + th),
      d = thieleInnesOffset(t, el, ti.A, ti.B, ti.F, ti.G);
    return {
      t,
      w: pf * parallax + d.dra * Math.sin(th) + d.ddec * Math.cos(th),
      theta: ang,
      pf,
      used: true,
      werr: 0.2,
      transit: String(j + 1),
    };
  });
  const t = obs.map((p) => p.t + 3),
    rv = {
      t,
      rv: t.map((t) => rvModel(t, el, k, 20)),
      err: t.map(() => 0.4),
      outlier: t.map(() => false),
    } as EpochRv;
  const fit = jointMass(row, obs, rv, 1, 0.1, 0);
  assert.ok(fit?.converged);
  assert.ok(Math.abs(fit.mass - 6) < 0.03);
  assert.ok(fit.lower! < 6 && fit.upper! > 6);
  assert.ok(Math.abs(fit.parallax - 4) < 0.03);
  assert.equal(jointMass(row, [], rv, 1, 0.1, 0), null);
});
