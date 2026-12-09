import assert from "node:assert/strict";
import { test } from "node:test";
import { GAIA_T0_JD, observerPosition } from "../lib/astro";
import { fitLens, type FluxPoint } from "../lib/black-holes/lens-fit";
import { binaryImages, singleImage } from "../lib/black-holes/lens-images";
import { surveyCurves, surveyURL, importedFlux } from "../lib/black-holes/lens-photometry";
import type { AstroObs } from "../lib/products";

test("binary images have the expected symmetry, image counts and distant point-lens limit", () => {
  const inside = binaryImages(0.1, 0.05, 1, 1)!,
    reflected = binaryImages(-0.1, -0.05, 1, 1)!;
  assert.equal(inside.images, 5);
  assert.ok(Math.abs(inside.A - reflected.A) < 1e-8);
  assert.ok(Math.abs(inside.dx + reflected.dx) < 1e-8);
  const far = binaryImages(8, 4, 1, 0.7)!,
    single = singleImage(8, 4)!;
  assert.equal(far.images, 3);
  assert.ok(Math.abs(far.A - single.A) < 0.0002);
  assert.ok(Math.abs(far.dx - single.dx) < 0.002);
});

test("IRSA and uploaded curves preserve flux uncertainties, epochs and distinct objects", () => {
  const csv =
    "oid,hjd,mag,magerr,catflags,ra,dec,filtercode\n10000000000000001,2458216.88,18,0.02,0,255,11,zr\n10000000000000002,2458217,17,0.01,1,255,11,zr";
  const [g] = surveyCurves(csv, 255, 11);
  assert.equal(g.oid, "10000000000000001");
  assert.equal(g.points.length, 1);
  assert.equal(g.points[0].flux, 1);
  assert.equal(g.distance, 0);
  assert.equal(surveyURL(10, 0, 58000, 58100).searchParams.get("TIME"), "58000 58100");
  assert.throws(() => surveyURL(400, 0, 58000, 58100));
  assert.throws(() => surveyCurves("ERROR", 0, 0));
  assert.throws(() => importedFlux("bjd_tcb,flux,error,band\n2458216,1,-1,r"));
  assert.equal(importedFlux("bjd_tcb,flux,error,band\n2458216,1,0.01,r")[0].t, 2458216 - GAIA_T0_JD);
});

test("joint binary-lens fit distinguishes injected anomalies and recovers the component masses when measured", () => {
  const t0 = 3000,
    te = 75,
    n = 0.2,
    e = 0.1,
    u = 0.3,
    q = 0.65,
    s = 1.1,
    a = Math.PI / 3,
    radius = 8;
  const event = {
    paczynski2_tmax: t0,
    paczynski2_te: te,
    paczynski2_u0: u,
    paczynski2_parallax_north: n,
    paczynski2_parallax_east: e,
    paczynski3_einstein_radius: radius,
  };
  // RA=Dec=0 projects the observer's equatorial Y and Z axes onto east and north.
  const earth = (t: number) => {
    const v = observerPosition(t + GAIA_T0_JD);
    return [v.Z / 1.01, v.Y / 1.01];
  };
  const before = earth(t0 - 0.05),
    after = earth(t0 + 0.05),
    ref = earth(t0);
  const sky: AstroObs[] = [],
    photo: FluxPoint[] = [];
  for (let i = 0; i < 94; i++) {
    const t = t0 + (i - 44) * 6.13,
      at = earth(t),
      [north, east] = at.map((v, j) => v - ref[j] - ((t - t0) * (after[j] - before[j])) / 0.1);
    const l = (t - t0) / te + n * north + e * east,
      b = u + n * east - e * north;
    const im = binaryImages(l * Math.cos(a) - b * Math.sin(a), l * Math.sin(a) + b * Math.cos(a), s, q)!;
    const dx = im.dx * Math.cos(a) + im.dy * Math.sin(a),
      dy = -im.dx * Math.sin(a) + im.dy * Math.cos(a);
    photo.push({ t, flux: 900 * im.A + 100 + 0.15 * Math.sin(i * 3.7), error: 1, band: "Gaia G" });
    const angle = i * 1.17,
      dilution = (900 * im.A) / (900 * im.A + 100),
      pi = Math.hypot(n, e);
    const w =
      (radius * dilution * (Math.sin(angle) * (e * dx + n * dy) + Math.cos(angle) * (n * dx - e * dy))) / pi;
    sky.push({
      t,
      w: w + 0.001 * Math.cos(i),
      theta: (angle * 180) / Math.PI,
      werr: 0.02,
      pf: Math.sin(i / 5),
      transit: String(i),
      used: true,
    });
  }
  const fit = fitLens(event, photo, sky, 0, 0);
  assert.ok(fit);
  assert.ok(fit.deltaBIC > 10);
  assert.ok(Math.abs(fit.q - q) < 0.02, "Recovered q " + fit.q);
  assert.ok(fit.masses);
  const m = radius / (8.144 * Math.hypot(n, e) * (1 + q));
  [m, m * q].forEach((v, i) => assert.ok(fit.masses![i][0] < v && fit.masses![i][1] > v));
  const unlensed = photo.map((p, i) => ({
    ...p,
    flux: 900 * singleImage((p.t - t0) / te, u)!.A + 100 + 0.1 * Math.sin(i),
  }));
  const one = fitLens(event, unlensed, [], 0, 0);
  assert.ok(one);
  assert.ok(one.deltaBIC < 10);
  assert.equal(one.masses, null);
});
