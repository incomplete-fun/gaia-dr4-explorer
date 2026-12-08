"use client";
import { useMemo, useState } from "react";
import { alternativePeaks, samplingWindow } from "@/lib/cadence";
import { epochAstrometry, type BandSeries } from "@/lib/products";
import type { DatalinkResult } from "@/lib/types";
import Plot from "./Plot";

export function PeriodReliability({ times, mags, freqs, power, best, period, series, astrometry, band }: {
  times:number[]; mags:number[]; freqs:number[]; power:number[]; best:number; period:number; series:BandSeries; astrometry:DatalinkResult|null; band:string;
}) {
  const windowPower = useMemo(()=>samplingWindow(times,freqs),[times,freqs]);
  const alternatives = useMemo(()=>alternativePeaks(freqs,power,best,1/(Math.max(...times)-Math.min(...times))),[freqs,power,best,times]);
  const [manual,setManual] = useState("");
  const other = manual === "" ? (alternatives.length ? 1/alternatives[0] : 2*period) : Number(manual);
  const angles = useMemo(()=>{
    const byTransit = new Map<string,number>();
    for (const o of epochAstrometry(astrometry)?.obs ?? []) if (!byTransit.has(o.transit)) byTransit.set(o.transit,o.theta);
    return series.transit.flatMap((id,i)=>id && !series.rejected[i] && byTransit.has(id) ? [{angle:byTransit.get(id),mag:series.mag[i]}] : []);
  },[series,astrometry]);
  const t0 = Math.min(...times);
  return <section className="span-12"><h3>Period reliability</h3>
    <Plot data={[{type:"scattergl",mode:"lines",name:"Sampling window",x:freqs,y:windowPower}]}
      layout={{xaxis:{type:"log",title:{text:"Frequency (cycles/day)"}},yaxis:{range:[0,1],title:{text:"Sampling-window power"}}}} />
    <p className="note">Peaks show frequencies reinforced by the timing of the accepted {band} visits alone.</p>
    <div className="controls"><label>Alternative period (days) <input type="number" min="0" step="any" value={manual || String(other)} onChange={e=>setManual(e.target.value)} /></label>
      {alternatives.map(f=><button key={f} onClick={()=>setManual(String(1/f))}>{(1/f).toPrecision(5)} d</button>)}</div>
    <div className="grid">{[period,other].map((p,i)=><div key={i} className="span-6">{p>0 && Number.isFinite(p) ?
      <Plot data={[{mode:"markers",x:times.map(t=>((t-t0)/p)%1),y:mags}]} layout={{xaxis:{range:[0,1],title:{text:`Phase at ${p.toPrecision(6)} days`}},
        yaxis:{title:{text:`${band} magnitude`},autorange:"reversed"}}} /> : <p>Enter a positive period.</p>}</div>)}</div>
    {angles.length ? <Plot data={[{mode:"markers",x:angles.map(v=>v.angle),y:angles.map(v=>v.mag)}]}
      layout={{xaxis:{title:{text:"Scan angle (degrees)"}},yaxis:{title:{text:`${band} magnitude`},autorange:"reversed"}}} />
      : <p className="note">Scan-angle comparison requires epoch astrometry with matching transit IDs.</p>}
  </section>;
}
