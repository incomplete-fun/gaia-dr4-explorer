import { test } from "node:test";
import assert from "node:assert/strict";
import { trendQuery } from "../lib/black-holes/trends";
test("watchlist checks both acceleration catalogues and excludes complete multiple or spectroscopic orbits", () => {
  const params = new URLSearchParams({ preset: "bh-accel", ids: "1967933059893033472" });
  assert.match(trendQuery(params), /nss_acceleration_astro_supp/);
  params.set("preset", "bh-complete");
  const q = trendQuery(params);
  for (const name of ["nss_two_body_orbit_supp", "nss_multiple_orbits_supp", "rvs_two_body_orbit"])
    assert.ok(q.includes(name));
  params.set("ids", "33,invalid");
  assert.throws(() => trendQuery(params));
});
