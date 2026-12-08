import { DOMParser, onErrorStopParsing } from "@xmldom/xmldom";
import { num } from "../astro";
import { movePosition } from "../release-report";
import { validPosition, type Position } from "../search";
import { UpstreamError } from "./tap";

export type ResolvedPosition = Position & { epoch: number };

export function sesamePosition(xml: string): ResolvedPosition | null {
  const root = new DOMParser({ onError: onErrorStopParsing }).parseFromString(xml, "application/xml").documentElement;
  if (root?.tagName !== "Sesame") throw new Error("Invalid resolver response");
  for (const item of Array.from(root.getElementsByTagName("Resolver"))) {
    const number = (tag: string) => num(item.getElementsByTagName(tag)[0]?.textContent);
    const ra = number("jradeg"), dec = number("jdedeg");
    if (ra === null || dec === null || !validPosition(ra, dec)) continue;
    const east = number("pmRA"), north = number("pmDE");
    if (east === null || north === null) return { ra, dec, epoch: 2000 };
    // Move along the tangent plane from J2000 to the DR4 reference epoch, including at the poles.
    return { ...movePosition(ra, dec, east, north, 17.5), epoch: 2017.5 };
  }
  if (/nothing found|no object found/i.test(root.textContent ?? "")) return null;
  throw new Error("Resolver returned no usable position");
}

export async function resolveName(name: string) {
  for (const base of ["https://cds.unistra.fr/cgi-bin/nph-sesame", "https://vizier.idia.ac.za/viz-bin/nph-sesame"]) {
    try {
      const res = await fetch(`${base}/-oxp/SNV?${encodeURIComponent(name)}`, { signal: AbortSignal.timeout(6000) });
      if (res.ok) return sesamePosition(await res.text());
    } catch { /* Try the other CDS service on timeout or an invalid response. */ }
  }
  throw new UpstreamError("The CDS name resolver is unavailable. Retry or enter coordinates.");
}
