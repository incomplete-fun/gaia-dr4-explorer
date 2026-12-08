"use client";
import { DUST_LIMIT } from "../dust";
import { createLimiter, tapQuery } from "./api";
import type { TableResult } from "../types";

// ESA limits the execution time of joins across the all-sky tables. Select a
// sky sample first, then look up its measurements with indexed identifier lists.
export async function skySampleQuery(params: Record<string,string>, signal?: AbortSignal, query = tapQuery): Promise<TableResult> {
  const dust = params.preset === "dust", twins = params.preset === "spectral-twins";
  const images = params.preset === "discover" && params.product === "has_residual_image";
  if (!dust && !twins && !images) return query(params,signal);
  const samplePreset = dust ? "dust-sample" : twins ? "twins-sample" : "image-sample";
  const detailPreset = dust ? "dust-values" : twins ? "xp-available" : "image-available";
  const sample = await query({...params,preset:samplePreset},signal);
  const index = sample.columns.findIndex(c=>c.name==="source_id");
  const rows = sample.rows.slice(0,twins ? 200 : DUST_LIMIT);
  if (!rows.length) return {columns:sample.columns,rows:[]};
  const limit = createLimiter(3);
  const jobs:Promise<TableResult>[] = [];
  for (let i=0; i<rows.length; i+=80) {
    const ids = rows.slice(i,i+80).map(r=>String(r[index])).join(",");
    jobs.push(limit(async ()=>{
      signal?.throwIfAborted();
      return query({preset:detailPreset,ids},signal);
    }));
  }
  const details = await Promise.all(jobs);
  const byId = new Map<string,unknown[]>();
  for (const t of details) {
    const column=t.columns.findIndex(c=>c.name==="source_id");
    for (const r of t.rows) byId.set(String(r[column]),r);
  }
  const matches = rows.flatMap(r=>{
    const detail=byId.get(String(r[index]));
    return detail ? [dust ? detail : r] : [];
  });
  return {columns:dust ? details[0].columns : sample.columns, rows:twins ? matches.slice(0,12) : matches,
    ...(sample.rows.length>DUST_LIMIT && !twins ? {sampleNote:dust ? "Sample restricted to the first 1,000 stars in random-index order."
      : "Searched the 1,000 brightest eligible stars in this field."} : {})};
}
