import assert from "node:assert/strict";
import {test} from "node:test";
import {plotNotebook} from "../lib/notebook";
import {epochPhotometry} from "../lib/products";
test("notebook keeps exact IDs, typed plot arrays and editable fold controls",()=>{
  const id="9000000000000000001";
  const ep=epochPhotometry({type:"EPOCH_PHOTOMETRY",tables:[{file:"test",columns:["band","time","mag"].map(name=>({name,datatype:null,arraysize:null,unit:null,description:null})),rows:[["RP",20,13]]}]})!;
  const nb=plotNotebook("Fold", "https://example.org/source/"+id, [{y:new Float32Array([3,5])}],{},[],{id,band:"RP",period:2.5,harmonics:2,photometry:ep});
  const code=nb.cells.filter(c=>c.cell_type==="code").map(c=>c.source.join("")).join("\n");
  assert.equal(nb.nbformat,4);
  for (const v of [id,'band = "RP"',"period_days = 2.5","harmonics = 2","include_rejected = False","[3,5]","read_band(product, band)"]) assert.ok(code.includes(v),v);
});
