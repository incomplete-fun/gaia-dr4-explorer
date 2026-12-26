// ESA Gaia DR4 known issues, 22 December 2026:
// Gaia-BHOI-027 was assigned confidence level 2 in bh_two_body_orbit;
// the large fitted eccentricity makes it level 3 (unreliable/refuted).
export const BH_ERRATA_URL = "https://www.cosmos.esa.int/web/gaia/dr4-known-issues";
export const BHOI_027_SOURCE_ID = "1375023957225438976";

export function correctedBhConfidence<T>(sourceId: unknown, confidence: T): T | 3 {
  return sourceId === BHOI_027_SOURCE_ID && String(confidence) === "2" ? 3 : confidence;
}
