import { NextRequest, NextResponse } from "next/server";
import { cacheBackend, cacheStats } from "@/lib/server/cache";

export const runtime = "nodejs";

/**
 * Cache statistics (entry count, stored bytes, pending jobs). Counting scans the table, which uses
 * database row reads, so in production it answers only with `Authorization: Bearer $CACHE_STATS_TOKEN`
 * (and not at all if that variable is unset).
 */
export async function GET(req: NextRequest) {
  if (process.env.NODE_ENV === "production") {
    const token = process.env.CACHE_STATS_TOKEN;
    if (!token || req.headers.get("authorization") !== `Bearer ${token}`) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
  }
  const stats = await cacheStats();
  return NextResponse.json(stats ?? { backend: cacheBackend(), available: false }, { headers: { "Cache-Control": "no-store" } });
}
