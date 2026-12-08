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

export type SourceInput = { id: string; release: "DR1" | "DR2" | "EDR3" | "DR3" | "DR4" };
export function parseSourceInput(raw: string): SourceInput | null {
  const m = /^(?:(?:Gaia\s+)?(EDR3|DR[1-4])\s+|Gaia\s+)?(\d+|\d{1,3}(?:,\d{3})+|\d{1,3}(?:_\d{3})+)$/i.exec(raw.trim());
  if (!m) return null;
  const id = m[2].replace(/[,_]/g, "");
  const release = (m[1]?.toUpperCase() ?? "DR4") as SourceInput["release"];
  return isValidSourceId(id) ? { id, release } : null;
}

/** Decode the HEALPix level-12 (nested) index packed into a Gaia source_id. */
export function healpixFromSourceId(id: string, level = 12): number {
  const divisor = BigInt(2) ** BigInt(35) * BigInt(4) ** BigInt(12 - level);
  return Number(BigInt(id) / divisor);
}
