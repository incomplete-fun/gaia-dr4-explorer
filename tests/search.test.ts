import assert from "node:assert/strict";
import { test } from "node:test";
import { parseSearch } from "../lib/search";
import { GET as resolve } from "../app/api/resolve/route";

test("coordinate search recognises degrees and sexagesimal while preserving source IDs", () => {
  const pos = (ra: number, dec: number) => ({ kind: "position", center: { ra, dec } });
  assert.deepEqual(parseSearch("12,34"), pos(12, 34));
  assert.deepEqual(parseSearch("360 +90"), pos(0, 90));
  for (const raw of ["12:00:00 −00:30:00", "12h00m00s -00°30′00″", "12 00 00 -00 30 00"]) {
    assert.deepEqual(parseSearch(raw), pos(180, -0.5));
  }
  for (const raw of ["12,95", "30:00:00 00:00:00", "2:60:00 -90:00:01", "9223372036854775808", "Gaia DR3 1 extra"]) {
    assert.throws(() => parseSearch(raw), raw);
  }
  assert.deepEqual(parseSearch("2,014,658,283,977,848,192"), { kind: "dr4", id: "2014658283977848192" });
  for (const name of ["61 Cygni", "M31", "HD 189733"]) assert.deepEqual(parseSearch(name), { kind: "name", name });
});

test("name resolution distinguishes missing objects from outages and propagates proper motion", async (t) => {
  const responses = ["busy", "<Sesame><Target><Resolver><jradeg>0</jradeg><jdedeg>0</jdedeg><pmRA>3600</pmRA><pmDE>0</pmDE></Resolver></Target></Sesame>", "<Sesame><Target><INFO>NNNothing found</INFO></Target></Sesame>"];
  t.mock.method(globalThis, "fetch", async () => new Response(responses.shift() ?? "busy"));
  const req = new Request("http://localhost/api/resolve?name=Proxima%20Centauri");
  const found = await resolve(req);
  const data = await found.json();
  assert.equal(data.epoch, 2017.5);
  assert.ok(Math.abs(data.ra - 0.0175) < 1e-8);
  assert.equal((await resolve(req)).status, 404);
  assert.equal((await resolve(req)).status, 502);
});
