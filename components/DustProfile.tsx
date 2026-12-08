"use client";
import { useState } from "react";
import { DUST_LIMIT,dustBins } from "@/lib/dust";
import { num } from "@/lib/astro";
import { useTapResult } from "@/lib/client/useTapResult";
import { rowsAsObjects, type Row } from "@/lib/types";
import Plot from "./Plot";
import { Card,Gate } from "./ui";

function interval(rows:Row[],field:string) {
  const delta=(r:Row,k:string,sign:number)=>{
    const center=num(r[field]), bound=num(r[field+"_"+k]);
    return center==null || bound==null ? null : Math.max(0,sign*(bound-center));
  };
  return {type:"data",symmetric:false,array:rows.map(r=>delta(r,"upper",1)),arrayminus:rows.map(r=>delta(r,"lower",-1)),width:0,thickness:0.5};
}
export function DustProfile({query}:{query:string}) {
  const {result,retry}=useTapResult("preset=dust&"+query);
  const [width,setWidth]=useState(250),[errors,setErrors]=useState(true);
  return <Card title="G-band extinction versus distance"><Gate st={result} label="Sightline stars" onRetry={retry}>{t=>{
    const rows=rowsAsObjects(t).slice(0,DUST_LIMIT), bins=dustBins(rows,width);
    if (!rows.length) return <p>No stars in this cone have both GSP-Phot estimates.</p>;
    return <><div className="controls"><label>Distance bin <select value={width} onChange={e=>setWidth(+e.target.value)}>{[50,100,250,500,1000].map(n=><option key={n} value={n}>{n} pc</option>)}</select></label>
      <label><input type="checkbox" checked={errors} onChange={e=>setErrors(e.target.checked)} /> Show 16th–84th percentile uncertainties</label></div>
      <p>{t.rows.length>DUST_LIMIT ? "Random-index sample of 1,000 stars" : rows.length+" stars"} with published distance and extinction estimates.</p>
      <Plot data={[{type:"scatter",mode:"markers",name:"Stars",x:rows.map(r=>r.distance_gspphot),y:rows.map(r=>r.ag_gspphot),text:rows.map(r=>String(r.source_id)),
        marker:{size:4,opacity:0.45},error_x:errors?interval(rows,"distance_gspphot"):undefined,error_y:errors?interval(rows,"ag_gspphot"):undefined},
        {mode:"markers",name:"Bin median",x:bins.map(b=>b.center),y:bins.map(b=>b.median),customdata:bins.map(b=>b.count),marker:{symbol:"diamond",size:9},hovertemplate:"%{y:.3f} mag · %{customdata} stars<extra></extra>"}]}
        layout={{xaxis:{title:{text:"Distance (pc)"}},yaxis:{title:{text:"G-band extinction (mag)"}}}} />
      <Plot height={230} data={[{type:"bar",x:bins.map(b=>b.center),y:bins.map(b=>b.count),width:width*0.9}]}
        layout={{xaxis:{title:{text:"Distance bin centre (pc)"}},yaxis:{title:{text:"Stars per bin"}}}} />
      <p className="note">Distance and extinction are estimated together. At larger distances, highly extinguished stars can drop out of the sample.</p></>;
  }}</Gate></Card>;
}
