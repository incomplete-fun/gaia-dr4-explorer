import Link from "next/link";
import { PlanetBrowser } from "@/components/PlanetBrowser";
export default function PlanetsPage() {
  return <><header className="topbar"><Link className="brand" href="/">Gaia DR4 <span>Explorer</span></Link></header>
    <main className="page"><h1>Exoplanet candidates</h1><PlanetBrowser /></main></>;
}
