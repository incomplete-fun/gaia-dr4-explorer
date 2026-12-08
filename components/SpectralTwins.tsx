"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { createLimiter, datalink, tapQuery } from "@/lib/client/api";
import { xpMean } from "@/lib/products";
import { rowsAsObjects } from "@/lib/types";
import { spectralDifference } from "@/lib/spectral-twins";
import { calibrateXp, type CalibratedSpectrum, type readCalibration } from "@/lib/xp-calibration";
import Plot from "./Plot";
import { ErrorLine, Loading } from "./ui";

type Match = NonNullable<ReturnType<typeof spectralDifference>> & {id:string};
export function SpectralTwins({ id, ra, dec, colour, source, model }: {
  id:string; ra:number; dec:number; colour:number; source:CalibratedSpectrum; model:ReturnType<typeof readCalibration>;
}) {
  const [attempt,setAttempt]=useState(0), [matches,setMatches]=useState<Match[]|null>(null);
  const [failed,setFailed]=useState(0), [error,setError]=useState(""), [selected,setSelected]=useState("");
  useEffect(()=>{
    if (!attempt) return;
    const ctl=new AbortController();
    async function search() {
      setMatches(null); setError(""); setSelected(""); setFailed(0);
      const table=await tapQuery({preset:"spectral-twins",id,ra:String(ra),dec:String(dec),colour:String(colour)},ctl.signal);
      const limit=createLimiter(2);
      const results=await Promise.allSettled(rowsAsObjects(table).map(row=>limit(async()=>{
        ctl.signal.throwIfAborted();
        const other=String(row.source_id);
        const raw=xpMean(await datalink("MEAN_SPECTRUM_XP",other,ctl.signal));
        if (!raw) return null;
        const diff=spectralDifference(source,calibrateXp(raw.meta,model));
        return diff ? {id:other,...diff} : null;
      })));
      if (ctl.signal.aborted) return;
      setFailed(results.filter(r=>r.status==="rejected").length);
      setMatches(results.flatMap(r=>r.status==="fulfilled" && r.value ? [r.value] : []).sort((a,b)=>a.score-b.score));
    }
    search().catch(e=>{if(!ctl.signal.aborted) setError(e.message);});
    return ()=>ctl.abort();
  },[attempt,id,ra,dec,colour,source,model]);
  const match=matches?.find(m=>m.id===selected) ?? matches?.[0];
  return <section><h3>Spectral twins</h3><p className="note">Compare up to 12 stars within 1° with the closest BP−RP colours. Rank by RMS difference after normalising to the mean flux over the target’s available 400–900 nm samples.</p>
    <button onClick={()=>setAttempt(n=>n+1)} disabled={!!attempt && matches===null && !error}>Find similar spectra</button>
    {error && <ErrorLine error={error} />}{!!attempt && matches===null && !error && <Loading label="Comparing calibrated spectra" />}
    {failed>0 && <p>{failed} candidate spectra could not be loaded or calibrated. Run the search again to retry.</p>}
    {matches?.length===0 && <p>No comparable spectra in this sample.</p>}
    {match && <><div className="controls"><label>Ranked match <select value={match.id} onChange={e=>setSelected(e.target.value)}>
      {matches?.map((m,i)=><option key={m.id} value={m.id}>{i+1}. {m.id} · RMS {m.score.toPrecision(3)}</option>)}</select></label>
      <Link href={'/source/'+match.id+'#spectra'}>Open matching star</Link></div>
      <Plot data={[{mode:"lines",x:match.wavelength,y:match.source,name:"Target"},{mode:"lines",x:match.wavelength,y:match.twin,name:"Match"}]}
        layout={{xaxis:{title:{text:"Wavelength (nm)"}},yaxis:{title:{text:"Normalised flux"}}}} />
      <Plot data={[{mode:"lines",x:match.wavelength,y:match.diff,name:"Target − match",error_y:{type:"data",array:match.error,thickness:0.7,width:0}}]}
        layout={{xaxis:{title:{text:"Wavelength (nm)"}},yaxis:{title:{text:"Normalised flux difference"}}}} />
      <p className="note">Error bars combine the available pointwise uncertainties with the normalisations held fixed.</p></>}
  </section>;
}
