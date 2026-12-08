import assert from "node:assert/strict";
import { test } from "node:test";
import { clusterMembers } from "../lib/cluster";
test("motion polygon and parallax cuts agree across fields", () => {
  const r = {pmra:0, pmdec:0, parallax:1};
  const rows = [r, {...r,pmra:10}, {...r,parallax:null}, {...r,pmra:null}];
  assert.deepEqual(clusterMembers(rows,{x:[-1,1,0],y:[-1,-1,2]},0,2),[r]);
});
