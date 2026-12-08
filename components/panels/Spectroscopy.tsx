"use client";

import { useAnalysisValue } from "@/lib/client/analysisView";

import { useMemo } from "react";
import { tableStatus, type SourceData } from "@/lib/client/useSourceData";
import { epochRv, rvsEpoch, rvsMean, RVS_WAVELENGTH, xpEpoch, xpMean } from "@/lib/products";
import { fmt, gaiaTimeToDate, gaiaTimeToJyear, jyearToGaiaTime, num, obmtNsToGaiaTime, pm, rvModel, type OrbitElements, withUnit } from "@/lib/astro";
import { Card, Gate, KV, Loading, Toggle } from "../ui";
import Plot, { palette } from "../Plot";
import { ann, band, corner, hline, label, span, vline, type AnnParts } from "../annot";
import DoubleRv from "./DoubleRv";
import { CalibratedXpCard } from "../CalibratedXp";
import { Dr3XpCard, PrototypeXpCard } from "./XpSpectra";
import type { Row } from "@/lib/types";

// Ca II infrared triplet (vacuum wavelengths, nm; air 849.80 / 854.21 / 866.21 nm).
const CA_II = [850.035, 854.444, 866.452];
// Other strong lines in the RVS window, converted from air to vacuum (Δλ ≈ +0.235 nm at 860 nm).
// Fe I: air 8468.40 (blended with Ti I 8468.47), 8611.80, 8674.75, 8688.62 Å.
const RVS_METAL: Array<[number, string]> = [
  [847.07, "Fe I/Ti I"],
  [861.417, "Fe I"],
  [867.713, "Fe I"],
  [869.101, "Fe I"],
];
// Hydrogen Paschen lines (air 8467.25, 8502.48, 8545.38, 8598.39, 8665.02 Å), strong only in hot (A/B) stars.
// Pa 13, 15 and 16 sit within ~0.45 nm of the Ca II lines and blend with them.
const PASCHEN: Array<[number, string]> = [
  [846.958, "Pa 17"],
  [850.483, "Pa 16"],
  [854.773, "Pa 15"],
  [860.075, "Pa 14"],
  [866.74, "Pa 13"],
];

