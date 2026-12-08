import Link from "next/link";
import SearchBox from "@/components/SearchBox";
import SearchResults from "@/components/SearchResults";
import { isValidSourceId } from "@/lib/ids";

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ dr3?: string }> }) {
  const { dr3 } = await searchParams;
  const valid = typeof dr3 === "string" && isValidSourceId(dr3);
  return (
    <>
      <header className="topbar">
        <Link href="/" className="brand">Gaia DR4 <span>Explorer</span></Link>
        <SearchBox key={dr3} initial={valid ? `Gaia DR3 ${dr3}` : ""} />
      </header>
      <main className="page">
        {valid ? <SearchResults key={dr3} dr3={dr3} /> : <p className="status error">Enter a valid Gaia DR3 source ID.</p>}
      </main>
    </>
  );
}
