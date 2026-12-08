import assert from "node:assert/strict";
import { test } from "node:test";
import { asteroidQuery } from "../lib/asteroids";
test("asteroid search preserves signed identifiers and distinguishes MPC numbers",()=>{
  const q=(s:string)=>asteroidQuery(new URLSearchParams(s));
  assert.match(q("preset=asteroids&q=004"),/type = 3 AND number_mp = 4/);
  assert.match(q("preset=asteroids&q=O'Brien"),/O''BRIEN/);
  assert.match(q("preset=asteroid-track&id=-9223372036854775808"),/-9223372036854775808/);
  assert.throws(()=>q("preset=asteroid-track&id=-9223372036854775809"));
});
