import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { gzipSync } from "node:zlib";
import { createClient } from "@libsql/client";
import { NextRequest } from "next/server";
import { GET as dataLink } from "../app/api/datalink/route";
import { GET as tap } from "../app/api/tap/route";
import { tapQuery } from "../lib/client/api";
import { cacheGet, cachePut, claimJob, releaseJob, releaseSubmission, setPendingJob } from "../lib/server/cache";
import { parseAny, parseVOTable } from "../lib/server/datalink";
import { summariseHtml } from "../lib/server/tap";
import { DR4_TABLES, PROBE_PARTS, probeTables } from "../lib/tables";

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
const lookup = (id: string) => tap(request(`tap?preset=table&table=gaia_source&id=${id}`));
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

test("concurrent cold lookups wait for the submission owner and share the completed result", async (t) => {
  const events = new EventEmitter();
  const started = once(events, "submitted");
  let submissions = 0;
  t.mock.method(globalThis, "fetch", async (url: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") {
      if (++submissions === 1) {
        const release = once(events, "release");
        events.emit("submitted");
        await release;
      }
      return new Response(null, { status: 303, headers: { location: "/async/test-job-1" } });
    }
    if (String(url).endsWith("/phase")) return new Response("COMPLETED");
    assert.ok(String(url).endsWith("/results/result"));
    return Response.json({ metadata: [{ name: "source_id", datatype: "long" }], data: [[id]] });
  });
  const owner = lookup("201");
  await started;
  try {
    const waiters = await Promise.all([lookup("201"), lookup("201")]);
    for (const res of waiters) {
      assert.equal(res.status, 202);
      assert.equal(res.headers.get("cache-control"), "no-store");
      assert.deepEqual(await res.json(), { status: "pending", job: null });
    }
  } finally {
    events.emit("release");
  }
  const result = await owner;
  assert.equal(result.status, 200);
  const hit = await lookup("201");
  assert.equal(hit.headers.get("x-cache"), "HIT");
  assert.deepEqual(await result.json(), await hit.json());
  assert.equal(submissions, 1);
});

test("a stale submitter or poller cannot replace a newer claim or publish over its result", async () => {
  const key = "tap:v1:table:gaia_source:202";
  const old = await claimJob(key);
  assert.ok(old.owner && old.claimedAt !== null);
  const db = createClient({ url: dbUrl });
  try {
    await db.execute({ sql: "UPDATE jobs SET claimed_at = 0 WHERE key = ?", args: [key] });
    const fresh = await claimJob(key);
    assert.ok(fresh.owner && fresh.claimedAt !== null);
    await setPendingJob(key, 0, "stale-job");
    await releaseSubmission(key, 0);
    await setPendingJob(key, fresh.claimedAt, "fresh-job");
    await cachePut(key, "stale", { job: "stale-job" });
    await releaseJob(key, "stale-job");
    assert.equal(await cacheGet(key), null);
    assert.deepEqual(await claimJob(key), { owner: false, job: "fresh-job" });
  } finally {
    db.close();
  }
});

test("a failed job releases its claim and an incomplete inventory can be retried", async (t) => {
  let submissions = 0;
  const counts = DR4_TABLES.map(({ name }) => [name, 0]);
  const metadata = [{ name: "table_name", datatype: "char" }, { name: "n", datatype: "long" }];
  t.mock.method(globalThis, "fetch", async (url: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") {
      submissions++;
      return new Response(null, { status: 303, headers: { location: `/async/probe-job-${submissions}` } });
    }
    if (String(url).endsWith("/phase")) return new Response(submissions === 1 ? "ERROR" : "COMPLETED");
    if (String(url).endsWith("/error")) return new Response("Archive query failed");
    return Response.json({ metadata, data: submissions === 2 ? counts.slice(1) : counts });
  });
  const query = () => tap(request("tap?preset=probe&id=203"));
  assert.equal((await query()).status, 422);
  const incomplete = await query();
  assert.equal(incomplete.status, 502);
  assert.match((await incomplete.json()).error, /incomplete catalogue/);
  assert.equal(await cacheGet("tap:v1:probe:203"), null);
  const complete = await query();
  assert.deepEqual((await complete.json()).result.rows, counts);
  assert.equal((await query()).headers.get("x-cache"), "HIT");
  assert.equal(submissions, 3);
});

