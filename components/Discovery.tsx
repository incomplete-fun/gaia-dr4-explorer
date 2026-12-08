"use client";

import Link from "next/link";
import { useState } from "react";
import { CLASSES, PRODUCTS, SAMPLE_LIMIT, discoveryQuery } from "@/lib/discover";
import { useTapResult } from "@/lib/client/useTapResult";
import { rowsAsObjects, type Row } from "@/lib/types";
import { fmt, num } from "@/lib/astro";
import { Card, Gate } from "./ui";
import Plot from "./Plot";
import { SaveTargets } from "./ObservingLists";

export function Discovery({ query }: { query: string }) {
  const sp = new URLSearchParams(query);
  let adql = "", error = "";
  const imageSample = sp.get("product")==="has_residual_image";
  if (query) { try { adql = discoveryQuery(sp,imageSample); } catch (e) { error = (e as Error).message; } }
  const { result, retry } = useTapResult(adql ? "preset=discover&" + query : null);
  const fields = [["ra", "RA (°)"], ["dec", "Dec (°)"], ["radius", "Radius (°)"], ["bright", "Bright G limit"], ["faint", "Faint G limit"], ["plx", "Minimum parallax (mas)"], ["snr", "Minimum parallax / error"]];
  return <>
    <form action="/discover" className="card controls">
      {fields.map(([key, label], i) => <label key={key}>{label}<input name={key} type="number" step="any" required={i < 3} defaultValue={sp.get(key) ?? (key === "radius" ? "1" : "")} style={{ width: 92 }} /></label>)}
      <label>Variability class<select name="variability" defaultValue={sp.get("variability") ?? ""}><option value="">Any</option>{Object.entries(CLASSES).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label>Available product<select name="product" defaultValue={sp.get("product") ?? ""}><option value="">Any</option>{Object.entries(PRODUCTS).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label><input type="checkbox" name="rv" value="1" defaultChecked={sp.get("rv") === "1"} /> Measured radial velocity</label>
      <label><input type="checkbox" name="sb2" value="1" defaultChecked={sp.get("sb2") === "1"} /> Two-component orbit</label>
      <button className="primary">Find sources</button>
    </form>
    {error && <p role="alert">{error}</p>}
    {adql && <Card title="Matching sources">
      <Gate st={result} label="Searching the catalogue" onRetry={retry}>{(data) => <>
        {data.sampleNote && <p>{data.sampleNote}</p>}<Sample rows={rowsAsObjects(data)} byMagnitude={imageSample} /></>}</Gate>
      <details><summary>Archive query (ADQL)</summary><pre style={{ overflowX: "auto" }}>{adql}</pre></details>
      {imageSample && <p className="note">The sample is checked against all_source_flags.has_residual_image by source ID.</p>}
    </Card>}
  </>;
}

function Sample({ rows, byMagnitude }: { rows: Row[]; byMagnitude:boolean }) {
  const [selected, select] = useState<string[]>([]);
  const displayed = rows.slice(0, SAMPLE_LIMIT);
  const plotted = displayed.filter(r => num(r.bp_rp) != null && num(r.phot_g_mean_mag) != null);
  const list = selected.length ? displayed.filter(r => selected.includes(String(r.source_id))) : displayed;
  return <>
    <p>{rows.length > SAMPLE_LIMIT ? `More than ${SAMPLE_LIMIT} matches. Showing the first ${SAMPLE_LIMIT} by ${byMagnitude ? "G magnitude" : "source ID"}.` : `${rows.length} matching sources.`}</p>
    {!!plotted.length && <><p className="note">Select a point or drag a box to see its sources below.</p>
      <Plot data={[{ type: "scatter", mode: "markers", x: plotted.map(r=>r.bp_rp), y: plotted.map(r=>r.phot_g_mean_mag), customdata: plotted.map(r=>String(r.source_id)), hovertemplate: "%{customdata}<br>BP−RP %{x:.2f} · G %{y:.2f}<extra></extra>" }]}
        layout={{ dragmode: "select", showlegend: false, xaxis: {title:{text:"BP−RP (mag)"}}, yaxis:{title:{text:"Apparent G (mag)"},autorange:"reversed"} }}
        config={{ modeBarButtonsToRemove: ["autoScale2d"] }} onClick={ev=>select([String(ev.points[0].customdata)])} onSelected={ev=>select((ev?.points ?? []).map((p: {customdata: string})=>p.customdata))} /></>}
    {selected.length > 0 && <button onClick={()=>select([])}>Show all matches</button>}
    {!!list.length && <div className="controls"><SaveTargets ids={list.map(r=>String(r.source_id))} /></div>}
    {!!list.length && <div className="table-wrap"><table className="data"><thead><tr>{["Gaia DR4 source", "G (mag)", "BP−RP", "Parallax (mas)", "RV (km/s)", "Class"].map(s=><th key={s}>{s}</th>)}</tr></thead>
      <tbody>{list.map(r=><tr key={String(r.source_id)}><td><Link prefetch={false} href={`/source/${r.source_id}`}>{String(r.source_id)}</Link></td>{["phot_g_mean_mag","bp_rp","parallax","radial_velocity","phot_variable_best_class"].map(k=><td key={k}>{fmt(r[k])}</td>)}</tr>)}</tbody></table></div>}
  </>;
}
