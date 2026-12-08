import { num } from "./astro";
import type { Row } from "./types";
export const IMAGE_SIDE = 102;
export const PIXEL_ARCSEC = 0.03;

export function residualPixels(row:Row) {
  if (!Array.isArray(row.flux_map)) return null;
  const pixels = row.flux_map.flat().map(num);
  if (pixels.length !== IMAGE_SIDE**2 || !pixels.some(v=>v!==null)) return null;
  return Array.from({length:IMAGE_SIDE},(_,i)=>pixels.slice(i*IMAGE_SIDE,(i+1)*IMAGE_SIDE));
}
