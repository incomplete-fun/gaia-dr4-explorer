import data from "./followup.json";
import { jyearToGaiaTime, num, rvModel } from "../astro";
import type { Row } from "../types";
import { skyOrbit } from "./velocity";

export const bh1Source = "4373465352415301632";
export const bh1Release =
  "https://github.com/pranav-nagarajan/Gaia-BH1-Precision-RVs/blob/c8a0b0efc292254eab204489bb7cd978632062b9/all_data.csv";
export const rvPaper = "https://arxiv.org/html/2612.04279v1#A4.T2";
export const assessmentPaper = "https://arxiv.org/html/2612.09953v1#S2.T2";
export const assessment = (id: string) => (data.assessments as Record<string, string>)[id];
export type GroundRV = { time: number; rv: number; error: number; instrument: string; use: string };
export function groundRVs(id: string): GroundRV[] {
  if (id === bh1Source)
    return data.bh1.map(([date, v, error, instrument]) => {
      const hjd = Number(date);
      return {
        time: hjd - 2455197.5 + 69.184 / 86400 + 1.550519768e-8 * (hjd - 2443144.5),
        rv: Number(v),
        error: Number(error),
        instrument: String(instrument),
        use: "Used in dedicated Gaia fit",
      };
    });
  const entries = (data.velocities as Record<string, (string | number)[][]>)[id] ?? [];
  // Gaia Collaboration section 2.4 includes the Table 2 epochs in its dedicated BH15 and BH17 orbits.
  const use = ["4144158418573343744", "4306674419080509312"].includes(id)
    ? "Used in dedicated Gaia fit"
    : "Verification epoch";
  return entries.map(([mjd, v, err, inst]) => ({
    time: Number(mjd) - 55197,
    rv: Number(v),
    error: Number(err),
    instrument: String(inst),
    use,
  }));
}
export function readGroundCSV(text: string): GroundRV[] {
  const lines = text.trim().split(/\r?\n/);
  if (lines.shift()?.trim() !== "bjd_tcb,rv_kms,error_kms,instrument,use")
    throw Error("Expected bjd_tcb,rv_kms,error_kms,instrument,use");
  if (!lines.length || lines.length > 20000) throw Error("Supply 1–20,000 measurements.");
  return lines.map((line, i) => {
    const [date, rv, err, inst, use, ...rest] = line.split(",").map((x) => x.trim());
    const time = num(date),
      v = num(rv),
      e = num(err);
    if (
      rest.length ||
      time === null ||
      time < 2e6 ||
      time > 3e6 ||
      v === null ||
      e === null ||
      e <= 0 ||
      !inst ||
      !["held-out", "in-fit", "unknown"].includes(use)
    )
      throw Error("Invalid RV or provenance on line " + (i + 2));
    return { time: time - 2455197.5, rv: v, error: e, instrument: inst, use };
  });
}
export function externalFit(points: GroundRV[], row: Row) {
  const sky = skyOrbit(row),
    period = num(row.period),
    e = num(row.eccentricity),
    dt = num(row.t_periastron);
  const k = num(row.semi_amplitude_primary) ?? sky?.k,
    omega = num(row.arg_periastron) ?? sky?.el.omegaDeg;
  if (
    !period ||
    period <= 0 ||
    e === null ||
    e < 0 ||
    e >= 1 ||
    dt === null ||
    !k ||
    omega == null ||
    !points.length
  )
    return null;
  const el = { period, e, tPeri: jyearToGaiaTime(2017.5) + dt, omegaDeg: omega };
  const gamma = num(row.center_of_mass_velocity);
  const signs = sky && !sky.joint && num(row.semi_amplitude_primary) === null ? [1, -1] : [1];
  const calibration = points.flatMap((p, i) => (p.use === "held-out" ? [] : [i]));
  if (!calibration.length && (gamma === null || signs.length > 1)) return null;
  const trials = signs.map((sign) => {
    const predicted = points.map((p) => rvModel(p.time, el, k * sign, 0));
    const w = points.map((p) => 1 / p.error ** 2);
    const offset =
      gamma ??
      calibration.reduce((s, i) => s + (points[i].rv - predicted[i]) * w[i], 0) /
        calibration.reduce((s, i) => s + w[i], 0);
    const residual = points.map((p, i) => p.rv - predicted[i] - offset);
    return {
      el,
      k: k * sign,
      offset,
      fitted: gamma === null,
      residual,
      chi: calibration.reduce((s, i) => s + residual[i] ** 2 * w[i], 0),
    };
  });
  return trials.sort((a, b) => a.chi - b.chi)[0];
}
