import type { Row } from "./types";

const samples = 685;
const bands = ["bp", "rp"] as const;
type Band = (typeof bands)[number];
const dimensions = { bp: 51, rp: 55 };
const binCounts = { bp: 43, rp: 44 };

export function readCalibration(buffer: ArrayBuffer) {
  const data = new Float64Array(buffer);
  let offset = 0;
  const take = (n: number) => data.subarray(offset, offset += n);
  const wavelength = take(samples);
  const weights = { bp: take(samples), rp: take(samples) };
  const basis = { bp: take(samples * dimensions.bp), rp: take(samples * dimensions.rp) };
  const corrections = { bp: take(binCounts.bp * 53), rp: take(binCounts.rp * 57) };
  if (offset !== data.length || wavelength[0] !== 336 || wavelength[samples - 1] !== 1020)
    throw new Error("Invalid DR4 calibration file.");
  return { wavelength, weights, basis, corrections };
}

type Calibration = ReturnType<typeof readCalibration>;
function vector(value: unknown, length: number): value is number[] {
  return Array.isArray(value) && value.length === length && value.every(v => typeof v === "number" && Number.isFinite(v));
}

function prepare(row: Row, band: Band, model: Calibration) {
  const raw = row[band + "_coefficients"];
  if (raw == null || (Array.isArray(raw) && !raw.length)) return null;
  const n = dimensions[band];
  const basisId = row[band + "_basis_function_id"];
  if (!vector(raw, n) || basisId == null || Number(basisId) !== (band === "bp" ? 0 : 1))
    throw new Error("Unsupported DR4 " + band.toUpperCase() + " coefficient basis.");
  const bins = model.corrections[band];
  const stride = n + 2;
  const first = Math.max(bins[0], Math.min(raw[0], bins[bins.length - stride + 1]));
  const matches = Array.from({ length: binCounts[band] }, (_, i) => i * stride)
    .filter(i => bins[i] <= first && first <= bins[i + 1]);
  if (matches.length !== 1) throw new Error("Ambiguous DR4 coefficient correction.");
  const coefficients = raw.map((v, i) => v + bins[matches[0] + 2 + i]);
  const errors = row[band + "_coefficient_errors"];
  const correlations = row[band + "_coefficient_correlations"];
  const covariance = vector(errors, n) && errors.every(e => e >= 0) && vector(correlations, n * (n - 1) / 2)
    ? { errors, correlations } : null;
  return { coefficients, covariance };
}

export type CalibratedSpectrum = { wavelength: number[]; flux: number[]; error: (number | null)[] };
export function calibrateXp(row: Row, model: Calibration): CalibratedSpectrum {
  const parts = { bp: prepare(row, "bp", model), rp: prepare(row, "rp", model) };
  if (!parts.bp && !parts.rp) throw new Error("No DR4 BP/RP coefficients published.");
  const result: CalibratedSpectrum = { wavelength: [], flux: [], error: [] };
  model.wavelength.forEach((wl, sample) => {
    if ((!parts.bp && wl <= 634) || (!parts.rp && wl >= 642)) return;
    let flux = 0, variance = 0, hasError = true;
    for (const band of bands) {
      const part = parts[band];
      if (!part) continue;
      const w = parts.bp && parts.rp ? model.weights[band][sample] : 1;
      if (w === 0) continue;
      const n = dimensions[band];
      const design = model.basis[band].subarray(sample * n, (sample + 1) * n);
      flux += w * part.coefficients.reduce((sum, c, i) => sum + c * design[i], 0);
      if (!part.covariance) { hasError = false; continue; }
      // The catalogue errors already include the solution standard deviation.
      // Evaluate d C dᵀ from the packed lower triangle, with no cross-band covariance.
      const { errors, correlations } = part.covariance;
      const z = design.map((d, i) => d * errors[i] * w);
      let k = 0;
      for (let i = 0; i < n; i++) {
        variance += z[i] * z[i];
        for (let j = 0; j < i; j++) variance += 2 * z[i] * z[j] * correlations[k++];
      }
    }
    result.wavelength.push(wl);
    result.flux.push(flux);
    result.error.push(hasError && variance >= 0 ? Math.sqrt(variance) : null);
  });
  return result;
}
