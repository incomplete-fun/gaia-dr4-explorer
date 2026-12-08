import assert from "node:assert/strict";
import { test } from "node:test";
import { spectralDifference } from "../lib/spectral-twins";
test("twins are brightness-independent and require common coverage",()=>{
  const a={wavelength:[410,411],flux:[1,3],error:[0.1,null]};
  const b={...a,flux:[10,30]};
  const diff=spectralDifference(a,b)!;
  assert.equal(diff.score,0); assert.equal(diff.error[1],null);
  assert.equal(spectralDifference(a,{...b,wavelength:[410,412]}),null);
});
