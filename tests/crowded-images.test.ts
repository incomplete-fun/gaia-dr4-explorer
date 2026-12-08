import assert from "node:assert/strict";
import test from "node:test";
import { inflateSync } from "node:zlib";
import { coversPosition, fitsUrl, imageQuery } from "../lib/crowded-images";
import { previewFits } from "../lib/server/crowded-image";

test("filters true detector footprints, including a meridian crossing", () => {
  const r = { image_boundaries_ra: [359.9, .1, .1, 359.9], image_boundaries_dec: [-.1,-.1,.1,.1] };
  assert.ok(coversPosition(r, 0, 0));
  assert.equal(coversPosition(r, .2, 0), false);
  assert.equal(coversPosition(r, 180, 0), false);
  assert.throws(() => imageQuery(new URLSearchParams("ra=&dec=0")));
  assert.throws(() => fitsUrl("constructor","82"));
  assert.throws(() => imageQuery(new URLSearchParams("region=unknown")));
  assert.match(imageQuery(new URLSearchParams("ra=0&dec=0")), /image_boundaries_ra/);
});

function header(fields: Record<string,string|number>) {
  return Buffer.from((Object.entries(fields).map(([k,v]) => (k.padEnd(8) + "= " + v).padEnd(80)).join("") + "END".padEnd(80)).padEnd(2880));
}
const id = "995294648338677102";
const source = "4049980772399852672";
function fits(fake = false) {
  const primary = header({ SIMPLE: "T", BITPIX: -32, NAXIS: 2, NAXIS1: 2, NAXIS2: 2, OBJECT: "'LMC'", ID: id, FAKEPTS: fake ? "T" : "F" });
  const pixels = Buffer.alloc(2880);
  [0,0,8,8].forEach((v,i) => pixels.writeFloatBE(v,i*4));
  const starHeader = header({ XTENSION: "'BINTABLE'", NAXIS1: 40, NAXIS2: 1, TFIELDS: 5,
    TTYPE1:"'source_id'",TFORM1:"'1K'", TTYPE2:"'ra'",TFORM2:"'1D'", TTYPE3:"'dec'",TFORM3:"'1D'",
    TTYPE4:"'x'",TFORM4:"'1D'", TTYPE5:"'y'",TFORM5:"'1D'" });
  const row = Buffer.alloc(40);
  row.writeBigInt64BE(BigInt(source)); [12,34,1,2].forEach((v,i) => row.writeDoubleBE(v,(i+1)*8));
  return new Blob([Buffer.concat([primary,pixels,starHeader,row])]).stream();
}
test("decodes detector orientation and preserves the exact ID of a reference star", async () => {
  const p = await previewFits(fits(), id, "LMC");
  assert.deepEqual(p.stars, [{id:source, ra:12,dec:34,x:1,y:2}]);
  const png = Buffer.from(p.png,"base64"), at = png.indexOf("IDAT");
  const raw = inflateSync(png.subarray(at+4, at+4+png.readUInt32BE(at-4)));
  assert.deepEqual([...raw],[0,255,255,0,0,0]);
  assert.deepEqual((await previewFits(fits(true), id, "LMC")).stars, []);
  await assert.rejects(previewFits(fits(), "123","LMC"),/observation ID/);
});
