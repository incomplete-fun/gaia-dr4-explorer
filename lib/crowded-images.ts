import { isValidSourceId } from "./ids";
import type { Row } from "./types";

export const regions: Record<string, string> = {
  BAADE_S_WINDOW: "Baade’s Window", LMC: "Large Magellanic Cloud", SMC: "Small Magellanic Cloud",
  NGC104: "47 Tucanae (NGC 104)", NGC5139: "Omega Centauri (NGC 5139)", NGC6656: "M22 (NGC 6656)",
  NGC6121: "M4 (NGC 6121)", NGC4372: "NGC 4372", SGR_I: "Sagittarius I",
};
export function fitsUrl(region: string, id: string) {
  if (!Object.hasOwn(regions, region) || !isValidSourceId(id)) throw new Error("Invalid crowded-field region or image ID.");
  return `https://gaia.aip.de/files/crowded_fields/CrowdedFieldImageFits/${region}/CROWDED_FIELD_IMAGE_Gaia_DR4_${id}.fits`;
}

export function imageScope(params: URLSearchParams): { region: string } | { ra: number; dec: number } {
  if (params.has("ra") || params.has("dec")) {
    const coordinate = (key: string, low: number, high: number) => {
      const raw = params.get(key), n = Number(raw);
      if (!raw?.trim() || !Number.isFinite(n) || n < low || n > high) throw new Error("Invalid sky coordinates.");
      return n;
    };
    return { ra: coordinate("ra", 0, 360), dec: coordinate("dec", -90, 90) };
  }
  const region = params.get("region") ?? "BAADE_S_WINDOW";
  if (!Object.hasOwn(regions, region)) throw new Error("Unknown crowded-field region.");
  return { region };
}
export function imageQuery(params: URLSearchParams) {
  const scope = imageScope(params);
  const fields = "image_id, region_name, image_start_time, image_centre_ra, image_centre_dec";
  // The longest frame is 32768 along-scan samples (~1.1 degrees end to end).
  const position = "ra" in scope;
  const where = position ? `1 = CONTAINS(POINT(image_centre_ra,image_centre_dec), CIRCLE(${scope.ra},${scope.dec},1))` : `region_name = '${scope.region}'`;
  return `SELECT ${fields}${position ? ", image_boundaries_ra, image_boundaries_dec" : ""} FROM gaiadr4.crowded_field_image_summary WHERE ${where} ORDER BY image_start_time, image_id`;
}

/** Project the archived footprint onto the tangent plane of the target, then test the origin. */
export function coversPosition(row: Row, ra: number, dec: number) {
  const lon = row.image_boundaries_ra, lat = row.image_boundaries_dec;
  if (!Array.isArray(lon) || !Array.isArray(lat) || lon.length !== lat.length || lon.length < 3) return false;
  const rad = Math.PI / 180, s = Math.sin(dec * rad), c = Math.cos(dec * rad);
  const pts: [number, number][] = [];
  for (let i = 0; i < lon.length; i++) {
    if (!Number.isFinite(lon[i]) || !Number.isFinite(lat[i])) return false;
    const a = (lon[i] - ra) * rad, b = lat[i] * rad, cb = Math.cos(b), sb = Math.sin(b);
    const cosDistance = s * sb + c * cb * Math.cos(a);
    if (cosDistance <= 0) return false;
    pts.push([cb * Math.sin(a) / cosDistance, (c * sb - s * cb * Math.cos(a)) / cosDistance]);
  }
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [x, y] = pts[i], [u, v] = pts[j];
    if ((y > 0) !== (v > 0) && x + (u - x) * (-y) / (v - y) > 0) inside = !inside;
  }
  return inside;
}

export interface ImageStar { id: string; x: number; y: number; ra: number; dec: number }
export interface ImagePreview {
  width: number; height: number; stepX: number; stepY: number; png: string; date: string;
  fakePoints: boolean; stars: ImageStar[];
}
