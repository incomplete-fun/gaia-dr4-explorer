import Link from "next/link";
import { AsteroidSearch } from "@/components/AsteroidTimeline";
export default async function AsteroidPage({searchParams}:{searchParams:Promise<{q?:string}>}) {
  const {q}=await searchParams;
  const query=typeof q==="string" ? q.trim() : "";
  return <><header className="topbar"><Link href="/" className="brand">Gaia DR4 <span>Explorer</span></Link></header>
    <main className="page"><h1>Asteroid observations</h1>
      <form action="/asteroids" className="card controls"><label>Asteroid name or MPC number <input name="q" defaultValue={query} placeholder="Vesta or 4" required maxLength={80} /></label><button>Find asteroid</button></form>
      {query && <AsteroidSearch key={query} query={query} />}</main></>;
}
