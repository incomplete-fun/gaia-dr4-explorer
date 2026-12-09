import { test } from "node:test";
import assert from "node:assert/strict";
import { lensMass, lensMagnitude } from "../lib/black-holes/lensing";
import lenses from "../lib/black-holes/dark-lenses.json";
test("blended magnification uses baseline flux; mass requires positive angular radius and parallax", () => {
  const r = { paczynski1_u0: 0.2, paczynski1_tmax: 100, paczynski1_te: 20, paczynski1_g0: 16, paczynski1_fs_g: 0 };
  assert.equal(lensMagnitude(r, 100, 1), 16);
  assert.ok(lensMagnitude({ ...r, paczynski1_fs_g: 1 }, 100, 1)! < 15);
  assert.equal(
    lensMass({ paczynski3_einstein_radius: 8.144, paczynski2_parallax_north: 0.6, paczynski2_parallax_east: 0.8 }),
    1,
  );
  assert.equal(lensMass({}), null);
  assert.equal(new Set(lenses.map((l) => l.source)).size, 28);
});
