import assert from "node:assert/strict";
import { test } from "node:test";
import { skySampleQuery } from "../lib/client/sky-samples";
import { sampleDetailsQuery, twinSampleQuery } from "../lib/sky-samples";
import type { TableResult } from "../lib/types";

const columns = ["source_id"].map(name=>({name,datatype:"long",arraysize:null,unit:null,description:null}));
test("bounded sky searches join exact IDs and preserve shortlist order across batches",async()=>{
  const ids=Array.from({length:170},(_,i)=>String(9000000000000000000n+BigInt(i)));
  let calls=0;
  async function query(p:Record<string,string>):Promise<TableResult> {
    if (p.preset==="twins-sample") return {columns,rows:ids.map(id=>[id])};
    assert.equal(p.preset,"xp-available"); calls++;
    const batch=p.ids.split(",");
    assert.ok(batch.length<=80);
    return {columns,rows:batch.filter(id=>BigInt(id)%2n===1n).reverse().map(id=>[id])};
  }
  const t=await skySampleQuery({preset:"spectral-twins"},undefined,query);
  assert.equal(calls,3);
  assert.deepEqual(t.rows,ids.filter(id=>BigInt(id)%2n===1n).slice(0,12).map(id=>[id]));
  assert.throws(()=>sampleDetailsQuery(new URLSearchParams("preset=dust-values&ids=1,invalid")));
});

test("spectral shortlist searches exactly the target cell and supports missing colour",()=>{
  const id=2014658283977848192n, low=(id>>47n)<<47n;
  const q=twinSampleQuery(new URLSearchParams({id:String(id)}));
  assert.ok(q.includes(`BETWEEN ${low} AND ${low+(1n<<47n)-1n}`));
  assert.match(q,/random_index/);
  assert.throws(()=>twinSampleQuery(new URLSearchParams({id:String(id),colour:"bad"})));
});

test("leaving a sky search cancels detail batches still waiting to run",async()=>{
  const controller=new AbortController();
  let inFlight=0;
  const sample={columns,rows:Array.from({length:400},(_,i)=>[String(i+1)])};
  async function query(p:Record<string,string>) {
    if (p.preset==="dust-sample") return sample;
    if (++inFlight===3) controller.abort();
    return {columns,rows:[]};
  }
  await assert.rejects(skySampleQuery({preset:"dust"},controller.signal,query),{name:"AbortError"});
  assert.equal(inFlight,3);
});
