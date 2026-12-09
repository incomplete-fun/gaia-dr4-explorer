import Link from "next/link";
import { BlackHoleCatalogue } from "@/components/black-holes/Catalogue";

export default function BlackHolesPage() {
  return <><header className="topbar"><Link className="brand" href="/">Gaia DR4 <span>Explorer</span></Link></header>
    <main className="page"><h1>Dormant black holes</h1>
      <BlackHoleCatalogue />
    </main></>;
}
