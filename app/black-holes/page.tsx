import Link from "next/link";
import { BlackHoleCatalogue } from "@/components/black-holes/Catalogue";

import { BinarySearch } from "@/components/black-holes/Search";
import { VelocityExamples } from "@/components/black-holes/Velocities";
import { Watchlist } from "@/components/black-holes/Watchlist";
import { Lensing } from "@/components/black-holes/Lensing";
import { Recovery } from "@/components/black-holes/Recovery";

export default async function BlackHolesPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const view = (await searchParams).view;
  return (
    <>
      <header className="topbar">
        <Link className="brand" href="/">
          Gaia DR4 <span>Explorer</span>
        </Link>
      </header>
      <main className="page">
        <h1>Dormant black holes</h1>
        <nav className="controls" aria-label="Black-hole investigations">
          <Link href="/black-holes/candidates">Browse potential candidates</Link>
          {[
            ["", "Explore published systems"],
            ["search", "Find new candidates"],
            ["velocities", "Compare two benchmark systems"],
            ["watchlist", "Long-period watchlist"],
            ["recovery", "Blind recovery challenge"],
            ["lensing", "Microlensing explorer"],
          ].map(([key, label]) => (
            <Link
              key={key}
              aria-current={(view ?? "") === key ? "page" : undefined}
              href={key ? "/black-holes?view=" + key : "/black-holes"}
            >
              {label}
            </Link>
          ))}
        </nav>
        {view === "lensing" ? (
          <Lensing />
        ) : view === "recovery" ? (
          <Recovery />
        ) : view === "watchlist" ? (
          <Watchlist />
        ) : view === "velocities" ? (
          <VelocityExamples />
        ) : view === "search" ? (
          <BinarySearch />
        ) : (
          <BlackHoleCatalogue />
        )}
      </main>
    </>
  );
}
