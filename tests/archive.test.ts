import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { gzipSync } from "node:zlib";
import { NextRequest } from "next/server";
import { GET as dataLink } from "../app/api/datalink/route";
import { cacheGet, cachePut } from "../lib/server/cache";
import { parseAny, parseVOTable } from "../lib/server/datalink";

const dir = mkdtempSync(join(tmpdir(), "gaia-archive-test-"));
const dbUrl = `file:${join(dir, "cache.db")}`;
before(() => {
  // These route tests always use their own SQLite file, including on a developer's linked deployment.
  for (const key of Object.keys(process.env)) if (key.endsWith("TURSO_DATABASE_URL")) delete process.env[key];
  delete process.env.VERCEL;
  delete process.env.DATALINK_MOCK_DIR;
  process.env.CACHE_DISABLED = "0";
  process.env.CACHE_FILE_URL = dbUrl;
});
after(() => rmSync(dir, { recursive: true, force: true }));

const request = (path: string) => new NextRequest(`http://localhost/api/${path}`);
const product = (id: string, type = "EPOCH_FLAGS_VARI") => dataLink(request(`datalink?id=${id}&type=${type}`));
const info = (status: string, detail = "") => `<INFO name="QUERY_STATUS" value="${status}">${detail}</INFO>`;
const votable = (content: string) => `<VOTABLE><RESOURCE type="results">${content}</RESOURCE></VOTABLE>`;
const table = (cells = "") => `<TABLE><FIELD datatype="long" name="source_id"/><DATA><TABLEDATA>${cells}</TABLEDATA></DATA></TABLE>`;
const id = "2014658283977848192";
const oneRow = table(`<TR><TD>${id}</TD></TR>`);
const valid = votable(info("OK") + oneRow);

test("VOTable status is read before and after the table, including in compressed products", () => {
  const failure = info("ERROR", "archive &amp; service busy");
  for (const xml of [votable(failure), votable(info("OK") + oneRow + failure)]) {
    assert.throws(() => parseAny(gzipSync(xml), "product.xml.gz"), /archive & service busy/);
  }
  const prefixed = '<v:VOTABLE xmlns:v="urn:votable"><v:RESOURCE type="results"><v:INFO value="ERROR" name="QUERY_STATUS"><![CDATA[missing product]]></v:INFO></v:RESOURCE></v:VOTABLE>';
  assert.throws(() => parseAny(Buffer.from(prefixed), "product.xml"), /missing product/);
  assert.deepEqual(parseVOTable(votable(`<!-- ${failure} -->` + oneRow))[0].rows, [[id]]);
  for (const format of ["BINARY", "BINARY2"]) {
    const bytes = Buffer.alloc(format === "BINARY" ? 8 : 9);
    bytes.writeBigInt64BE(BigInt(id), bytes.length - 8);
    const xml = votable(`<TABLE><FIELD datatype="long" name="source_id"/><DATA><${format}><STREAM encoding="base64">${bytes.toString("base64")}</STREAM></${format}></DATA></TABLE>`);
    assert.deepEqual(parseVOTable(xml)[0].rows, [[id]]);
  }
});

test("DataLink errors stay retryable and a successful empty table is cached", async (t) => {
  const responses = [votable(info("ERROR", "Try later")), votable(info("OK") + table())];
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(responses.shift()));
  const error = await product("101");
  assert.equal(error.status, 502);
  assert.equal(error.headers.get("cache-control"), "no-store");
  assert.match((await error.json()).error, /Try later/);
  const empty = await product("101");
  const hit = await product("101");
  assert.equal(empty.headers.get("x-cache"), "MISS");
  assert.equal(hit.headers.get("x-cache"), "HIT");
  assert.deepEqual((await hit.json()).result.tables[0].rows, []);
  assert.equal(fetch.mock.callCount(), 2);
});

test("DataLink errors use the bulk fallback for supported products", async (t) => {
  // This signed 64-bit ID lies outside the bulk index. The actual fallback can answer locally.
  const sourceId = "9223372036854775807";
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(votable(info("ERROR"))));
  const res = await product(sourceId, "EPOCH_PHOTOMETRY");
  assert.equal(res.status, 200);
  assert.equal((await res.json()).result.source, "cdn");
  assert.equal((await product(sourceId, "EPOCH_PHOTOMETRY")).headers.get("x-cache"), "HIT");
  assert.equal(await cacheGet(`dl:v1:EPOCH_PHOTOMETRY:${sourceId}`), null);
  assert.equal(fetch.mock.callCount(), 1);
});

test("OVERFLOW preserves available rows with a warning and cannot become a cache hit", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(votable(info("OK") + oneRow + info("OVERFLOW"))));
  for (let i = 0; i < 2; i++) {
    const res = await product("102");
    assert.equal(res.headers.get("cache-control"), "no-store");
    const { result } = await res.json();
    assert.equal(result.truncated, true);
    assert.deepEqual(result.tables[0].rows, [[id]]);
  }
  assert.equal(fetch.mock.callCount(), 2);
  assert.equal(await cacheGet("dl:v1:EPOCH_FLAGS_VARI:102"), null);
});

test("legacy error and overflow entries are evicted on read while valid entries remain usable", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(valid));
  for (const [sourceId, status] of [["103", "ERROR"], ["104", "OVERFLOW"]]) {
    await cachePut(`dl:v1:EPOCH_FLAGS_VARI:${sourceId}`, Buffer.from(votable(oneRow + info(status))));
    const res = await product(sourceId);
    assert.equal(res.headers.get("x-cache"), "MISS");
    assert.deepEqual((await res.json()).result.tables[0].rows, [[id]]);
    assert.equal((await product(sourceId)).headers.get("x-cache"), "HIT");
  }
  await cachePut("dl:v1:EPOCH_FLAGS_VARI:105", Buffer.from(valid));
  assert.equal((await product("105")).headers.get("x-cache"), "HIT");
  assert.equal(fetch.mock.callCount(), 2);
});
