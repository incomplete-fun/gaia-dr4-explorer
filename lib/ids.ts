const MAX_LONG = BigInt("9223372036854775807");

/** A Gaia source_id is a positive signed 64-bit integer. Keep it a string everywhere. */
export function isValidSourceId(id: string): boolean {
  if (!/^\d{1,19}$/.test(id)) return false;
  try {
    const b = BigInt(id);
    return b > BigInt(0) && b <= MAX_LONG;
  } catch {
    return false;
  }
}

/** Accept "Gaia DR4 123", "DR3 123", "123" etc. Returns the bare digits or null. */
export function normaliseSourceInput(raw: string): string | null {
  const m = /^(?:(?:Gaia\s+)?(?:EDR3|DR[1-4])\s+|Gaia\s+)?(\d+(?:[,_]\d+)*)$/i.exec(raw.trim());
  if (!m) return null;
  const id = m[1].replace(/[,_]/g, "");
  return isValidSourceId(id) ? id : null;
}

/** Decode the HEALPix level-12 (nested) index packed into a Gaia source_id. */
export function healpixFromSourceId(id: string, level = 12): number {
  const divisor = BigInt(2) ** BigInt(35) * BigInt(4) ** BigInt(12 - level);
  return Number(BigInt(id) / divisor);
}
