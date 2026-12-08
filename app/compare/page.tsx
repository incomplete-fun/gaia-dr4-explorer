import Link from "next/link";
import CompareSources from "@/components/CompareSources";

export default async function ComparePage({ searchParams }: { searchParams: Promise<{ ids?: string }> }) {
  const { ids } = await searchParams;
  const input = typeof ids === "string" ? ids : "";
  return <>
    <header className="topbar"><Link href="/" className="brand">Gaia DR4 <span>Explorer</span></Link></header>
    <main className="page"><CompareSources key={input} input={input} /></main>
  </>;
}
