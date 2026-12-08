import assert from "node:assert/strict";
import { test } from "node:test";
import { epochPosition, skyOffset } from "../lib/release-report";

test("common-epoch positions cross RA zero and require motion when propagating", () => {
  const row = {ra:359.9999, dec:0, ref_epoch:2016, pmra:2400, pmdec:0};
  const p = epochPosition(row, "")!;
  assert.ok(Math.abs(skyOffset(p,row).east - 3.6) < 1e-6);
  assert.equal(epochPosition({...row,pmra:null}, ""), null);
});
