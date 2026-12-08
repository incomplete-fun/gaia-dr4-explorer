"use client";
import { num } from "@/lib/astro";
import { transitOffset } from "@/lib/planets";
import type { BandSeries } from "@/lib/products";
import type { Row } from "@/lib/types";
import Plot from "./Plot";

export function TransitEvidence({ row, series, choose }: {row:Row; series:BandSeries; choose:(id:string)=>void}) {
  const period=num(row.transit_period), t0=num(row.transit_reference_time), width=num(row.transit_duration);
  if (!period || period<=0 || t0==null || width==null) return <p>Transit ephemeris unavailable.</p>;
  const obs=series.t.flatMap((t,i)=>series.rejected[i]?[]:[{offset:transitOffset(t,t0,period),mag:series.mag[i],id:series.transit[i]}]);
  const groups=[obs.filter(o=>Math.abs(o.offset)>width/2),obs.filter(o=>Math.abs(o.offset)<=width/2)];
  return <section><h3>Planetary transit evidence</h3><Plot data={groups.map((points,i)=>({type:"scatter",mode:"markers",
    x:points.map(o=>o.offset),y:points.map(o=>o.mag),customdata:points.map(o=>o.id),name:i?"In transit":"Outside transit",marker:{size:i?10:5}}))}
    layout={{xaxis:{title:{text:"Time from predicted mid-transit (days)"}},yaxis:{title:{text:"G (mag)"},autorange:"reversed"}}}
    onClick={ev=>{const id=ev.points?.[0]?.customdata;if(id) choose(String(id));}} />
    <p>{groups[1].length} accepted G visits fall within the published {width.toPrecision(4)}-day transit window. Select a visit to inspect its measurements.</p></section>;
}
