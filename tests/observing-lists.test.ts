import assert from "node:assert/strict";
import { test } from "node:test";
import { availabilityQuery,importTargets,mergeTargets } from "../lib/observing-lists";
test("CSV imports round-trip multiline notes and exact IDs without duplicating targets",()=>{
  const id="9000000000000000001",note='First, "bright"\nsecond';
  const t=importTargets('source_id,note\r\n'+id+',"First, ""bright""\r\nsecond"\r\n'+id+',');
  assert.deepEqual(t,[{id,note}]);assert.deepEqual(mergeTargets(t,[{id,note:""}]),t);
  assert.throws(()=>importTargets("source_id\n"+id+"\ninvalid"));
  assert.throws(()=>availabilityQuery(new URLSearchParams("ids=1,2x")));
});
