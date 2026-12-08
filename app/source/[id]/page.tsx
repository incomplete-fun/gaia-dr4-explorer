import Link from "next/link";
import Explorer from "@/components/Explorer";
import SearchBox from "@/components/SearchBox";
import { isValidSourceId } from "@/lib/ids";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return { title: `Gaia DR4 ${id} · Gaia DR4 Explorer` };
}

export default async function SourcePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <>
      <header className="topbar">
        <Link href="/" className="brand">
          Gaia DR4 <span>Explorer</span>
        </Link>
        <SearchBox key={id} initial={id} />
        {isValidSourceId(id) && <Link href={`/compare?ids=${id}`}>Compare source</Link>}
      </header>
      <main className="page">
        {isValidSourceId(id) ? (
          <Explorer key={id} sourceId={id} />
        ) : (
          <div className="status error">“{id}” is not a valid Gaia source_id.</div>
        )}
      </main>
    </>
  );
}
