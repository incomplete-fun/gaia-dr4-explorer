import Link from "next/link";
import { BlackHoleCatalogue } from "@/components/black-holes/Catalogue";

import { BinarySearch } from "@/components/black-holes/Search";
import { VelocityExamples } from "@/components/black-holes/Velocities";
import { Watchlist } from "@/components/black-holes/Watchlist";
import { Recovery } from "@/components/black-holes/Recovery";

export default async function BlackHolesPage({searchParams}:{searchParams:Promise<{view?:string}>}) {
  const view=(await searchParams).view;
  return <><header className="topbar"><Link className="brand" href="/">Gaia DR4 <span>Explorer</span></Link></header>
    <main className="page"><h1>Dormant black holes</h1>
      <nav className="controls"><Link href="/black-holes">Explore published systems</Link><Link href="/black-holes?view=search">Find new candidates</Link></nav>
      <div className="controls"><Link href="/black-holes?view=velocities">Compare two benchmark systems</Link></div>
      <div className="controls"><Link href="/black-holes?view=watchlist">Long-period watchlist</Link></div>
      <div className="controls"><Link href="/black-holes?view=recovery">Blind recovery challenge</Link></div>
      {view==="recovery" ? <Recovery/> : view==="watchlist" ? <Watchlist/> : view==="velocities" ? <VelocityExamples/> : view==="search" ? <BinarySearch/> : <BlackHoleCatalogue/>}
    </main></>;
}
