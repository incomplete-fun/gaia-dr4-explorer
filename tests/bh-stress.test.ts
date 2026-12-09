import assert from "node:assert/strict";
import { test } from "node:test";
import { jyearToGaiaTime, thieleInnesOffset } from "../lib/astro";
import { stressOrbit } from "../lib/black-holes/stress";
test("leave-out fits recover a period between coarse grid points with five nuisance parameters", () => {
  const ref = jyearToGaiaTime(2017.5),
    el = { period: 100.31, e: 0.31, tPeri: ref - 23 };
  const obs = Array.from({ length: 64 }, (_, i) => {
    const t = ref - 530 + i * 16.31 + Math.sin(i) * 4,
      theta = (i * 47.1) % 360,
      pf = Math.cos(i * 0.7),
      angle = (theta * Math.PI) / 180;
    const { dra, ddec } = thieleInnesOffset(t, el, 3.2, 1.8, 0.5, -2.1);
    const w = (7 + dra) * Math.sin(angle) + (1.2 + ddec) * Math.cos(angle) + 2 * pf;
    return { t, theta, pf, w, werr: 0.2, used: true, transit: String(i) };
  });
  const r = stressOrbit(obs, { ...el, period: 100 }, 1, "visit")!;
  assert.equal(r.omissions.length, obs.length);
  assert.ok(Math.abs(r.full.period - el.period) < 0.005);
  assert.ok((r.full.mass ?? 0) > 0);
  assert.equal(stressOrbit(obs.slice(0, 3), el, 1, "season"), null);
});