test("probe parts cover every table once, run as separate jobs and reuse an older whole-list answer", async (t) => {
  const parts = Array.from({ length: PROBE_PARTS }, (_, i) => probeTables(i));
  assert.deepEqual(parts.flat(), DR4_TABLES);
  const metadata = [{ name: "table_name", datatype: "char" }, { name: "n", datatype: "long" }];
  let submissions = 0;
  t.mock.method(globalThis, "fetch", async (url: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") {
      submissions++;
      const adql = (init.body as URLSearchParams).get("QUERY")!;
      assert.deepEqual([...adql.matchAll(/FROM gaiadr4\.(\w+)/g)].map((m) => m[1]), parts[1].map((x) => x.name));
      return new Response(null, { status: 303, headers: { location: "/async/probe-part-job" } });
    }
    if (String(url).endsWith("/phase")) return new Response("COMPLETED");
    return Response.json({ metadata, data: parts[1].map(({ name }) => [name, 1]) });
  });
  const query = (source: string, part: string) => tap(request(`tap?preset=probe&id=${source}&part=${part}`));
  assert.equal((await query("204", "1")).headers.get("x-cache"), "MISS");
  assert.equal((await query("204", "1")).headers.get("x-cache"), "HIT");
  for (const bad of ["", "-1", "1.5", String(PROBE_PARTS)]) assert.equal((await query("204", bad)).status, 400);

  const columns = metadata.map((m) => ({ ...m, arraysize: null, unit: null, description: null, ucd: null }));
  await cachePut("tap:v1:probe:205", JSON.stringify({ columns, rows: DR4_TABLES.map(({ name }, i) => [name, i]) }));
  for (const [i, tables] of parts.entries()) {
    const res = await query("205", String(i));
    assert.equal(res.headers.get("x-cache"), "HIT");
    assert.deepEqual((await res.json()).result.rows, tables.map((x) => [x.name, DR4_TABLES.indexOf(x)]));
  }
  assert.equal(submissions, 1);
});

test("a long archive error keeps the reason that follows the quoted query", () => {
  const text = summariseHtml(`<uws:message>Cannot execute query '${"SELECT 1 UNION ALL ".repeat(200)}': statement timeout</uws:message>`);
  assert.ok(text.length <= 400);
  assert.match(text, /^Cannot execute query .* … .*statement timeout$/);
});

test("the client polls the original preset until it receives an archive job ID", async (t) => {
  const calls: string[] = [];
  const result = { columns: [], rows: [] };
  const responses = [{ status: "pending", job: null }, { status: "pending", job: "ready-job" }, { status: "done", result }];
  t.mock.method(globalThis, "fetch", async (url: RequestInfo | URL) => {
    calls.push(String(url));
    return Response.json(responses.shift());
  });
  assert.deepEqual(await tapQuery({ preset: "probe", id, refresh: "1" }), result);
  assert.deepEqual(calls, [
    `/api/tap?preset=probe&id=${id}&refresh=1`, `/api/tap?preset=probe&id=${id}&refresh=1&poll=1`, "/api/tap?job=ready-job",
  ]);
});

test("a DR3 lookup returns all candidate DR4 identifiers at full precision", async (t) => {
  const other = "2014658283977848193";
  t.mock.method(globalThis, "fetch", async (url: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") {
      assert.match((init.body as URLSearchParams).get("QUERY")!, new RegExp(`WHERE dr3_source_id = ${id} ORDER BY angular_distance$`));
      return new Response(null, { status: 303, headers: { location: "/async/dr3-candidates" } });
    }
    if (String(url).endsWith("/phase")) return new Response("COMPLETED");
    return new Response(`{"metadata":[{"name":"source_id","datatype":"long"}],"data":[[${other}],[${id}]]}`);
  });
  assert.equal((await tap(request("tap?preset=dr3&id=invalid"))).status, 400);
  const res = await tap(request(`tap?preset=dr3&id=${id}`));
  assert.deepEqual((await res.json()).result.rows, [[other], [id]]);
});
