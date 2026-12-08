import assert from "node:assert/strict";
import { test } from "node:test";
import { epochPhotometry, visitProduct } from "../lib/products";
import type { DatalinkResult } from "../lib/types";

test("a plotted visit keeps its exact ID after photometric filtering and joins across files", () => {
  const columns = ["transit_id","g_obs_time","g_mag"].map(name=>({name,datatype:null,unit:null,arraysize:null,description:null}));
  const a="2014658283977848192", b="2014658283977848193";
  const data: DatalinkResult={type:"EPOCH_PHOTOMETRY",tables:[{file:"one",columns,rows:[[a,10,7],[b,10,null],[b,12,8],[Number(a),13,9]]}]};
  assert.deepEqual(epochPhotometry(data)?.G.transit,[a,b,null]);
  assert.deepEqual(visitProduct(data,b).tables[0].rows,[[b,10,null],[b,12,8]]);
  assert.equal(visitProduct(data,"1").tables.length,0);
});
