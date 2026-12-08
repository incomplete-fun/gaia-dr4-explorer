"use client";
import { useState } from "react";
import { gaiaTimeToDate, fmt, num } from "@/lib/astro";
import { useTapResult } from "@/lib/client/useTapResult";
import { firstRow, rowsAsObjects, type Row } from "@/lib/types";
import Plot from "./Plot";
import { Card, Gate } from "./ui";

export function AsteroidSearch({query}:{query:string}) {
  const lookup=useTapResult("preset=asteroids&q="+encodeURIComponent(query));
  const [pick,setPick]=useState("");
  return <Gate st={lookup.result} label="Asteroid lookup" onRetry={lookup.retry}>{t=>{
    const rows=rowsAsObjects(t);
    if (!rows.length) return <p>No asteroid matches this name or MPC number.</p>;
    const row=rows.find(r=>String(r.source_id)===pick) ?? rows[0];
    return <>{rows.length>1 && <label>Matching asteroid <select value={String(row.source_id)} onChange={e=>setPick(e.target.value)}>{rows.map(r=><option key={String(r.source_id)} value={String(r.source_id)}>{String(r.denomination)} ({String(r.number_mp)})</option>)}</select></label>}
      <Timeline key={String(row.source_id)} id={String(row.source_id)} name={String(row.denomination)} /></>;
  }}</Gate>;
}

function Timeline({id,name}:{id:string;name:string}) {
  const observations=useTapResult("preset=asteroid-track&id="+id);
  const spectrum=useTapResult("preset=asteroid-spectrum&id="+id);
  return <div className="grid"><Card className="span-8" title={name+" observation timeline"}>
    <Gate st={observations.result} label="Astrometry and photometry" onRetry={observations.retry}>{t=>
      <Track rows={rowsAsObjects(t).filter(r=>num(r.epoch_utc)!=null && num(r.ra)!=null && num(r.dec)!=null)} />}</Gate></Card>
    <Card className="span-4" title="Mean reflectance spectrum"><Gate st={spectrum.result} label="Asteroid reflectance" onRetry={spectrum.retry}>{t=>{
      const r=firstRow(t);
      if (!Array.isArray(r?.wavelength) || !Array.isArray(r?.reflectance_spectrum)) return <p>No mean reflectance spectrum was published.</p>;
      return <Plot data={[{mode:"markers+lines",x:r.wavelength,y:r.reflectance_spectrum,error_y:{type:"data",array:r.reflectance_spectrum_error},customdata:r.reflectance_spectrum_flag,
        hovertemplate:"%{x} nm · %{y:.3f}<br>Quality flag %{customdata}<extra></extra>"}]}
        layout={{xaxis:{title:{text:"Wavelength (nm)"}},yaxis:{title:{text:"Reflectance"}}}} />;
    }}</Gate></Card></div>;
}

function Track({rows}:{rows:Row[]}) {
  const [index,setIndex]=useState(0);
  if (!rows.length) return <p>No measured positions returned.</p>;
  const i=Math.min(index,rows.length-1), row=rows[i];
  const transitMag=new Map<string,number>();
  for (const r of rows) { const g=num(r.g_mag); if (g!=null) transitMag.set(String(r.transit_id),g); }
  const mag=(r:Row)=>transitMag.get(String(r.transit_id)) ?? null;
  const choose=(ev:{points?:{customdata?:number}[]})=>{const n=ev.points?.[0]?.customdata;if (n!=null) setIndex(n);};
  const selected={mode:"markers",name:"Selected observation",marker:{size:14,symbol:"circle-open"},customdata:[i]};
  return <><div className="controls"><button disabled={i===0} onClick={()=>setIndex(i-1)}>Previous</button>
    <label>Observation {i+1} of {rows.length} <input type="range" min={0} max={rows.length-1} value={i} onChange={e=>setIndex(+e.target.value)} /></label>
    <button disabled={i+1>=rows.length} onClick={()=>setIndex(i+1)}>Next</button></div>
    <p>{gaiaTimeToDate(Number(row.epoch_utc))} UTC · RA {fmt(row.ra,8)}° · Dec {fmt(row.dec,8)}° · transit G {fmt(mag(row),5)}</p>
    <Plot onClick={choose} data={[{mode:"markers",name:"Measured position",x:rows.map(r=>r.ra),y:rows.map(r=>r.dec),customdata:rows.map((_,i)=>i),marker:{size:5}},
      {...selected,x:[row.ra],y:[row.dec]}]} layout={{xaxis:{title:{text:"Right ascension (degrees)"},autorange:"reversed"},yaxis:{title:{text:"Declination (degrees)"}}}} />
    <Plot onClick={choose} data={[{mode:"markers",name:"Transit G",x:rows.map(r=>r.epoch_utc),y:rows.map(mag),customdata:rows.map((_,i)=>i),marker:{size:5}},
      {...selected,x:[row.epoch_utc],y:[mag(row)]}]} layout={{xaxis:{title:{text:"UTC epoch (JD − 2455197.5)"}},yaxis:{title:{text:"G (mag)"},autorange:"reversed"}}}/>
  </>;
}
