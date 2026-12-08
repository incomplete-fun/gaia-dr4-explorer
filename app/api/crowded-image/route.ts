import { NextRequest, NextResponse } from "next/server";
import { fitsUrl } from "@/lib/crowded-images";
import { previewFits } from "@/lib/server/crowded-image";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id") ?? "", region = req.nextUrl.searchParams.get("region") ?? "";
  let url: string;
  try { url = fitsUrl(region, id); }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 400 }); }
  try {
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.any([req.signal, AbortSignal.timeout(50000)]) });
    if (!res.ok || !res.body) throw new Error("Gaia image mirror returned HTTP " + res.status);
    const preview = await previewFits(res.body, id, region);
    // A reference-star table in a densely populated frame can exceed the buffered response limit.
    const body = new Blob([JSON.stringify(preview)]).stream();
    return new NextResponse(body, { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=86400, s-maxage=2592000" } });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
