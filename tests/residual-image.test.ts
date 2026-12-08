import assert from "node:assert/strict";
import { test } from "node:test";
import { residualPixels,IMAGE_SIDE } from "../lib/residual-image";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Field from "../components/panels/Field";
import type { SourceData } from "../lib/client/useSourceData";
test("residual image preserves pixel ordering, blanks and exact dimensions",()=>{
  const flux=Array(IMAGE_SIDE**2).fill(null); flux[IMAGE_SIDE+2]=-2;
  const p=residualPixels({flux_map:flux})!;
  assert.equal(p[1][2],-2); assert.equal(p[2][1],null);
  assert.equal(residualPixels({flux_map:[1]}),null);
});
test("a flagged image remains available when the main catalogue position is absent",()=>{
  const d = {row:(table:string)=>table==="all_source_flags" ? {has_residual_image:true} : null,
    sourceId:"123", datalink:{}, retry:0} as SourceData;
  const html=renderToStaticMarkup(createElement(Field,{d}));
  assert.match(html,/Load residual image/);
  assert.match(html,/field charts require a catalogue position/);
});
