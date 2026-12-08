import assert from "node:assert/strict";
import { test } from "node:test";
import { residualPixels,IMAGE_SIDE } from "../lib/residual-image";
test("residual image preserves pixel ordering, blanks and exact dimensions",()=>{
  const flux=Array(IMAGE_SIDE**2).fill(null); flux[IMAGE_SIDE+2]=-2;
  const p=residualPixels({flux_map:flux})!;
  assert.equal(p[1][2],-2); assert.equal(p[2][1],null);
  assert.equal(residualPixels({flux_map:[1]}),null);
});
