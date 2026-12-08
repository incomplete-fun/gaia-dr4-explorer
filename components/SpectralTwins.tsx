"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { createLimiter, datalink } from "@/lib/client/api";
import { skySampleQuery } from "@/lib/client/sky-samples";
import { xpMean } from "@/lib/products";
import { rowsAsObjects } from "@/lib/types";
import { spectralDifference } from "@/lib/spectral-twins";
import { calibrateXp, type CalibratedSpectrum, type readCalibration } from "@/lib/xp-calibration";
import Plot from "./Plot";
import { ErrorLine, Loading } from "./ui";

type Match = NonNullable<ReturnType<typeof spectralDifference>> & {id:string};
type Search = { matches:Match[]; checked:number; total:number|null; failed:number };
const initialSearch: Search = {matches:[], checked:0, total:null, failed:0};
export function SpectralTwins({ id, colour, source, model }: {
  id:string; colour:number|null; source:CalibratedSpectrum; model:ReturnType<typeof readCalibration>;
}) {
  const [attempt,setAttempt]=useState(0), [result,setResult]=useState(initialSearch);
  const [error,setError]=useState(""), [selected,setSelected]=useState("");
  useEffect(()=>{
    if (!attempt) return;
    const ctl=new AbortController();
    async function search() {
      setResult(initialSearch); setError(""); setSelected("");
      const table=await skySampleQuery({preset:"spectral-twins",id,...(colour==null?{}:{colour:String(colour)})},ctl.signal);
      if (ctl.signal.aborted) return;
      const candidates=rowsAsObjects(table);
      setResult({...initialSearch,total:candidates.length});
      const limit=createLimiter(2);
      await Promise.all(candidates.map(row=>limit(async()=>{
        if (ctl.signal.aborted) return;
        let match:Match|null=null, failed=0;
        try {
          const other=String(row.source_id);
          const raw=xpMean(await datalink("MEAN_SPECTRUM_XP",other,ctl.signal));
          const diff=raw && spectralDifference(source,calibrateXp(raw.meta,model));
          if (diff) match={id:other,...diff};
        } catch { failed=1; }
        if (ctl.signal.aborted) return;
        setResult(prev=>({...prev,checked:prev.checked+1,failed:prev.failed+failed,
          matches:match ? [...prev.matches,match].sort((a,b)=>a.score-b.score) : prev.matches}));
      })));
    }
    search().catch(e=>{if(!ctl.signal.aborted) setError(e.message);});
    return ()=>ctl.abort();
  },[attempt,id,colour,source,model]);
  const {matches,checked,total,failed}=result;
  const searching=!!attempt && !error && (total===null || checked<total);
  const match=matches.find(m=>m.id===selected) ?? matches[0];
  return <section><h3>Spectral twins</h3><p className="note">Sample up to 200 stars brighter than G 17.5 in the target’s level-6 HEALPix cell (0.84 square degrees), ordered by {colour==null ? "catalogue random index" : "similarity in BP−RP colour"}. Compare up to 12 published spectra by RMS difference after normalising to the mean flux over the target’s available 400–900 nm samples.</p>
    <button onClick={()=>setAttempt(n=>n+1)} disabled={searching}>Find similar spectra</button>
    {error && <ErrorLine error={error} />}{searching && <Loading label={total===null ? "Finding candidate spectra" : "Compared "+checked+" of "+total+" spectra"} />}
    {failed>0 && <p>{failed} candidate spectra could not be loaded or calibrated.</p>}
    {!!attempt && !searching && !error && !matches.length && <p>No comparable spectra in this sample.</p>}
    {match && <><div className="controls"><label>Ranked match <select value={match.id} onChange={e=>setSelected(e.target.value)}>
      {matches.map((m,i)=><option key={m.id} value={m.id}>{i+1}. {m.id} · RMS {m.score.toPrecision(3)}</option>)}</select></label>
      <Link href={'/source/'+match.id+'#spectra'}>Open matching star</Link></div>
      <Plot data={[{mode:"lines",x:match.wavelength,y:match.source,name:"Target"},{mode:"lines",x:match.wavelength,y:match.twin,name:"Match"}]}
        layout={{xaxis:{title:{text:"Wavelength (nm)"}},yaxis:{title:{text:"Normalised flux"}}}} />
      <Plot data={[{mode:"lines",x:match.wavelength,y:match.diff,name:"Target − match",error_y:{type:"data",array:match.error,thickness:0.7,width:0}}]}
        layout={{xaxis:{title:{text:"Wavelength (nm)"}},yaxis:{title:{text:"Normalised flux difference"}}}} />
      <p className="note">Error bars combine the available pointwise uncertainties with the normalisations held fixed.</p></>}
  </section>;
}
