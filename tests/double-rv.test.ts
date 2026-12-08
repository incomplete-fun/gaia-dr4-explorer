import assert from "node:assert/strict";
import { test } from "node:test";
import { doubleEpochRv } from "../lib/products";
import { parseAny } from "../lib/server/datalink";
import { wantedProducts } from "../lib/client/useSourceData";
import { rvModel } from "../lib/astro";

test("SB2 transits apply NSS ordering to velocities, errors and quality flags together", () => {
  const fields = [
    ["obs_time_rv", "double"], ["radial_velocity_primary", "float"], ["radial_velocity_primary_error", "float"],
    ["rv_validity_flag_primary", "boolean"], ["radial_velocity_secondary", "float"],
    ["radial_velocity_secondary_error", "float"], ["rv_validity_flag_secondary", "boolean"], ["is_reordered", "boolean"],
  ];
  const rows = [[0, -30, 2, "F", 30, 1, "T", "T"], [1, 10, 1, "T", "", "", "", "F"], [2, "", "", "", 20, 3, "T", ""]];
  const xml = `<VOTABLE><RESOURCE><TABLE>${fields.map(([n, t]) => `<FIELD name="${n}" datatype="${t}"/>`).join("")}<DATA><TABLEDATA>${rows.map(r => "<TR>" + r.map(v => `<TD>${v}</TD>`).join("") + "</TR>").join("")}</TABLEDATA></DATA></TABLE></RESOURCE></VOTABLE>`;
  const points = doubleEpochRv({ type: "EPOCH_PARAMETERS_RVS_DOUBLE", tables: parseAny(Buffer.from(xml), "double.xml") });
  assert.deepEqual(points.map(p => [p.component,p.rv,p.error,p.flagged,p.ordered]), [
    ["primary", 30, 1, false, true], ["secondary", -30, 2, true, true],
    ["primary", 10, 1, false, true], ["secondary", 20, 3, false, false],
  ]);
  const el = { period: 5, tPeri: 0, e: 0, omegaDeg: 0 };
  assert.equal(points[0].rv - rvModel(0, el, 20, 10), 0);
  assert.equal(points[1].rv - rvModel(0, el, -40, 10), 0);
});

test("double-lined transit requests follow both the fraction and the SB2 flag", () => {
  const product = "EPOCH_PARAMETERS_RVS_DOUBLE";
  assert.ok(wantedProducts(null, { rv_assumed_sb2: true }).includes(product));
  assert.ok(wantedProducts({}, null, { fraction_double_lined: 0.05 }).includes(product));
  assert.ok(!wantedProducts({ has_epoch_rv: true }, { fraction_double_lined: 0 }).includes(product));
});
