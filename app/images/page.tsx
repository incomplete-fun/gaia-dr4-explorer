import Link from "next/link";
import { CrowdedImages } from "@/components/CrowdedImages";

export default async function ImagesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const scope = new URLSearchParams();
  for (const key of ["region", "ra", "dec"]) if (typeof raw[key] === "string") scope.set(key, raw[key]);
  const initial = typeof raw.image === "string" ? raw.image : "";
  return <><header className="topbar"><Link href="/" className="brand">Gaia DR4 <span>Explorer</span></Link></header>
    <main className="page"><CrowdedImages key={scope.toString()} query={scope.toString()} initial={initial} /></main></>;
}
