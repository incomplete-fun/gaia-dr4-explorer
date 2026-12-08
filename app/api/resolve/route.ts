import { parseSearch } from "@/lib/search";
import { resolveName } from "@/lib/server/sesame";

export async function GET(req: Request) {
  const name = new URL(req.url).searchParams.get("name") ?? "";
  try {
    if (parseSearch(name).kind !== "name") throw new Error();
  } catch {
    return Response.json({ error: "Enter an object name." }, { status: 400 });
  }
  try {
    const center = await resolveName(name.trim());
    if (!center) return Response.json({ error: `CDS found no position for “${name}”.` }, { status: 404 });
    return Response.json(center, { headers: { "Cache-Control": "public, max-age=86400" } });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
