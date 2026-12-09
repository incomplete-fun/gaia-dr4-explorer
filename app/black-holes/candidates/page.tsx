import type { Metadata } from "next";
import Link from "next/link";
import { CandidateBrowser } from "@/components/black-holes/CandidateBrowser";

export const metadata: Metadata = {
  title: "Dormant black hole candidates · Gaia DR4 Explorer",
  description:
    "Browse Gaia's uncertain black-hole candidates and single-lined binaries with massive unseen companions.",
};

export default function CandidatesPage() {
  return (
    <>
      <header className="topbar">
        <Link className="brand" href="/">
          Gaia DR4 <span>Explorer</span>
        </Link>
        <Link href="/black-holes">Dormant black holes</Link>
      </header>
      <main className="page">
        <h1>Dormant black hole candidates</h1>
        <CandidateBrowser />
      </main>
    </>
  );
}
