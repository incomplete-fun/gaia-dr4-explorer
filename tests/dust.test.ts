import assert from "node:assert/strict";
import { test } from "node:test";
import { dustBins,dustQuery } from "../lib/dust";
test("sightline bins retain zero extinction and exclude missing estimates",()=>{
  const rows=[[99,0],[101,1],[145,3],[155,null]].map(([distance_gspphot,ag_gspphot])=>({distance_gspphot,ag_gspphot}));
  assert.deepEqual(dustBins(rows,100),[{center:50,median:0,count:1},{center:150,median:2,count:2}]);
  assert.throws(()=>dustQuery(new URLSearchParams("ra=&dec=0&radius=0.1")));
});
