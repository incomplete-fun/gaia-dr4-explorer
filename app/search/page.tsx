import Link from "next/link";
import SearchBox from "@/components/SearchBox";
import SearchResults from "@/components/SearchResults";
import { parseSearch } from "@/lib/search";

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ dr3?: string; q?: string }> }) {
  const { dr3, q } = await searchParams;
  const input = typeof dr3 === "string" ? `Gaia DR3 ${dr3}` : typeof q === "string" ? q : "";
  let target;
  try { target = parseSearch(input); } catch { /* Render the input error below. */ }
  return (
    <>
      <header className="topbar">
        <Link href="/" className="brand">Gaia DR4 <span>Explorer</span></Link>
        <SearchBox key={input} initial={input} />
      </header>
      <main className="page">
        {target && target.kind !== "dr4" ? <SearchResults key={input} target={target} /> : <p className="status error">Enter a DR3 ID, an object name or sky coordinates.</p>}
      </main>
    </>
  );
}
