import Link from "next/link";
import { Discovery } from "@/components/Discovery";
import { RECIPES } from "@/lib/discover";

export default async function DiscoverPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const inputs = await searchParams;
  const recipe = typeof inputs.recipe === "string" && Object.hasOwn(RECIPES, inputs.recipe) ? RECIPES[inputs.recipe as keyof typeof RECIPES] : null;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(recipe ?? {})) if (k !== "label") params.set(k, v);
  for (const [k, v] of Object.entries(inputs)) if (["ra", "dec", "radius", "bright", "faint", "plx", "snr", "variability", "product", "rv", "sb2"].includes(k) && typeof v === "string") params.set(k, v);
  return <><header className="topbar"><Link href="/" className="brand">Gaia DR4 <span>Explorer</span></Link></header>
    <main className="page"><h1>Find stars by properties</h1>
      <div className="controls">{Object.entries(RECIPES).map(([k, r]) => <Link key={k} href={`/discover?recipe=${k}`}>{r.label}</Link>)}</div>
      <Discovery key={params.toString()} query={params.toString()} />
    </main></>;
}
