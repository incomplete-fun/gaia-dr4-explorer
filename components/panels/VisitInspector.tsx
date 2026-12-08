"use client";

import { fmt, gaiaTimeToDate, pm } from "@/lib/astro";
import type { SourceData } from "@/lib/client/useSourceData";
import { doubleEpochRv, epochRv, visitProduct, xpEpoch, type EpochPhot } from "@/lib/products";
import { rowsAsObjects, type DatalinkResult } from "@/lib/types";
import { Gate } from "../ui";
import Plot from "../Plot";

const bands = ["G", "BP", "RP"] as const;

function Flags({ data }: { data: DatalinkResult }) {
  const labels: string[] = [];
  for (const table of data.tables) for (const row of rowsAsObjects(table)) {
    for (const field of table.columns) {
      const value = row[field.name];
      if (value != null && (/flag|reject|invalid_reason|outlier_status/i.test(field.name) || (data.type.startsWith("EPOCH_FLAGS_") && !field.name.endsWith("_id")))) {
        labels.push(`${field.name} = ${Array.isArray(value) ? value.join(", ") : value}`);
      }
    }
  }
  return labels.length ? <details><summary>Archive quality flags</summary><ul>{[...new Set(labels)].map(l=><li className="mono" key={l}>{l}</li>)}</ul></details> : <p className="note">No quality flags returned for this visit.</p>;
}

export default function VisitInspector({ d, ep, visit, select }: { d: SourceData; ep: EpochPhot; visit: string; select: (id: string) => void }) {
  const visits = new Map<string, number>();
  for (const band of bands) ep[band].transit.forEach((id, i) => { if (id && !visits.has(id)) visits.set(id, ep[band].t[i]); });
  const sorted = [...visits].sort((a,b) => a[1]-b[1]);
  function product(type: string, label: string, render?: (v: DatalinkResult) => React.ReactNode) {
    return <div key={type}><h4>{label}</h4><Gate st={d.datalink[type]} label={label} absent="No product available." onRetry={()=>d.loadDatalink(type)}>
      {dl => { const matched = visitProduct(dl, visit);
        return matched.tables.length ? <>{render?.(matched)}<Flags data={matched} /></> : <p>No matching transit in the returned product.</p>; }}
    </Gate></div>;
  }
  const meta = bands.map(b => { const i = ep[b].transit.indexOf(visit); return i < 0 ? null : ep[b].mag[i]; });
  return <section><h3>Inspect a Gaia visit</h3>
    {sorted.length === 0 ? <p>The returned photometry contains no transit IDs for matching observations.</p> : <>
      <label>Click a light-curve point or choose a transit <select value={visits.has(visit) ? visit : ""} onChange={e=>select(e.target.value)}>
        <option value="">Choose a visit</option>{sorted.map(([id,t])=><option key={id} value={id}>{gaiaTimeToDate(t)} · {id}</option>)}</select></label>
      {visit && !visits.has(visit) && <p>This transit is absent from the returned photometry.</p>}
      {visits.has(visit) && <>
        <p>{bands.map((b,i)=>`${b} ${fmt(meta[i])}`).join(" · ")} · BP−RP {fmt(meta[1] != null && meta[2] != null ? meta[1]-meta[2] : null)} mag</p>
        {product("EPOCH_PHOTOMETRY", "Photometry flags")}
        {product("EPOCH_SPECTRUM_XP", "BP/RP epoch spectrum", dl=>{
          const spectra = xpEpoch(dl);
          return spectra.length ? <Plot data={spectra.flatMap(s=>[
            { name:"BP", x:s.bpPw, y:s.bpFlux }, { name:"RP", x:s.rpPw, y:s.rpFlux },
          ]).filter(t=>t.y.length).map(t=>({...t,type:"scatter",mode:"lines"}))} layout={{xaxis:{title:{text:"Pseudo-wavelength (sample)"}},yaxis:{title:{text:"Epoch flux (e⁻/s)"}}}} /> : <p>No spectral samples in this transit.</p>;
        })}
        {product("EPOCH_PARAMETERS_RVS_SINGLE", "Radial velocity", dl=>{
          const rv = epochRv(dl);
          return <p>{rv?.rv.map((v,i)=>pm(v,rv.err[i],"km/s")).join(", ") || "No velocity measurement."}</p>;
        })}
        {d.datalink.EPOCH_PARAMETERS_RVS_DOUBLE && product("EPOCH_PARAMETERS_RVS_DOUBLE","Double-lined velocities",dl=><p>{doubleEpochRv(dl).map(p=>`${p.component} ${pm(p.rv,p.error,"km/s")}${p.flagged ? " (flagged)" : ""}`).join(" · ") || "No component velocities."}</p>)}
        {d.datalink.EPOCH_FLAGS_VARI && product("EPOCH_FLAGS_VARI","Variability processing flags")}
        {d.datalink.EPOCH_FLAGS_NSS && product("EPOCH_FLAGS_NSS","Binary processing flags")}
      </>}
    </>}
  </section>;
}