/** Median of finite numbers (null if none). */
function median(v: number[]): number | null {
  const s = v.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export interface RvOrbit {
  source: string;
  el: OrbitElements;
  K: number;
  gamma: number;
  K2?: number | null;
}

/** Spectroscopic orbit from the NSS / RVS two-body tables, if any. */
export function rvOrbit(d: SourceData, requireDouble = false): RvOrbit | null {
  const gs = d.row("gaia_source");
  const ref = jyearToGaiaTime(num(gs?.ref_epoch) ?? 2017.5);
  const cands: Array<[string, Row]> = [
    ...d.rows("nss_two_body_orbit").map((r) => [`nss_two_body_orbit (${r.solution_type})`, r] as [string, Row]),
    ...d.rows("rvs_two_body_orbit").map((r) => ["rvs_two_body_orbit", r] as [string, Row]),
    ...d.rows("bh_two_body_orbit").map((r) => ["bh_two_body_orbit", r] as [string, Row]),
  ];
  for (const [src, r] of cands) {
    const P = num(r.period);
    const K = num(r.semi_amplitude_primary);
    const g = num(r.center_of_mass_velocity);
    const K2 = num(r.semi_amplitude_secondary);
    const ecc = num(r.eccentricity) ?? 0;
    if (requireDouble && (K2 == null || K2 <= 0 || num(r.t_periastron) == null || (ecc > 0 && num(r.arg_periastron) == null))) continue;
    if (P != null && P > 0 && K != null && g != null && ecc >= 0 && ecc < 1) {
      return {
        source: src,
        el: { period: P, tPeri: ref + (num(r.t_periastron) ?? 0), e: ecc, omegaDeg: num(r.arg_periastron) ?? 0 },
        K,
        gamma: g,
        K2,
      };
    }
  }
  return null;
}

export default function Spectroscopy({ d }: { d: SourceData }) {
  const gs = d.row("gaia_source");
  const rvsRow = d.row("all_source_rvs");
  const doubleOrbit = rvOrbit(d, true);
  return (
    <div className="grid">
      <Card title="Epoch radial velocities" hint="Per-transit RVS radial velocities (EPOCH_PARAMETERS_RVS_SINGLE), with the published orbit when one exists. Positive RV = moving away from us. With an orbit: γ is the systemic (centre-of-mass) velocity, the bracket spans the full model swing 2K, phase 0 is periastron, and the lower panel shows the residuals O − C (observed minus model). Grey points are epochs the pipeline flagged (validity flag false or outlier probability > 0.5)." className="span-12">
        <Gate st={d.datalink["EPOCH_PARAMETERS_RVS_SINGLE"]} label="epoch radial velocities" onRetry={() => d.loadDatalink("EPOCH_PARAMETERS_RVS_SINGLE")} absent="No epoch radial velocities are published for this source.">
          {(dl) => <RvCurve d={d} dl={dl} />}
        </Gate>
      </Card>

      {(doubleOrbit || d.datalink.EPOCH_PARAMETERS_RVS_DOUBLE) && <DoubleRv d={d} orbit={doubleOrbit} />}

      <Card title="Mean RVS spectrum" hint="Normalised, rest-frame mean spectrum, 846–870 nm at 0.025 nm sampling (MEAN_SPECTRUM_RVS): the combination of all valid transit spectra after shifting each by its radial velocity. Flux is divided by the continuum, so 1 = continuum and dips are absorption lines. Labelled ticks mark lines at their vacuum rest wavelengths: the Ca II infrared triplet (strong in most stars), Fe I/Ti I metal lines (cool stars) and hydrogen Paschen lines (hot stars only). In cool giants, weak CN molecular lines fill much of the window." className="span-8">
        <Gate st={d.datalink["MEAN_SPECTRUM_RVS"]} label="mean RVS spectrum" onRetry={() => d.loadDatalink("MEAN_SPECTRUM_RVS")} absent="No mean RVS spectrum is published for this source.">
          {(dl) => <RvsMean dl={dl} />}
        </Gate>
      </Card>

      <Card title="RVS summary" className="span-4">
        <KV
          items={[
            ["radial_velocity", pm(gs?.radial_velocity, gs?.radial_velocity_error, "km/s")],
            ["origin", String(gs?.radial_velocity_origin ?? "—")],
            ["rv_nb_transits", fmt(gs?.rv_nb_transits)],
            ["vbroad", pm(gs?.vbroad, gs?.vbroad_error, "km/s")],
            ["grvs_mag", pm(gs?.grvs_mag, gs?.grvs_mag_error)],
            ["rvs_spec_sig_to_noise", fmt(gs?.rvs_spec_sig_to_noise, 4)],
            ["rv_expected_sig_to_noise", fmt(gs?.rv_expected_sig_to_noise, 4)],
            rvsRow && ["rv_amplitude_robust", withUnit(fmt(rvsRow.rv_amplitude_robust, 4), "km/s")],
            rvsRow && ["rv_chisq_pvalue", fmt(rvsRow.rv_chisq_pvalue, 3)],
            rvsRow && ["rv_renormalised_gof", fmt(rvsRow.rv_renormalised_gof, 4)],
            rvsRow && ["rv_template_teff / logg / [Fe/H]", `${fmt(rvsRow.rv_template_teff)} / ${fmt(rvsRow.rv_template_logg)} / ${fmt(rvsRow.rv_template_fe_h)}`],
            ["fraction_double_lined", fmt(gs?.fraction_double_lined, 3)],
            ["fraction_emission_lines", fmt(gs?.fraction_emission_lines, 3)],
          ]}
        />
      </Card>

      <Card title="Ca II triplet profiles" hint="The three Ca II infrared-triplet lines of the mean RVS spectrum on a common velocity axis (rest frame, vacuum wavelengths). Because the mean spectrum is already shifted by the star's radial velocity, the line cores should sit at v = 0; an offset or asymmetric core points to blends, line-profile variations or a velocity error. The shaded band, when vbroad is known, is ± v_broad (line broadening, mostly rotation)." className="span-6">
        <Gate st={d.datalink["MEAN_SPECTRUM_RVS"]} label="mean RVS spectrum" onRetry={() => d.loadDatalink("MEAN_SPECTRUM_RVS")} absent="No mean RVS spectrum is published for this source.">
          {(dl) => <CaTriplet spec={rvsMean(dl)} rv={num(gs?.radial_velocity)} vbroad={num(gs?.vbroad)} />}
        </Gate>
      </Card>
      <Card title="RVS transit coverage" hint="When RVS observed this source (rvs_transit_description): each transit's CCD spectra, marking which were valid and which entered the mean spectrum. In each field-of-view transit the star crosses the three RVS CCDs in turn, so a transit gives up to three CCD spectra (rows 1–3). Valid = passed the pipeline's quality checks; invalid = rejected, with the code in ccd_invalid_reason. Dotted lines mark the DR3 and DR4 data intervals." className="span-6">
        {tableStatus(d, "rvs_transit_description") === "loading" ? <Loading label="Loading RVS transits" /> : <RvsTransits rows={d.rows("rvs_transit_description")} />}
      </Card>

      <Card title="Epoch RVS spectra" hint="Individual transit spectra (EPOCH_SPECTRUM_RVS), barycentric frame: unlike the mean spectrum, these are not shifted to the star's rest frame, so the lines sit at λ₀(1 + RV/c) and move with the radial velocity. In the dynamic spectrum each row is one transit and colour is normalised flux (dark = absorption)." className="span-12">
        <Gate st={d.datalink["EPOCH_SPECTRUM_RVS"]} label="epoch RVS spectra" onRetry={() => d.loadDatalink("EPOCH_SPECTRUM_RVS")} absent="No epoch RVS spectra are published for this source.">
          {(dl) => <RvsEpochView d={d} spectra={rvsEpoch(dl)} />}
        </Gate>
      </Card>

      <CalibratedXpCard d={d} />
      <Dr3XpCard d={d} />
      <PrototypeXpCard d={d} />

      <Card title="Mean BP/RP spectrum" hint="DR4 publishes the mean XP spectrum as Hermite-basis coefficients (MEAN_SPECTRUM_XP). The calibrated flux is plotted above. The bases are ordered so the first few coefficients carry the overall shape of the spectrum (the spectral energy distribution) and higher orders add finer detail. n_relevant_bases (vertical cut) is how many leading coefficients the pipeline keeps as relevant; beyond it it treats the coefficients as noise. Individual coefficients below the cut can still be close to their σ." className="span-12">
        <Gate st={d.datalink["MEAN_SPECTRUM_XP"]} label="mean XP spectrum" onRetry={() => d.loadDatalink("MEAN_SPECTRUM_XP")} absent="No mean BP/RP spectrum is published for this source.">
          {(dl) => <XpCoefficients dl={dl} xs={d.row("xp_summary")} />}
        </Gate>
      </Card>

      <Card title="Epoch BP/RP spectra" hint="Sampled epoch spectra in pseudo-wavelength (EPOCH_SPECTRUM_XP), one per field-of-view transit. BP covers ≈ 330–680 nm and RP ≈ 640–1050 nm; pseudo-wavelength is the sample position along the dispersed image and maps non-linearly to wavelength. Epoch-to-epoch differences can be real variability, but isolated spikes are usually cosmic rays or light from a nearby source (contamination)." className="span-12">
        <Gate st={d.datalink["EPOCH_SPECTRUM_XP"]} label="epoch XP spectra" onRetry={() => d.loadDatalink("EPOCH_SPECTRUM_XP")} absent="No epoch BP/RP spectra are published for this source.">
          {(dl) => <XpEpochView dl={dl} />}
        </Gate>
      </Card>
    </div>
  );
}

function RvCurve({ d, dl }: { d: SourceData; dl: Parameters<typeof epochRv>[0] }) {
  const p = palette();
  const rv = useMemo(() => epochRv(dl), [dl]);
  const orb = rvOrbit(d);
  const [view, setView] = useAnalysisValue("rvView", orb ? "phase" : "time", orb ? ["phase", "time"] : ["time"]);
  const [hide, setHide] = useAnalysisValue("hideFlagged", "0", ["0", "1"]);
  const hideOut = hide === "1";
  if (!rv || !rv.t.length) return <div className="empty">The product contained no radial velocities.</div>;
  const idx = rv.t.map((_, i) => i).filter((i) => !hideOut || !rv.outlier[i]);
  const years = idx.map((i) => gaiaTimeToJyear(rv.t[i]));
  const resid = orb ? idx.map((i) => rv.rv[i] - rvModel(rv.t[i], orb.el, orb.K, orb.gamma)) : null;
  const tmin = Math.min(...rv.t);
  const tmax = Math.max(...rv.t);

  // Two traces (unflagged / flagged) so the legend explains the grey points.
  const dataPoints = (x: number[]) =>
    [false, true]
      .map((flag) => {
        const sel = idx.map((i, j) => [i, j]).filter(([i]) => rv.outlier[i] === flag);
        return {
          type: "scatter",
          mode: "markers",
          x: sel.map(([, j]) => x[j]),
          y: sel.map(([i]) => rv.rv[i]),
          error_y: { type: "data", array: sel.map(([i]) => rv.err[i]), color: p.grid, thickness: 1, width: 0 },
          marker: { size: 7, color: flag ? p.text2 : p.s[0], line: { color: p.surface, width: 1 } },
          name: flag ? `flagged epoch (${sel.length})` : "epoch RV",
          text: sel.map(([i]) => `${gaiaTimeToDate(rv.t[i])}${flag ? " · flagged" : ""}`),
          hovertemplate: "%{text}<br>%{y:.2f} km/s<extra></extra>",
        };
      })
      .filter((t) => t.x.length > 0);

  let data: Record<string, unknown>[] = [];
  let xTitle = "epoch [Julian year]";
  if (view === "time") {
    data = [...dataPoints(years)];
    if (orb) {
      const n = 1500;
      const mt = Array.from({ length: n }, (_, k) => tmin + ((tmax - tmin) * k) / (n - 1));
      data.push({ type: "scatter", mode: "lines", x: mt.map(gaiaTimeToJyear), y: mt.map((t) => rvModel(t, orb.el, orb.K, orb.gamma)), line: { color: p.s[1], width: 2 }, name: `orbit: ${orb.source}`, hoverinfo: "skip" });
    }
  } else if (orb) {
    const P = orb.el.period;
    const ph = (t: number) => ((((t - orb.el.tPeri) / P) % 1) + 1) % 1;
    data = [...dataPoints(idx.map((i) => ph(rv.t[i])))];
    const mx = Array.from({ length: 400 }, (_, k) => k / 399);
    data.push({ type: "scatter", mode: "lines", x: mx, y: mx.map((x) => rvModel(orb.el.tPeri + x * P, orb.el, orb.K, orb.gamma)), line: { color: p.s[1], width: 2 }, name: `orbit: ${orb.source}`, hoverinfo: "skip" });
    xTitle = `orbital phase from periastron (P = ${P.toPrecision(6)} d)`;
  }

  // ---- explanatory annotations (presentation only) ----
  const gs = d.row("gaia_source");
  const rvCat = num(gs?.radial_velocity);
  const nFlag = rv.outlier.filter(Boolean).length;
  const phaseView = view === "phase" && !!orb;
  const yr0 = gaiaTimeToJyear(tmin);
  const yr1 = gaiaTimeToJyear(tmax);
  const w = phaseView ? 1 : yr1 - yr0 || 1;
  const x0 = phaseView ? 0 : yr0;
  const x1 = phaseView ? 1 : yr1;
  // Leave room on the left for the amplitude bracket.
  const xRange = [x0 - 0.09 * w, x1 + 0.03 * w];
  const xb = x0 - 0.045 * w;
  const parts: Array<AnnParts | null | false> = [];
  const rms = resid && resid.length ? Math.sqrt(resid.reduce((s, r) => s + r * r, 0) / resid.length) : null;
  const medErr = median(idx.map((i) => rv.err[i]));
  if (orb) {
    // Extremes of γ + K[cos(ν + ω) + e cos ω]: the full swing is 2K, but γ is not its midpoint when e > 0.
    const ecw = orb.el.e * Math.cos(((orb.el.omegaDeg ?? 0) * Math.PI) / 180);
    const vA = orb.gamma + orb.K * (1 + ecw);
    const vB = orb.gamma + orb.K * (-1 + ecw);
    const br = span(xb, Math.min(vA, vB), Math.max(vA, vB), `2K = ${fmt(2 * Math.abs(orb.K), 3)} km/s`, { yref: "y", tick: 0.01 * w });
    br.annotations = br.annotations?.map((a) => ({ ...a, xanchor: "center", textangle: -90, xshift: -10 }));
    parts.push(br);
    const close = rvCat != null && Math.abs(rvCat - orb.gamma) < 0.03 * Math.max(1, Math.abs(2 * orb.K));
    parts.push(hline(orb.gamma, `γ = ${orb.gamma.toFixed(2)} km/s (systemic${close ? " ≈ catalogue mean RV" : ""})`, { yref: "y", at: "right", yanchor: "bottom" }));
    if (rvCat != null && !close) parts.push(hline(rvCat, `catalogue mean RV ${rvCat.toFixed(2)} km/s`, { yref: "y", at: "left", yanchor: "top", dash: "dash" }));
    // Periastron (and apastron, half a period later).
    const circ = orb.el.e < 0.05;
    if (phaseView) {
      parts.push(vline(0, circ ? "phase 0 = T_peri (e ≈ 0: periastron ill-defined)" : "periastron", { yref: "y" }));
      if (!circ) parts.push(vline(0.5, "apastron", { yref: "y" }));
    } else {
      const P = orb.el.period;
      const n0 = Math.ceil((tmin - orb.el.tPeri) / P);
      const n1 = Math.floor((tmax - orb.el.tPeri) / P);
      if (n1 >= n0 && n1 - n0 < 8)
        for (let k = n0; k <= n1; k++) parts.push(vline(gaiaTimeToJyear(orb.el.tPeri + k * P), k === n0 ? (circ ? "T_peri (e ≈ 0)" : "periastron") : undefined, { yref: "y" }));
    }
    // O − C panel: zero line and the ±RMS band, compared with the typical epoch error.
    parts.push(hline(0, undefined, { yref: "y2", xref: "x" }));
    if (rms != null && rms > 0) {
      parts.push(band("y", -rms, rms, undefined, { yref: "y2", xref: "x", opacity: 0.08 }));
      parts.push(corner(`shaded: ±RMS ${rms.toFixed(2)} km/s${medErr != null ? ` · median epoch σ ${medErr.toFixed(2)} km/s` : ""}`, "top-right", { xref: "x", yref: "y2", size: 9 }));
    }
  } else {
    if (rvCat != null) parts.push(hline(rvCat, `catalogue mean RV ${rvCat.toFixed(2)} km/s`, { at: "right", yanchor: "bottom", dash: "dash" }));
    const good = idx.filter((i) => !rv.outlier[i]).map((i) => rv.rv[i]);
    if (good.length >= 2) {
      const lo = Math.min(...good);
      const hi = Math.max(...good);
      if (hi > lo) {
        const br = span(xb, lo, hi, `p-p ${fmt(hi - lo, 3)} km/s`, { tick: 0.01 * w });
        br.annotations = br.annotations?.map((a) => ({ ...a, xanchor: "center", textangle: -90, xshift: -10 }));
        parts.push(br);
      }
    }
  }
  const annLayout = ann(...parts);
  return (
    <>
      <div className="controls" style={{ marginBottom: 6 }}>
        <Toggle options={orb ? [["phase", "Phase-folded on orbit"], ["time", "Time series"]] : [["time", "Time series"]]} value={view} onChange={setView} />
        <label>
          <input type="checkbox" checked={hideOut} onChange={(e) => setHide(e.target.checked ? "1" : "0")} /> hide flagged epochs
        </label>
        <span>
          {rv.t.length} epochs{orb ? ` · K = ${orb.K.toFixed(2)} km/s, γ = ${orb.gamma.toFixed(2)} km/s, e = ${orb.el.e.toFixed(3)}, ω = ${(orb.el.omegaDeg ?? 0).toFixed(1)}°` : ""}
        </span>
      </div>
      <Plot
        height={orb ? 460 : 340}
        data={[
          ...data,
          ...(orb && resid
            ? [
                {
                  type: "scatter",
                  mode: "markers",
                  x: view === "time" ? years : idx.map((i) => ((((rv.t[i] - orb.el.tPeri) / orb.el.period) % 1) + 1) % 1),
                  y: resid,
                  error_y: { type: "data", array: idx.map((i) => rv.err[i]), color: p.grid, thickness: 1, width: 0 },
                  marker: { size: 5, color: idx.map((i) => (rv.outlier[i] ? p.text2 : p.s[0])) },
                  xaxis: "x",
                  yaxis: "y2",
                  name: "O − C",
                  showlegend: false,
                  hovertemplate: "O−C %{y:.2f} km/s<extra></extra>",
                },
              ]
            : []),
        ]}
        layout={{
          ...annLayout,
          ...(orb ? { grid: { rows: 2, columns: 1, pattern: "coupled", roworder: "top to bottom" }, yaxis: { domain: [0.32, 1] }, yaxis2: { domain: [0, 0.24], title: { text: "O − C [km/s]" } } } : {}),
          xaxis: { title: { text: xTitle }, range: xRange },
          yaxis: { title: { text: "radial velocity [km/s]" }, ...(orb ? { domain: [0.32, 1] } : {}) },
        }}
      />
      {orb && (
        <div className="note">
          Model curve computed by this tool from the published elements (P, T_peri relative to the reference epoch, e, ω, K, γ). O−C RMS: {rms != null ? rms.toFixed(2) : "—"} km/s
          {medErr != null ? ` against a median epoch uncertainty of ${medErr.toFixed(2)} km/s` : ""}; an RMS well above the uncertainties means extra scatter (pulsation, a third body, or underestimated errors).
        </div>
      )}
      <p className="note">
        How to read: each point is one RVS transit (error bar = its uncertainty).{" "}
        {orb
          ? phaseView
            ? "Folding on the period stacks all orbital cycles; the curve is the published Keplerian orbit, its dotted horizontal line the systemic velocity γ, and its shape (non-sinusoidal for e > 0) encodes the eccentricity."
            : "The curve is the published Keplerian orbit evaluated at each time; dotted vertical lines mark periastron passages."
          : "Without a published orbit, the dashed line is the catalogue mean RV and the bracket at the left (p-p) spans the unflagged epochs from lowest to highest; scatter much larger than the error bars suggests a binary or a pulsating star."}
        {nFlag > 0 ? ` ${nFlag} epoch${nFlag > 1 ? "s are" : " is"} flagged by the pipeline (grey; validity flag false or outlier probability > 0.5) and should be treated with caution.` : ""}
      </p>
    </>
  );
}

function RvsMean({ dl }: { dl: Parameters<typeof rvsMean>[0] }) {
  const p = palette();
  const s = useMemo(() => rvsMean(dl), [dl]);
  if (!s) return <div className="empty">Empty product.</div>;
  const lo = s.flux.map((f, i) => (f != null && s.err[i] != null ? f - s.err[i]! : null));
  const hi = s.flux.map((f, i) => (f != null && s.err[i] != null ? f + s.err[i]! : null));
  const finite = s.flux.filter((x): x is number => x != null && Number.isFinite(x));
  const ymin = finite.length ? Math.min(...finite) : 0.2;
  const yBot = Math.min(ymin, 0.2) - 0.05;
  const tickLo = 1.075;
  const tickHi = 1.135;

  // Line identifications: Ca II as full-height guides, metal lines as short ticks above the continuum,
  // Paschen lines as short ticks along the bottom (they only show in hot stars).
  const shapes: Record<string, unknown>[] = [];
  const annotations: Record<string, unknown>[] = [];
  const tag = (x: number, y: number, text: string, yref = "y", yanchor = "bottom", size = 10) =>
    annotations.push({ x, y, xref: "x", yref, text, showarrow: false, yanchor, font: { size, color: p.text2 } });
  for (const w of CA_II) {
    shapes.push({ type: "line", xref: "x", yref: "y", x0: w, x1: w, y0: yBot, y1: tickHi, line: { color: p.text2, width: 0.8, dash: "dot" }, layer: "below" });
    tag(w, tickHi, "Ca II");
  }
  for (const [w, t] of RVS_METAL) {
    shapes.push({ type: "line", xref: "x", yref: "y", x0: w, x1: w, y0: tickLo, y1: tickHi, line: { color: p.text2, width: 0.8 } });
    tag(w, tickHi, t, "y", "bottom", 9);
  }
  for (const [w, t] of PASCHEN) {
    shapes.push({ type: "line", xref: "x", yref: "y domain", x0: w, x1: w, y0: 0, y1: 0.05, line: { color: p.text2, width: 0.8 } });
    if (t === "Pa 14") tag(w, 0.05, "Pa 14 (H, hot stars)", "y domain", "bottom", 9);
    if (t === "Pa 17") tag(w, 0.05, "Pa 17", "y domain", "bottom", 9);
  }

  // Depth and width of the Ca II 854.4 nm line, measured on this spectrum, as a worked example.
  const parts: Array<AnnParts | null> = [hline(1, "continuum = 1", { at: "right", yanchor: "top" })];
  const l0 = CA_II[1];
  let ci = -1;
  s.wl.forEach((w, i) => {
    const f = s.flux[i];
    if (f != null && Number.isFinite(f) && Math.abs(w - l0) < 0.15 && (ci < 0 || f < (s.flux[ci] as number))) ci = i;
  });
  let fwhmNote = "";
  // Only measure on a clean spectrum (median flux error < 0.05, i.e. S/N per pixel > 20), otherwise noise dominates.
  const medFluxErr = median(s.err.filter((e): e is number => e != null));
  if (ci >= 0 && medFluxErr != null && medFluxErr < 0.05 && (s.flux[ci] as number) >= 0) {
    const fmin = s.flux[ci] as number;
    const depth = 1 - fmin;
    if (depth > 0.05 && depth < 1) {
      const br = span(l0 + 0.6, fmin, 1, "depth", { tick: 0.08, dash: "dot" });
      parts.push(br);
      const half = 1 - depth / 2;
      let iL = ci;
      let iR = ci;
      while (iL > 0 && (s.flux[iL] ?? 1) < half) iL--;
      while (iR < s.wl.length - 1 && (s.flux[iR] ?? 1) < half) iR++;
      if (iL > 0 && iR < s.wl.length - 1 && iR > iL) {
        const dl = s.wl[iR] - s.wl[iL];
        shapes.push({ type: "line", xref: "x", yref: "y", x0: s.wl[iL], x1: s.wl[iR], y0: half, y1: half, line: { color: p.text2, width: 1, dash: "dot" } });
        parts.push(label(s.wl[iL], half, "width (FWHM)", { xanchor: "right", yanchor: "middle", size: 9 }));
        fwhmNote = ` Here Ca II 854.4 is ${(depth * 100).toFixed(0)}% deep with a FWHM of ${dl.toFixed(2)} nm (≈ ${fmt((dl / l0) * C_KMS, 3)} km/s).`;
      }
    }
  }
  const extra = ann({ shapes, annotations }, ...parts);

  return (
    <>
      <Plot
        height={340}
        data={[
          { type: "scatter", mode: "lines", x: s.wl, y: hi, line: { width: 0 }, hoverinfo: "skip", showlegend: false },
          { type: "scatter", mode: "lines", x: s.wl, y: lo, line: { width: 0 }, fill: "tonexty", fillcolor: "rgba(51,140,237,0.2)", hoverinfo: "skip", name: "±1σ" },
          { type: "scatter", mode: "lines", x: s.wl, y: s.flux, line: { color: p.s[0], width: 1.3 }, name: "flux", hovertemplate: "%{x:.3f} nm: %{y:.4f}<extra></extra>" },
        ]}
        layout={{ ...extra, showlegend: false, xaxis: { title: { text: "wavelength (vacuum, stellar rest frame) [nm]" }, range: [846, 870] }, yaxis: { title: { text: "normalised flux" }, range: [yBot, 1.22] } }}
      />
      {s.meta && (
        <div className="note">
          combined transits {fmt(s.meta.combined_transits)} · CCD spectra {fmt(s.meta.combined_ccds)} · deblended {fmt(s.meta.deblended_ccds)}
          {s.meta.is_contaminated === true ? " · contaminated" : ""}
          {s.meta.has_spikes === true ? " · has spikes" : ""}
        </div>
      )}
      <p className="note">
        How to read: the line depth (how far a line dips below the continuum) measures its strength, set mainly by temperature and metallicity; its width adds rotation and macroturbulence
        (vbroad). The Ca II lines are also gravity-sensitive: dwarfs show broad pressure-broadened wings, while the overall line strength grows towards giants and supergiants.{fwhmNote} Paschen ticks at the bottom mark hydrogen lines that appear only in hot (A/B) stars, where Pa 13, 15 and 16
        blend with the Ca II lines. A broad weak dip near 862 nm can be a diffuse interstellar band in reddened stars. The shaded band is the ±1σ flux uncertainty.
      </p>
    </>
  );
}

function RvsEpochView({ d, spectra }: { d: SourceData; spectra: ReturnType<typeof rvsEpoch> }) {
  const p = palette();
  const orb = rvOrbit(d);
  const [view, setView] = useAnalysisValue("rvsView", "heat", ["heat", "stack"]);
  const [order, setOrder] = useAnalysisValue("rvsOrder", orb ? "phase" : "time", orb ? ["phase", "time"] : ["time"]);
  if (!spectra.length) return <div className="empty">Empty product.</div>;
  const wl = RVS_WAVELENGTH.slice(0, spectra[0].flux.length);
  const keyed = spectra.map((s) => ({ ...s, key: order === "phase" && orb ? ((((s.t - orb.el.tPeri) / orb.el.period) % 1) + 1) % 1 : gaiaTimeToJyear(s.t) }));
  keyed.sort((a, b) => a.key - b.key);
  const yLabel = order === "phase" ? "orbital phase" : "epoch [yr]";

  // Line-position guides. The epoch spectra are barycentric, so a line at rest wavelength λ0 appears at
  // λ0 (1 + RV/c). With an orbit, the predicted position follows the model RV of each transit.
  const rvCat = num(d.row("gaia_source")?.radial_velocity);
  const vRef = orb ? orb.gamma : rvCat;
  const refText = orb ? `γ = ${orb.gamma.toFixed(1)} km/s` : rvCat != null ? `mean RV ${rvCat.toFixed(1)} km/s` : "rest (no RV)";
  const shift = (l0: number, v: number | null) => l0 * (1 + (v ?? 0) / C_KMS);
  // Solid ticks just above the plot (visible whatever the data) plus a faint dotted guide through it.
  // Plot heights of the two views; ticks are ~9 px tall whatever the height.
  const heatH = Math.min(620, 160 + spectra.length * 6);
  const stackH = Math.min(900, 200 + spectra.length * 14);
  const tickFrac = 9 / ((view === "heat" ? heatH : stackH) - 90);
  const tickAt = (x: number) => ({ type: "line", xref: "x", yref: "paper", x0: x, x1: x, y0: 1.003, y1: 1.003 + tickFrac, line: { color: p.text2, width: 1.5 } });
  const guideShapes = CA_II.flatMap((l0) => [
    { type: "line", xref: "x", yref: "paper", x0: shift(l0, vRef), x1: shift(l0, vRef), y0: 0, y1: 1, line: { color: p.text, width: 1, dash: "dot" }, opacity: 0.6 },
    tickAt(shift(l0, vRef)),
  ]);
  const guideLabels = CA_II.map((l0, k) => ({
    xref: "x",
    yref: "paper",
    x: shift(l0, vRef),
    y: 1,
    yanchor: "bottom",
    yshift: 12,
    text: k === 0 ? `Ca II at ${refText}` : "Ca II",
    showarrow: false,
    xanchor: k === 0 ? "left" : "center",
    font: { size: 10, color: p.text2 },
  }));
  const tracks = orb
    ? CA_II.map((l0, k) => ({
        type: "scatter",
        mode: "lines",
        x: keyed.map((s) => shift(l0, rvModel(s.t, orb.el, orb.K, orb.gamma))),
        y: keyed.map((_, i) => i),
        line: { color: p.text, width: 1, dash: "dot" },
        opacity: 0.7,
        name: "predicted Ca II position (orbit)",
        showlegend: k === 0,
        hoverinfo: "skip",
      }))
    : [];

  return (
    <>
      <div className="controls" style={{ marginBottom: 6 }}>
        <Toggle options={[["heat", "Dynamic spectrum"], ["stack", "Stacked spectra"]]} value={view} onChange={setView} />
        {orb && <Toggle options={[["time", "Order by time"], ["phase", "Order by orbital phase"]]} value={order} onChange={setOrder} />}
        <span>{spectra.length} transit spectra</span>
      </div>
      {view === "heat" ? (
        <Plot
          height={heatH}
          data={[
            {
              type: "heatmap",
              x: wl,
              y: keyed.map((_, i) => i),
              z: keyed.map((s) => s.flux),
              zmin: 0.2,
              zmax: 1.1,
              colorscale: [
                [0, "#0e3d7e"],
                [0.5, "#519ced"],
                [1, "#cce3fd"],
              ],
              colorbar: { title: { text: "normalised flux" }, thickness: 10, tickvals: [0.2, 0.6, 1], ticktext: ["0.2 deep line", "0.6", "1 continuum"] },
              customdata: keyed.map((s) => wl.map(() => `${gaiaTimeToDate(s.t)} · ${order === "phase" ? "phase " : ""}${s.key.toFixed(3)}`)),
              hovertemplate: "%{customdata}<br>%{x:.3f} nm: %{z:.3f}<extra></extra>",
            },
            ...tracks,
          ]}
          layout={{
            shapes: orb ? CA_II.map((l0) => tickAt(shift(l0, orb.gamma))) : guideShapes,
            annotations: orb ? guideLabels.map((a, k) => ({ ...a, text: k === 0 ? "Ca II at γ (ticks); dotted: orbit-predicted" : "Ca II" })) : guideLabels,
            margin: { t: 36 },
            legend: { y: -0.16, yanchor: "top" },
            xaxis: { title: { text: "wavelength (vacuum, barycentric) [nm]" }, range: [wl[0], wl[wl.length - 1]] },
            yaxis: { title: { text: `spectrum (sorted by ${yLabel})` }, tickvals: keyed.map((_, i) => i).filter((i) => i % Math.ceil(keyed.length / 8) === 0), ticktext: keyed.filter((_, i) => i % Math.ceil(keyed.length / 8) === 0).map((s) => s.key.toFixed(order === "phase" ? 2 : 2)) },
          }}
        />
      ) : (
        <Plot
          height={stackH}
          data={keyed.map((s, i) => ({
            type: "scattergl",
            mode: "lines",
            x: wl,
            y: s.flux.map((f) => (f == null ? null : f + i * 0.25)),
            line: { width: 1, color: i % 2 ? p.s[0] : p.s[6] },
            name: `${gaiaTimeToDate(s.t)}`,
            hovertemplate: `${gaiaTimeToDate(s.t)} · ${s.key.toFixed(3)}<br>%{x:.3f} nm<extra></extra>`,
            showlegend: false,
          }))}
          layout={{
            shapes: guideShapes,
            annotations: guideLabels,
            margin: { t: 36 },
            xaxis: { title: { text: "wavelength (vacuum, barycentric) [nm]" } },
            yaxis: { title: { text: `flux + offset (sorted by ${yLabel})` } },
          }}
        />
      )}
      <div className="note">
        How to read: line shifts across epochs trace the radial-velocity variation{orb ? "; sorting by orbital phase shows the orbit directly" : ""}.{" "}
        {view === "heat"
          ? `Each row is one transit; colour is normalised flux, so dark streaks are absorption lines and light areas the continuum. ${orb ? "Dotted tracks: where the Ca II lines should fall given the orbit's model RV at each transit." : `Dotted lines: Ca II rest wavelengths shifted by the ${rvCat != null ? "catalogue mean RV" : "(unknown) RV, i.e. unshifted"}.`} A line that wanders off its guide, splits, or fills in points to binarity, line-profile variations or a poor spectrum.`
          : `Each spectrum is offset by +0.25 in flux, earliest ${order === "phase" ? "phase" : "epoch"} at the bottom; lines alternate colour only to separate neighbours. Dotted lines: Ca II rest wavelengths shifted by ${refText}${orb ? " (individual epochs move around γ by up to ±K)" : ""}.`}
      </div>
    </>
  );
}

function XpCoefficients({ dl, xs }: { dl: Parameters<typeof xpMean>[0]; xs: Row | null }) {
  const p = palette();
  const x = useMemo(() => xpMean(dl), [dl]);
  const [scale, setScale] = useAnalysisValue("xpScale", "log", ["log", "lin"]);
  if (!x) return <div className="empty">Empty product.</div>;
  const series = (k: "bp" | "rp", color: string, sym: string) => {
    const c = x[k].coef;
    const e = x[k].err;
    return {
      type: "scatter",
      mode: "lines+markers",
      x: c.map((_, i) => i),
      y: scale === "log" ? c.map((v) => (v == null ? null : Math.abs(v))) : c,
      error_y: scale === "log" ? undefined : { type: "data", array: e, color: p.grid, thickness: 1, width: 0 },
      marker: { size: 6, color, symbol: sym },
      line: { color, width: 1 },
      name: k.toUpperCase(),
      customdata: c.map((v, i) => [v, e[i]]),
      hovertemplate: `${k.toUpperCase()} coefficient %{x}: %{customdata[0]:.4g} ± %{customdata[1]:.3g}<extra></extra>`,
    };
  };
  const errSeries = (k: "bp" | "rp", color: string) => ({
    type: "scatter",
    mode: "lines",
    x: x[k].err.map((_, i) => i),
    y: x[k].err,
    line: { color, width: 1, dash: "dot" },
    name: `${k.toUpperCase()} σ`,
    hoverinfo: "skip",
  });
  // Annotations: the n_relevant_bases cuts, the low-order "shape" coefficients and the noise criterion.
  const cut = (n: number | null, name: string, dash: "dot" | "dash", dy: number): AnnParts | null => {
    if (n == null || !Number.isFinite(n) || n <= 0) return null;
    const v = vline(n - 0.5, `${name}: n_relevant_bases = ${n} →|`, { dash });
    v.annotations = v.annotations?.map((a) => ({ ...a, xanchor: "right", xshift: -3, yshift: dy }));
    return v;
  };
  const nB = x.bp.nRelevant;
  const nR = x.rp.nRelevant;
  const same = nB != null && nB === nR;
  const xpAnn = ann(
    same ? cut(nB, "BP & RP", "dot", -20) : cut(nB, "BP", "dot", -20),
    !same && cut(nR, "RP", "dash", -38),
    band("x", -0.5, 4.5, undefined, { opacity: 0.06 }),
    { annotations: [{ xref: "x", yref: "paper", x: -0.5, y: 0.01, xanchor: "left", yanchor: "bottom", text: "low orders: overall shape (SED)", showarrow: false, font: { size: 10, color: p.text2 }, bgcolor: p.surface, borderpad: 2 }] },
    corner(scale === "log" ? "|coefficient| below its dotted σ curve ≈ noise" : "error bar reaching 0 ≈ noise", "top-right"),
    scale !== "log" && hline(0),
  );
  return (
    <>
      <div className="controls" style={{ marginBottom: 6 }}>
        <Toggle options={[["log", "|coefficient| (log)"], ["lin", "Coefficient ± σ (linear)"]]} value={scale} onChange={setScale} />
        <span>
          BP: {x.bp.coef.length} coefficients ({fmt(x.bp.nRelevant)} relevant) · RP: {x.rp.coef.length} ({fmt(x.rp.nRelevant)} relevant)
        </span>
      </div>
      <Plot
        height={340}
        data={[series("bp", p.bp, "square"), series("rp", p.rp, "diamond"), ...(scale === "log" ? [errSeries("bp", p.bp), errSeries("rp", p.rp)] : [])]}
        layout={{
          ...xpAnn,
          xaxis: { title: { text: "basis-function index (higher = finer spectral detail)" } },
          yaxis: { title: { text: scale === "log" ? "|coefficient| (dotted: σ)" : "coefficient" }, type: scale === "log" ? "log" : "linear", exponentformat: "power" },
        }}
      />
      <p className="note">
        How to read: each point is the weight of one basis function in the mean BP or RP spectrum. The first few coefficients are large and fix the overall
        shape (the spectral energy distribution, hence colour and temperature); higher orders encode progressively narrower structure such as strong lines and molecular bands.
        A coefficient comparable to its uncertainty σ is consistent with noise; the vertical cut is n_relevant_bases, beyond which the pipeline treats the coefficients as
        noise.
      </p>
      {xs && (
        <div className="note">
          xp_summary: BP {fmt(xs.bp_n_transits)} transits ({fmt(xs.bp_n_contaminated_transits)} contaminated, {fmt(xs.bp_n_blended_transits)} blended), χ² {fmt(xs.bp_chi_squared, 4)} · RP {fmt(xs.rp_n_transits)} transits ({fmt(xs.rp_n_contaminated_transits)}{" "}
          contaminated, {fmt(xs.rp_n_blended_transits)} blended), χ² {fmt(xs.rp_chi_squared, 4)}.
        </div>
      )}
    </>
  );
}

/** Resample rows given on different x grids onto one grid spanning them all (step = median spacing). */
function resampleRows(rows: Array<{ x: (number | null)[]; y: (number | null)[] }>): { grid: number[]; rows: (number | null)[][] } {
  const clean = rows.map((r) => {
    const pts: Array<[number, number]> = [];
    r.x.forEach((x, i) => {
      const y = r.y[i];
      if (x != null && y != null && Number.isFinite(x) && Number.isFinite(y)) pts.push([x, y]);
    });
    return pts.sort((a, b) => a[0] - b[0]);
  });
  const steps = clean.flatMap((pts) => pts.slice(1).map((q, i) => q[0] - pts[i][0])).filter((d) => d > 0).sort((a, b) => a - b);
  const all = clean.flat();
  if (!all.length || !steps.length) return { grid: [], rows: [] };
  const step = steps[steps.length >> 1];
  const lo = Math.min(...all.map((q) => q[0]));
  const hi = Math.max(...all.map((q) => q[0]));
  const n = Math.min(2000, Math.floor((hi - lo) / step) + 1);
  const grid = Array.from({ length: n }, (_, i) => lo + i * step);
  const out = clean.map((pts) =>
    grid.map((g) => {
      if (pts.length < 2 || g < pts[0][0] || g > pts[pts.length - 1][0]) return null;
      let j = 1;
      while (j < pts.length - 1 && pts[j][0] < g) j++;
      const [x0, y0] = pts[j - 1];
      const [x1, y1] = pts[j];
      return x1 === x0 ? y0 : y0 + ((y1 - y0) * (g - x0)) / (x1 - x0);
    }),
  );
  return { grid, rows: out };
}

function XpEpochView({ dl }: { dl: Parameters<typeof xpEpoch>[0] }) {
  const p = palette();
  const ep = useMemo(() => xpEpoch(dl), [dl]);
  const [band, setBand] = useAnalysisValue("xpBand", "rp", ["bp", "rp"]);
  const [view, setView] = useAnalysisValue("xpView", "lines", ["lines", "heat"]);
  if (!ep.length) return <div className="empty">Empty product.</div>;
  const use = ep.filter((e) => (band === "bp" ? e.bpFlux.length : e.rpFlux.length));
  const pw = (e: (typeof ep)[number]) => (band === "bp" ? e.bpPw : e.rpPw);
  const fl = (e: (typeof ep)[number]) => (band === "bp" ? e.bpFlux : e.rpFlux);
  const years = use.map((e) => gaiaTimeToJyear(e.t));
  // Each epoch has its own pseudo-wavelength samples, so resample all rows onto one common grid
  // (linear interpolation, gaps outside an epoch's own range) before drawing them as a heatmap.
  const common = resampleRows(use.map((e) => ({ x: pw(e), y: fl(e) })));
  const ymin = Math.min(...years);
  const ymax = Math.max(...years);
  // Same theme-aware sequential ramp as the dynamic-spectrum colour scale: earliest = seq[0], latest = seq[1].
  const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [c0, c1] = [hex(String(p.seq[0][1])), hex(String(p.seq[1][1]))];
  const shade = (y: number) => {
    const f = ymax > ymin ? (y - ymin) / (ymax - ymin) : 0.5;
    const c = c0.map((v, k) => Math.round(v + (c1[k] - v) * f));
    return `rgba(${c[0]},${c[1]},${c[2]},0.8)`;
  };
  const range = band === "bp" ? "BP ≈ 330–680 nm" : "RP ≈ 640–1050 nm";
  // Flag the brightest sample if a single epoch peaks far above the typical epoch peak (a spike).
  const peaks = use.map((e) => {
    let k = -1;
    fl(e).forEach((v, j) => {
      if (v != null && Number.isFinite(v) && (k < 0 || v > (fl(e)[k] as number))) k = j;
    });
    return k;
  });
  const peakVals = peaks.map((k, i) => (k >= 0 ? (fl(use[i])[k] as number) : NaN));
  const medPeak = median(peakVals);
  let spike: { i: number; k: number } | null = null;
  // ...but only if the peak is narrow, i.e. that epoch's median/peak ratio is well below the typical one. A bright phase of a
  // variable star raises the whole spectrum and keeps the ratio, so it is not flagged.
  const ratio = use.map((e, i) => (median(fl(e).filter((v): v is number => v != null)) ?? NaN) / peakVals[i]);
  const medRatio = median(ratio);
  if (use.length >= 5 && medPeak != null && medPeak > 0 && medRatio != null && medRatio > 0) {
    const i = peakVals.reduce((b, v, j) => (v > peakVals[b] ? j : b), 0);
    if (peakVals[i] > 3 * medPeak && peaks[i] >= 0 && ratio[i] < 0.5 * medRatio) spike = { i, k: peaks[i] };
  }
  const spikeText = "single-epoch spike: likely a cosmic ray<br>or a neighbour's light (contamination)";
  // x: the epoch's own pseudo-wavelength (the heatmap rows are resampled onto a common grid, so the same x applies).
  const spikeAnn = (y: number, grid: (number | null)[]) => (spike ? label(grid[spike.k] ?? 0, y, spikeText, { arrow: true, ax: 60, ay: -30, xanchor: "left", size: 9 }) : null);
  const bandNote = corner(`${range}<br>pseudo-wavelength ↦ wavelength is non-linear`, "top-right");
  return (
    <>
      <div className="controls" style={{ marginBottom: 6 }}>
        <Toggle options={[["bp", "BP"], ["rp", "RP"]]} value={band} onChange={(v) => setBand(v as "bp" | "rp")} />
        <Toggle options={[["lines", "Overlay"], ["heat", "Dynamic spectrum"]]} value={view} onChange={setView} />
        <span>
          {use.length} epoch spectra · colour = time: <span className="swatch" style={{ background: String(p.seq[0][1]) }} /> {ymin.toFixed(1)} →{" "}
          <span className="swatch" style={{ background: String(p.seq[1][1]) }} /> {ymax.toFixed(1)}
        </span>
      </div>
      {view === "lines" ? (
        <Plot
          height={360}
          data={use.map((e, i) => ({
            type: "scattergl",
            mode: "lines",
            x: pw(e),
            y: fl(e),
            line: { width: 1, color: shade(years[i]) },
            name: gaiaTimeToDate(e.t),
            hovertemplate: `${gaiaTimeToDate(e.t)}<br>pw %{x:.2f}: %{y:.4g} e⁻/s<extra></extra>`,
            showlegend: false,
          }))}
          layout={{ ...ann(bandNote, spike && spikeAnn(peakVals[spike.i], pw(use[spike.i]))), xaxis: { title: { text: `${band.toUpperCase()} pseudo-wavelength [samples]` } }, yaxis: { title: { text: "flux [e⁻/s]" } } }}
        />
      ) : (
        <Plot
          height={Math.min(560, 160 + use.length * 4)}
          data={[
            {
              type: "heatmap",
              x: common.grid,
              y: years,
              z: common.rows,
              colorscale: [
                [0, "#0e3d7e"],
                [0.5, "#519ced"],
                [1, "#cce3fd"],
              ],
              colorbar: { title: { text: "e⁻/s" }, thickness: 10 },
              hovertemplate: "%{y:.3f}<br>pw %{x:.2f}: %{z:.4g}<extra></extra>",
            },
          ]}
          layout={{ ...ann(spike && spikeAnn(years[spike.i], pw(use[spike.i]))), xaxis: { title: { text: `${band.toUpperCase()} pseudo-wavelength (${range})` } }, yaxis: { title: { text: "epoch [yr]" } } }}
        />
      )}
      <div className="note">Epoch XP spectra are not flux- or wavelength-calibrated; pseudo-wavelength runs along the dispersion direction.</div>
      <p className="note">
        How to read: {view === "lines" ? "each line is one transit, shaded from earliest to latest (swatches above). " : "each row is one transit at its epoch; brighter colour = more flux (e⁻/s). "}
        The overall level and shape changing smoothly with time is real variability (as in long-period variables); a narrow spike or bump in a single epoch is almost always a cosmic
        ray or light from a neighbouring source falling in the window (contamination). BP and RP overlap around 640–680 nm.
      </p>
    </>
  );
}

const C_KMS = 299792.458;

function CaTriplet({ spec, rv, vbroad }: { spec: ReturnType<typeof rvsMean>; rv: number | null; vbroad: number | null }) {
  const p = palette();
  if (!spec) return <div className="empty">Empty product.</div>;
  // Velocity of the Paschen line next to each Ca II line (Pa 16, 15, 13), relative to that Ca II line.
  const paOffsets = [
    [CA_II[0], PASCHEN[1][0]],
    [CA_II[1], PASCHEN[2][0]],
    [CA_II[2], PASCHEN[4][0]],
  ].map(([ca, pa]) => ((pa - ca) / ca) * C_KMS);
  const caAnn = ann(
    vbroad != null && vbroad > 0 && band("x", -vbroad, vbroad, undefined, { opacity: 0.1 }),
    vline(0, vbroad != null && vbroad > 0 ? `v = 0 (shaded ± v_broad = ${fmt(vbroad, 3)} km/s)` : "v = 0 (line rest wavelength)", { dash: "dot" }),
    hline(1, "continuum", { at: "right", yanchor: "bottom" }),
    {
      shapes: paOffsets.map((v) => ({ type: "line", xref: "x", yref: "y domain", x0: v, x1: v, y0: 0, y1: 0.05, line: { color: p.text2, width: 1 } })),
      annotations: [{ xref: "x", yref: "y domain", x: Math.max(...paOffsets), y: 0.05, xanchor: "left", yanchor: "bottom", text: "neighbouring Paschen lines (hot stars)", showarrow: false, font: { size: 9, color: p.text2 } }],
    },
    corner(
      rv != null ? `rest frame: the star's RV (${rv.toFixed(1)} km/s)<br>is already removed, so cores sit at v = 0` : "rest frame: cores should sit at v = 0",
      "bottom-left",
    ),
  );
  const lines: Array<[number, string, string, string]> = [
    [850.035, "Ca II 850.0", p.s[0], "solid"],
    [854.444, "Ca II 854.4", p.s[1], "dash"],
    [866.452, "Ca II 866.5", p.s[2], "dot"],
  ];
  const vmax = 600;
  return (
    <>
      <Plot
        height={340}
        data={lines.map(([l0, name, color, dash]) => {
          const v: number[] = [];
          const f: number[] = [];
          spec.wl.forEach((w, i) => {
            const vel = ((w - l0) / l0) * C_KMS;
            const y = spec.flux[i];
            if (Math.abs(vel) <= vmax && y != null && Number.isFinite(y)) {
              v.push(vel);
              f.push(y);
            }
          });
          return { type: "scatter", mode: "lines", x: v, y: f, name, line: { color, width: 1.6, dash }, hovertemplate: `${name}: %{x:.0f} km/s, %{y:.3f}<extra></extra>` };
        })}
        layout={{ ...caAnn, xaxis: { title: { text: "velocity relative to line centre [km/s] (← blueshift · redshift →)" }, range: [-vmax, vmax] }, yaxis: { title: { text: "normalised flux" } }, legend: { y: -0.25, yanchor: "top" } }}
      />
      <div className="note">
        How to read: if the three profiles overlap, the lines share one velocity and one shape. Differences in depth are expected (854.2 and 866.2 nm are intrinsically stronger than
        849.8 nm); broad Lorentzian wings come from pressure broadening (high gravity, dwarfs), a wide rounded core from fast rotation. Neighbouring lines (e.g. the Paschen lines marked at the bottom, strong
        only in hot stars) can enter the wings at large velocity offsets.
      </div>
    </>
  );
}

function RvsTransits({ rows }: { rows: Row[] }) {
  const p = palette();
  const pts = useMemo(() => {
    const out: Array<{ t: number; ccd: number; valid: boolean; used: boolean; reason: number | null; transit: string }> = [];
    for (const r of rows) {
      const times = Array.isArray(r.ccd_obs_times) ? (r.ccd_obs_times as unknown[]) : [];
      const valid = Array.isArray(r.is_ccd_valid) ? (r.is_ccd_valid as unknown[]) : [];
      const used = Array.isArray(r.ccd_used_in_combine) ? (r.ccd_used_in_combine as unknown[]) : [];
      const reason = Array.isArray(r.ccd_invalid_reason) ? (r.ccd_invalid_reason as unknown[]) : [];
      times.forEach((tt, i) => {
        const ns = num(tt);
        if (ns == null) return;
        out.push({
          t: gaiaTimeToJyear(obmtNsToGaiaTime(ns)),
          ccd: i + 1,
          valid: valid[i] === true || valid[i] === "true" || valid[i] === 1,
          used: used[i] === true || used[i] === "true" || used[i] === 1,
          reason: num(reason[i]),
          transit: String(r.transit_id),
        });
      });
    }
    return out;
  }, [rows]);
  if (!rows.length) return <div className="empty">No RVS transits are listed for this source.</div>;
  const groups = [
    { name: "used in mean spectrum", f: (q: (typeof pts)[number]) => q.used, color: p.s[0], symbol: "circle" },
    { name: "valid, not combined", f: (q: (typeof pts)[number]) => q.valid && !q.used, color: p.s[3], symbol: "diamond" },
    { name: "invalid", f: (q: (typeof pts)[number]) => !q.valid && !q.used, color: p.muted, symbol: "x" },
  ];
  const nT = rows.length;
  const nUsed = new Set(pts.filter((q) => q.used).map((q) => q.transit)).size;
  const reasons = new Map<number, number>();
  pts.filter((q) => !q.valid && q.reason != null).forEach((q) => reasons.set(q.reason!, (reasons.get(q.reason!) ?? 0) + 1));
  return (
    <>
      <Plot
        height={300}
        data={groups.map((g) => {
          const sel = pts.filter(g.f);
          return {
            type: "scatter",
            mode: "markers",
            x: sel.map((q) => q.t),
            y: sel.map((q) => q.ccd),
            name: `${g.name} (${sel.length})`,
            marker: { size: 7, color: g.color, symbol: g.symbol },
            text: sel.map((q) => `transit ${q.transit}${q.reason != null && !q.valid ? ` · invalid reason ${q.reason}` : ""}`),
            hovertemplate: "%{x:.3f} · CCD %{y}<br>%{text}<extra></extra>",
          };
        })}
        layout={{
          // Mission intervals (Julian years): DR3 data 2014-07-25 → 2017-05-28, DR4 data 2014-07-25 → 2020-01-20.
          ...ann(
            band("x", 2014.561, 2020.051, undefined, { opacity: 0.04 }),
            vline(2014.561, "DR3/DR4 data start", { at: "top" }),
            vline(2017.403, "DR3 data end", { at: "top" }),
            vline(2020.051, "DR4 data end", { at: "top", xanchor: "right" }),
          ),
          margin: { t: 22 },
          xaxis: { title: { text: "epoch [Julian year] (CCD observation times)" } },
          yaxis: { title: { text: "RVS CCD in transit" }, tickvals: [1, 2, 3], ticktext: ["1st", "2nd", "3rd"], range: [0.5, 3.75] },
          legend: { y: -0.3, yanchor: "top" },
        }}
      />
      <div className="note">
        How to read: each column of up to three symbols is one transit, i.e. the star crossing the three RVS CCDs in a row; filled circles are CCD spectra that entered the mean
        spectrum, diamonds were valid but left out of it, and crosses were rejected by the pipeline. Gaps of weeks to months come from the scanning law, which revisits each sky position in bursts.{" "}
        {nT} transits, {nUsed} contributing to the mean spectrum.
        {reasons.size > 0 && ` Invalid-CCD reason codes: ${[...reasons.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} (×${n})`).join(", ")} (see the DR4 data model for their meaning).`}
      </div>
    </>
  );
}
