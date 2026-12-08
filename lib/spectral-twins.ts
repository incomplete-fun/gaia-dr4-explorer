import type { CalibratedSpectrum } from "./xp-calibration";

export function spectralDifference(a:CalibratedSpectrum, b:CalibratedSpectrum) {
  const bi = new Map(b.wavelength.map((w,i)=>[w,i]));
  const ai = a.wavelength.map((_,i)=>i).filter(i=>a.wavelength[i]>=400 && a.wavelength[i]<=900);
  if (ai.length<2 || ai.some(i=>!bi.has(a.wavelength[i]))) return null;
  const indices=ai.map(i=>bi.get(a.wavelength[i])!);
  const meanA=ai.reduce((sum,i)=>sum+a.flux[i],0)/ai.length;
  const meanB=indices.reduce((sum,i)=>sum+b.flux[i],0)/ai.length;
  if (!(meanA>0 && meanB>0)) return null;
  const source=ai.map(i=>a.flux[i]/meanA), twin=indices.map(i=>b.flux[i]/meanB);
  const diff=source.map((v,i)=>v-twin[i]);
  const error=ai.map((i,k)=>{
    const ea=a.error[i], eb=b.error[indices[k]];
    return ea==null || eb==null ? null : Math.hypot(ea/meanA,eb/meanB);
  });
  return {wavelength:ai.map(i=>a.wavelength[i]),source,twin,diff,error,
    score:Math.sqrt(diff.reduce((s,v)=>s+v*v,0)/diff.length)};
}
