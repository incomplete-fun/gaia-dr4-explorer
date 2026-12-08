import assert from "node:assert/strict";
import { test } from "node:test";
import { planetQuery,transitOffset } from "../lib/planets";
test("transit windows repeat on either side of the reference epoch",()=>{
  assert.ok(Math.abs(transitOffset(0.9,3,2)+0.1)<1e-10);
  assert.equal(transitOffset(5,3,2),0);
  assert.match(planetQuery(new URLSearchParams("method=ASOI&min=10")),/o.period >= 10/);
  assert.throws(()=>planetQuery(new URLSearchParams("after=anything")));
});
