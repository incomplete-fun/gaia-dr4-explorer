import assert from "node:assert/strict";
import { test } from "node:test";
import { samplingWindow, alternativePeaks } from "../lib/cadence";
test("regular sampling produces unit aliases and distinct alternative peaks",()=>{
  const w=samplingWindow([100,101,102,103],[0,0.5,1]);
  assert.equal(w[0],1); assert.ok(w[1]<1e-15); assert.equal(w[2],1);
  assert.deepEqual(alternativePeaks([0,1,2,3,4],[0,1,0,0.8,0],1,1),[3]);
});
