"use client";
import { useState } from "react";
import { num } from "@/lib/astro";
import { clusterMembers, type Region } from "@/lib/cluster";
import { movePosition, skyOffset } from "@/lib/release-report";
import { useTapResult } from "@/lib/client/useTapResult";
import { rowsAsObjects, type Row } from "@/lib/types";
import Plot, { palette } from "./Plot";
import { Card, Gate } from "./ui";

export function ClusterMembers({ rows, ra, dec, radius }: {rows: Row[]; ra:number; dec:number; radius:number}) {
  const [region, setRegion] = useState<Region | null>(null);
  const [low, setLow] = useState(""), [high,setHigh] = useState("");
  const [compare, setCompare] = useState(false);
  const center = movePosition(ra,dec,3 * radius * 60_000,0,1);
  const {result,retry} = useTapResult(compare ? new URLSearchParams({preset:"cone",ra:String(center.ra),dec:String(center.dec),r:String(radius/60)}).toString() : null);
  const control = compare && result.state === "done" ? rowsAsObjects(result.data) : [];
  const colors = palette().s;
  const samples = [rows,control].map(list => clusterMembers(list,null,num(low),num(high)));
  const members = samples.map(list => clusterMembers(list,region,null,null));
  const labels = ["Target field", "Comparison field"];
  function trace(list: Row[], keyX:string, keyY:string, group:number) {
    const valid = list.filter(r=>num(r[keyX]) != null && num(r[keyY]) != null);
    return { type:"scatter", mode:"markers", name:labels[group], x:valid.map(r=>r[keyX]), y:valid.map(r=>r[keyY]),
      text:valid.map(r=>String(r.source_id)), marker:{size:5,color:colors[group],opacity:0.7}, hovertemplate:"%{text}<br>%{x:.3f}, %{y:.3f}<extra></extra>" };
  }
  const axes = (x:string,y:string) => ({xaxis:{title:{text:x}},yaxis:{title:{text:y}}});
  return <Card title="Cluster membership selection" className="span-12" hint="Draw around a group in proper motion. The same motion and parallax cuts apply to both fields.">
    <div className="controls"><label>Minimum parallax (mas) <input type="number" step="any" value={low} onChange={e=>setLow(e.target.value)} /></label>
      <label>Maximum parallax (mas) <input type="number" step="any" value={high} onChange={e=>setHigh(e.target.value)} /></label>
      <label><input type="checkbox" checked={compare} onChange={e=>setCompare(e.target.checked)} /> Compare an equal-area field three radii east</label>
      {region && <button onClick={()=>setRegion(null)}>Clear motion selection</button>}</div>
    {compare && <Gate st={result} onRetry={retry} label="Loading comparison field">{()=>null}</Gate>}
    {num(low) != null && num(high) != null && Number(low)>Number(high) && <p role="alert">Minimum parallax exceeds maximum.</p>}
    <Plot data={samples.map((list,i)=>trace(list,"pmra","pmdec",i))}
      layout={{...axes("East proper motion (mas/yr)","North proper motion (mas/yr)"),dragmode:"lasso",uirevision:"motion"}}
      config={{modeBarButtonsToRemove:["autoScale2d"]}} onSelected={ev=>{
        const box=ev?.range;
        if (ev?.lassoPoints) setRegion(ev.lassoPoints);
        else if (box?.x && box?.y) setRegion({x:[box.x[0],box.x[1],box.x[1],box.x[0]],y:[box.y[0],box.y[0],box.y[1],box.y[1]]});
      }} />
    <p>{members[0].length} target-field candidates{compare && result.state === "done" && ` · ${members[1].length} comparison-field candidates`}.
      {(rows.length === 3000 || control.length === 3000) && " The 3,000-source limit truncates at least one field."}</p>
    <div className="grid"><div className="span-6"><Plot data={members.map((list,i)=>trace(list.map(r=>{
      const off = skyOffset({ra:Number(r.ra),dec:Number(r.dec)}, {ra,dec});
      return {...r,east:off.east,north:off.north};
    }),"east","north",i))} layout={{xaxis:{title:{text:"East offset (arcsec)"},autorange:"reversed"},yaxis:{title:{text:"North offset (arcsec)"},scaleanchor:"x"}}} /></div>
    <div className="span-6"><Plot data={members.map((list,i)=>trace(list,"bp_rp","phot_g_mean_mag",i))}
      layout={{xaxis:{title:{text:"BP−RP (mag)"}},yaxis:{title:{text:"Apparent G (mag)"},autorange:"reversed"}}} /></div></div>
  </Card>;
}
