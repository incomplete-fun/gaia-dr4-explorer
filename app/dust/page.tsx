import Link from "next/link";
import { DustProfile } from "@/components/DustProfile";
export default async function DustPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  const input=await searchParams;
  const sp=new URLSearchParams();
  for(const k of ["ra","dec","radius"]) if(typeof input[k]==="string") sp.set(k,input[k]);
  return <><header className="topbar"><Link href="/" className="brand">Gaia DR4 <span>Explorer</span></Link></header>
    <main className="page"><h1>Dust along a line of sight</h1>
      <form action="/dust" className="card controls">{[["ra","RA (°)","83.82"],["dec","Dec (°)","-5.39"],["radius","Radius (°)","0.15"]].map(([k,label,example])=>
        <label key={k}>{label} <input type="number" step="any" name={k} required defaultValue={sp.get(k) ?? example} /></label>)}<button>Measure extinction</button></form>
      {sp.size>0 && <DustProfile key={sp.toString()} query={sp.toString()} />}</main></>;
}
