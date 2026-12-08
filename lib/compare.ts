import { isValidSourceId } from "./ids";

export const MAX_COMPARE = 8;

export function comparisonIds(input: string): string[] {
  const tokens = input.trim().split(/[\s,]+/);
  if (!tokens.every(isValidSourceId)) throw new Error("Enter DR4 source IDs separated by spaces, commas or new lines.");
  const ids = [...new Set(tokens.map((id) => BigInt(id).toString()))];
  if (ids.length > MAX_COMPARE) throw new Error(`Compare up to ${MAX_COMPARE} sources at once.`);
  return ids;
}
