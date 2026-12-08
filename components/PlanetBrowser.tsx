"use client";
import Link from "next/link";
import { useState } from "react";
import { PLANET_METHODS } from "@/lib/planets";
import { useTapResult } from "@/lib/client/useTapResult";
import { fmt } from "@/lib/astro";
import { rowsAsObjects } from "@/lib/types";
import { Card, Gate } from "./ui";

export function PlanetBrowser() {
  const [filters, setFilters] = useState("method=TROI");
  const [method,setMethod] = useState("TROI");
  const [cursor,setCursor] = useState<string[]>([]);
  const page = new URLSearchParams(filters);
  if (cursor.length) page.set("after",cursor[cursor.length-1]);
  const transit = page.get("method") === "TROI";
  const {result,retry} = useTapResult("preset=planets&"+page);
  return <Card title="Candidate catalogue"><form className="controls" onSubmit={e=>{
    e.preventDefault(); const data = new FormData(e.currentTarget);
    setFilters(new URLSearchParams(Array.from(data,([k,v])=>[k,String(v)])).toString()); setCursor([]);
  }}>
    <label>Detection method <select name="method" value={method} onChange={e=>setMethod(e.target.value)}>
      {Object.entries(PLANET_METHODS).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
    {method!=="TROI" && <label>Orbital solution <select name="orbits"><option value="two">Two-body</option><option value="multiple">Multiple orbits (first period)</option></select></label>}
    <label>Min period (days) <input name="min" type="number" min="0" step="any" /></label>
    <label>Max period (days) <input name="max" type="number" min="0" step="any" /></label><button>Apply filters</button></form>
    <Gate st={result} label="Candidate catalogue" onRetry={retry}>{t=>{
      const all = rowsAsObjects(t);
      const rows = all.length>200 ? all.filter(r=>r.gaia_candidate_id !== all[200].gaia_candidate_id) : all;
      return <>{!rows.length && <p>No candidates match these filters.</p>}
        {!!rows.length && <div className="table-wrap"><table className="data"><thead><tr>{["Candidate","Known system","Period (d)",transit?"Depth (mmag)":"Solution","Archive comments","Evidence"].map(x=><th key={x}>{x}</th>)}</tr></thead>
          <tbody>{rows.map((r,i)=><tr key={i}><td>{String(r.gaia_candidate_id)}</td><td>{String(r.gaia_confirmed_id || r.known_system || "—")}</td><td>{fmt(r.period_days,6)}</td>
            <td>{transit ? fmt(r.transit_depth) : String(r.solution_type ?? "—")}</td><td>{String(r.comments ?? "")}</td><td>
              {transit ? <Link prefetch={false} href={'/source/'+r.source_id+'#photometry'}>Transit visits</Link> : <>
                <Link prefetch={false} href={'/source/'+r.source_id+(page.get("method")==="ASOI"?"#astrometry":"#spectra")}>Measured motion & fit</Link>{" · "}
                <Link prefetch={false} href={'/source/'+r.source_id+'#binary'}>Orbit & masses</Link></>}</td></tr>)}</tbody></table></div>}
        <div className="controls">{cursor.length>0 && <button onClick={()=>setCursor(cursor.slice(0,-1))}>Previous page</button>}
          {all.length>200 && rows.length>0 && <button onClick={()=>setCursor([...cursor,String(rows[rows.length-1].gaia_candidate_id)])}>Next page</button>}</div></>;
    }}</Gate></Card>;
}
