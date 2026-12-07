import { NextRequest, NextResponse } from "next/server";
import { cacheBackend, cacheHealth, cacheStats } from "@/lib/server/cache";

export const runtime = "nodejs";

/**
 * Cache statistics (entry count, stored bytes, pending jobs). Counting scans the table, which uses
 * database row reads, so in production the full statistics need `Authorization: Bearer $CACHE_STATS_TOKEN`;
 * without it the route returns the cheap health report from `cacheHealth()`.
 */
export async function GET(req: NextRequest) {
  if (process.env.NODE_ENV === "production") {
    const token = process.env.CACHE_STATS_TOKEN;
    if (!token || req.headers.get("authorization") !== `Bearer ${token}`) {
      // Without the token: a cheap health report (no secrets, no table scans) to check the setup.
      return NextResponse.json(await cacheHealth(), { headers: { "Cache-Control": "no-store" } });
    }
  }
  const stats = await cacheStats();
  return NextResponse.json(stats ?? { backend: cacheBackend(), available: false }, { headers: { "Cache-Control": "no-store" } });
}
