"use client";
import { useState } from "react";
import { num } from "@/lib/astro";
import { useTapResult } from "@/lib/client/useTapResult";
import { truthy, type SourceData } from "@/lib/client/useSourceData";
import { skyOffset } from "@/lib/release-report";
import { IMAGE_SIDE, PIXEL_ARCSEC, residualPixels } from "@/lib/residual-image";
import { firstRow, rowsAsObjects, type Row } from "@/lib/types";
import Plot from "./Plot";
import { Card, Gate } from "./ui";

function ImagePlot({ row, id }: {row:Row; id:string}) {
  const [clip,setClip]=useState(99), [overlay,setOverlay]=useState(true);
  const {result,retry}=useTapResult(overlay ? "preset=environment&id="+id : null);
  const pixels=residualPixels(row);
  if (!pixels) return <p>No usable 102 × 102 flux map in this product.</p>;
  const abs=pixels.flat().flatMap(v=>v==null?[]:[Math.abs(v)]).sort((a,b)=>a-b);
  const limit=abs[Math.floor((abs.length-1)*clip/100)] || abs[abs.length-1] || 1;
  const axis=Array.from({length:IMAGE_SIDE},(_,i)=>(i-(IMAGE_SIDE-1)/2)*PIXEL_ARCSEC);
  const ra=num(row.ra), dec=num(row.dec);
  const points=result.state==="done" && overlay && ra!=null && dec!=null ? rowsAsObjects(result.data).flatMap(r=>{
    const a=num(r.ra), d=num(r.dec);
    if (a==null || d==null || String(r.source_id)===id) return [];
    const p=skyOffset({ra:a,dec:d},{ra,dec});
    return Math.max(Math.abs(p.east),Math.abs(p.north))<=IMAGE_SIDE*PIXEL_ARCSEC/2 ? [{...p,id:String(r.source_id)}] : [];
  }) : [];
  return <><div className="controls"><label>Flux clip percentile <input type="range" min="50" max="100" value={clip} onChange={e=>setClip(+e.target.value)} /> {clip}%</label>
    <label><input type="checkbox" checked={overlay} onChange={e=>setOverlay(e.target.checked)} /> Source environment detections</label></div>
    <Plot height={420} data={[{type:"heatmap",z:pixels,x:axis,y:axis,colorscale:"RdBu",reversescale:true,zmin:-limit,zmax:limit,colorbar:{title:{text:"e⁻/s"}}},
      {type:"scatter",mode:"markers",x:points.map(p=>p.east),y:points.map(p=>p.north),text:points.map(p=>p.id),marker:{symbol:"circle-open",size:12,color:"#ffd700"},showlegend:false}]}
      layout={{xaxis:{title:{text:"East offset (arcsec)"},constrain:"domain"},yaxis:{title:{text:"North offset (arcsec)"},scaleanchor:"x"}}} />
    {overlay && <Gate st={result} label="Nearby detections" onRetry={retry}>{()=> <p>{points.length} nearby detections within the image.</p>}</Gate>}
    <p className="note">The central star has been subtracted. Each pixel spans 30 mas. The colour scale is symmetric about zero.</p></>;
}

export function ResidualImage({ d }: {d:SourceData}) {
  if (!truthy(d.row("all_source_flags")?.has_residual_image)) return null;
  const state=d.datalink.RESIDUAL_IMAGE;
  return <Card title="Diffuse-light image" className="span-12">
    {!state && <button onClick={()=>d.loadDatalink("RESIDUAL_IMAGE")}>Load residual image</button>}
    <Gate st={state} label="Residual image" onRetry={()=>d.loadDatalink("RESIDUAL_IMAGE")}>{dl=>{
      const row=firstRow(dl.tables[0]);
      return row ? <ImagePlot row={row} id={d.sourceId} /> : <p>No image returned for this source.</p>;
    }}</Gate></Card>;
}
