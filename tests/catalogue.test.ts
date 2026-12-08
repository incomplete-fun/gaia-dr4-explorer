import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Tables, { catalogueExport } from "../components/panels/Tables";
import { sourceIsAbsent, type SourceData } from "../lib/client/useSourceData";
import { parseSourceInput } from "../lib/ids";
import type { TableResult } from "../lib/types";

const id = "2014658283977848192";
const empty: TableResult = { columns: [], rows: [] };
const rows: TableResult = { columns: [{ name: "source_id", datatype: "long", arraysize: null, description: null, unit: null }], rows: [[id]] };
const counts = { gaia_source: 0, all_source_flags: 0, spurious_signal: 1 };
const initial: SourceData["tables"] = {
  gaia_source: { state: "done", data: empty },
  all_source_flags: { state: "done", data: empty },
};

function source(probe: SourceData["probe"], tables = initial): SourceData {
  return {
    sourceId: id, probe, tables, datalink: {},
    table: (name) => tables[name]?.state === "done" ? tables[name].data : null,
    row: () => null, rows: () => [], dl: () => null,
    loadTable() {}, loadDatalink() {}, loadMissing() {}, reloadAll() {},
    gen: 0, retry: 0, refresh: false,
  };
}

test("source search validates the whole input and preserves exact IDs", () => {
  for (const value of [id, ` Gaia DR4 ${id} `, `DR3 ${id}`, `gaia edr3 ${id}`, "2,014,658,283,977,848,192", "2_014_658_283_977_848_192"]) {
    assert.equal(parseSourceInput(value)?.id, id);
  }
  assert.deepEqual(parseSourceInput("9223372036854775807"), { id: "9223372036854775807", release: "DR4" });
  for (const release of ["DR1", "DR2", "EDR3", "DR3", "DR4"]) {
    assert.deepEqual(parseSourceInput(`gaia ${release.toLowerCase()} ${id}`), { id, release });
  }
  for (const value of ["", "0", "9223372036854775808", `1${id}`, `DR4 1${id}`, `text ${id}`, `DR4 ${id} extra`, "-123", "1.23", "1 23"]) {
    assert.equal(parseSourceInput(value), null, value);
  }
});

test("an empty main row waits for a successful probe of the remaining tables", () => {
  for (const probe of [{ state: "idle" }, { state: "loading" }, { state: "error", error: "busy" }] as const) {
    assert.equal(sourceIsAbsent(source(probe)), false);
  }
  assert.equal(sourceIsAbsent(source({ state: "done", data: counts })), false);
  const absent = { state: "done", data: { ...counts, spurious_signal: 0 } } as const;
  assert.equal(sourceIsAbsent(source(absent)), true);
  assert.equal(sourceIsAbsent(source(absent, { ...initial, gaia_source: { state: "done", data: rows } })), false);
});

test("Download all is available only when every matching catalogue table has loaded", () => {
  const probe = { state: "done", data: { ...counts, gaia_source: 1 } } as const;
  const tables = { ...initial, gaia_source: { state: "done", data: rows } } as const;
  const incomplete = [
    source({ state: "loading" }, tables), source({ state: "error", error: "busy" }, tables), source(probe, tables),
    source(probe, { ...tables, spurious_signal: { state: "loading" } }),
    source(probe, { ...tables, spurious_signal: { state: "error", error: "timeout" } }),
  ];
  for (const d of incomplete) {
    assert.equal(catalogueExport(d), null);
    assert.match(renderToStaticMarkup(createElement(Tables, { d })), /<button[^>]*disabled[^>]*>Download all/);
  }
  const d = source(probe, { ...tables, spurious_signal: { state: "done", data: rows } });
  assert.deepEqual(catalogueExport(d), { gaia_source: rows, spurious_signal: rows });
  assert.doesNotMatch(renderToStaticMarkup(createElement(Tables, { d })), /<button[^>]*disabled[^>]*>Download all/);
});

test("source comparison preserves selection order, distinguishes missing stars and prints uncertainties", async () => {
  const { comparisonIds } = await import("../lib/compare");
  const { ComparisonTable } = await import("../components/CompareSources");
  const ids = comparisonIds(`42, ${id}\n0042`);
  assert.deepEqual(ids, ["42", id]);
  for (const raw of ["", "DR3 42", "123x", "1 2 3 4 5 6 7 8 9"]) assert.throws(() => comparisonIds(raw));
  const html = renderToStaticMarkup(createElement(ComparisonTable, { ids, rows: [{ source_id: id, parallax: 1, parallax_error: 0.2 }] }));
  assert.ok(html.indexOf("/source/42") < html.indexOf("/source/" + id));
  assert.match(html, /No main catalogue row/);
  assert.match(html, /1.00 ± 0.20/);
});

test("share links round-trip each setting while preserving legacy tab fragments", async () => {
  const { changeView } = await import("../lib/client/analysisView");
  let hash = changeView("#photometry", "light", "fold", "time");
  hash = changeView(hash, "band", "BP", "G");
  hash = changeView(hash, "periodSource", "RR Lyrae (pf)", "Periodogram peak");
  assert.equal(new URLSearchParams(hash.split("?")[1]).get("periodSource"), "RR Lyrae (pf)");
  hash = changeView(hash, "band", "G", "G");
  hash = changeView(hash, "tab", "field", "overview");
  assert.equal(hash, "#field?light=fold&periodSource=RR+Lyrae+%28pf%29");
  assert.equal(changeView("", "tab", "kinematics", "overview"), "#kinematics");
});
