import { parseSourceInput } from "./ids";

export const CONE_RADII_ARCMIN = [0.25, 0.5, 1, 2, 3, 5, 10];
export type Position = { ra: number; dec: number };
export type SearchTarget = { kind: "dr3"; id: string } | { kind: "dr4"; id: string } | { kind: "position"; center: Position } | { kind: "name"; name: string };

export function validPosition(ra: number, dec: number) {
  return Number.isFinite(ra) && ra >= 0 && ra <= 360 && Number.isFinite(dec) && Math.abs(dec) <= 90;
}

function coordinates(input: string): Position | null {
  const s = input.replaceAll("−", "-");
  const decimal = /^([+]?\d+(?:\.\d*)?)°?(?:\s*,\s*|\s+)([+-]?\d+(?:\.\d*)?)°?$/.exec(s);
  if (decimal) {
    const ra = Number(decimal[1]), dec = Number(decimal[2]);
    return validPosition(ra, dec) ? { ra: ra % 360, dec } : null;
  }
  // Right ascension in hours, declination in degrees. Keep the sign on −00°.
  const sexagesimal = /^(\d{1,2})(?:h\s*|:|\s+)(\d{1,2})(?:m\s*|:|\s+)(\d+(?:\.\d*)?)s?(?:\s*,\s*|\s+)([+-]?)(\d{1,2})(?:[d°]\s*|:|\s+)(\d{1,2})(?:[m′']\s*|:|\s+)(\d+(?:\.\d*)?)[s″"]?$/i.exec(s);
  if (!sexagesimal) return null;
  const [, h, m, sec, sign, d, dm, ds] = sexagesimal;
  if ([m, sec, dm, ds].some((v) => Number(v) >= 60)) return null;
  const ra = 15 * (Number(h) + Number(m) / 60 + Number(sec) / 3600);
  const dec = (sign === "-" ? -1 : 1) * (Number(d) + Number(dm) / 60 + Number(ds) / 3600);
  return validPosition(ra, dec) ? { ra: ra % 360, dec } : null;
}

export function parseSearch(input: string): SearchTarget {
  const value = input.trim();
  // An unspaced comma between groups of three digits can be a formatted source ID.
  const position = coordinates(value);
  if (position && !/^\d{1,3}(,\d{3})+$/.test(value)) return { kind: "position", center: position };
  const source = parseSourceInput(value);
  if (source) {
    if (source.release === "DR1" || source.release === "DR2") throw new Error(`Lookup from ${source.release} requires a cross-match to DR3 or DR4.`);
    return { kind: source.release === "DR4" ? "dr4" : "dr3", id: source.id };
  }
  if (!value || value.length > 150 || /[\u0000-\u001f\u007f]/.test(value) || /^(?:Gaia\s+)?(?:E?DR[1-4])\b/i.test(value)
      || !/\p{L}/u.test(value) || /^[+−-]?\d[\d\s:.,+°'′"″−_hmsd-]+$/i.test(value) || /\b\d{17,}\b/.test(value)) {
    throw new Error("Enter a Gaia source ID (up to 19 digits), an object name, or valid RA and Dec.");
  }
  return { kind: "name", name: value };
}
