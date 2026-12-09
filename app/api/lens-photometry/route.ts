import { NextRequest, NextResponse } from "next/server";
import { num } from "@/lib/astro";
import { surveyURL, surveyCurves } from "@/lib/black-holes/lens-photometry";
export const maxDuration = 60;
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const [ra, dec, start, end] = ["ra", "dec", "start", "end"].map((key) => num(params.get(key)) ?? NaN);
  let url: URL;
  try {
    url = surveyURL(ra, dec, start, end);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
  try {
    const result = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(48000)]),
    });
    if (!result.ok) throw Error("IRSA returned HTTP " + result.status);
    const curves = surveyCurves(await result.text(), ra, dec);
    return NextResponse.json(
      { curves },
      { headers: { "Cache-Control": "public, max-age=86400, s-maxage=86400" } },
    );
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
