"use client";

import { useMemo } from "react";
import VisitInspector from "./VisitInspector";
import { PeriodReliability } from "../PeriodReliability";
import { TransitEvidence } from "../TransitEvidence";
import { useAnalysisValue } from "@/lib/client/analysisView";
import type { SourceData } from "@/lib/client/useSourceData";
import { epochPhotometry, type EpochPhot } from "@/lib/products";
import { fmt, fourierFit, freqGrid, gaiaTimeToDate, gaiaTimeToJyear, lombScargle, num, withUnit } from "@/lib/astro";
import { Card, Gate, KV, RecordTable, Toggle } from "../ui";
import Plot, { palette } from "../Plot";
import { ann, band as shade, hexA, hline, span, vline, type AnnParts } from "../annot";
import type { Row } from "@/lib/types";
import { useBackground, type VariBg } from "@/lib/client/background";

type Band = "G" | "BP" | "RP";
const BANDS: Band[] = ["G", "BP", "RP"];
const SYMBOL: Record<Band, string> = { G: "circle", BP: "square", RP: "diamond" };

/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Plotly places annotations on a log axis at log10(value) but shapes at the data value, and the shared
 * helpers pass the same number to both. Convert the annotation coordinates on the given log axes.
 */
function onLog(parts: AnnParts, axes: { x?: boolean; y?: boolean }): AnnParts {
  const L = (v: unknown) => (typeof v === "number" && v > 0 ? Math.log10(v) : v);
  return {
    shapes: parts.shapes,
    annotations: parts.annotations?.map((a: any) => {
      const o = { ...a };
      if (axes.x && /^x\d*$/.test(o.xref ?? "x")) {
        o.x = L(o.x);
        if (o.axref && o.axref === o.xref) o.ax = L(o.ax);
      }
      if (axes.y && /^y\d*$/.test(o.yref ?? "y")) {
        o.y = L(o.y);
        if (o.ayref && o.ayref === o.yref) o.ay = L(o.ay);
      }
      return o;
    }),
  };
}

/** One line of explanatory text in the top margin of a plot (keeps keys off the data). */
function topKey(text: string, o: { x?: number; xanchor?: "left" | "right" } = {}): AnnParts {
  const p = palette();
  return { annotations: [{ xref: "paper", yref: "paper", x: o.x ?? 0, y: 1, xanchor: o.xanchor ?? "left", yanchor: "bottom", yshift: 4, text, showarrow: false, align: o.xanchor ?? "left", font: { size: 10, color: p.text2 } }] };
}

/** Peak-to-peak bracket in the right margin (paper x > 1) so it never sits on the data. */
function sideBracket(lo: number, hi: number, text: string, yref = "y"): AnnParts {
  return span(1.015, lo, hi, text, { xref: "paper", yref, tick: 0.005, size: 10 });
}

const fmtNum = (v: number) => (v >= 100 ? v.toFixed(0) : v.toPrecision(4));
const finite = (a: number[]) => a.filter((v) => Number.isFinite(v));
const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;

/** Candidate periods (days) from every DR4 table that publishes one. */
export function catalogPeriods(d: SourceData): Array<{ label: string; period: number }> {
  const out: Array<{ label: string; period: number }> = [];
  const add = (label: string, p: number | null | undefined) => {
    if (p != null && Number.isFinite(p) && p > 0) out.push({ label, period: p });
  };
  const freq = (v: unknown) => {
    const f = Array.isArray(v) ? num(v[0]) : num(v);
    return f && f > 0 ? 1 / f : null;
  };
  const lpv = d.row("vari_long_period_variable");
  if (lpv) add("LPV model (vari_long_period_variable)", freq(lpv.model_phot_frequency));
  const rr = d.row("vari_rrlyrae");
  if (rr) {
    add("RR Lyrae fundamental (pf)", num(rr.pf));
    add("RR Lyrae first overtone (p1_o)", num(rr.p1_o));
  }
  const ce = d.row("vari_cepheid");
  if (ce) {
    add("Cepheid fundamental (pf)", num(ce.pf));
    add("Cepheid first overtone (p1_o)", num(ce.p1_o));
  }
  const eb = d.row("vari_eclipsing_binary");
  if (eb) add("Eclipsing binary (1/frequency)", freq(eb.frequency));
  const rot = d.row("vari_rotation_modulation");
  if (rot) add("Rotation (best_rotation_period)", num(rot.best_rotation_period));
  const cc = d.row("vari_compact_companion");
  if (cc) add("Compact companion (period)", num(cc.period));
  const pt = d.row("vari_planetary_transit");
  if (pt) add("Planetary transit (transit_period)", num(pt.transit_period));
  const st = d.row("vari_short_timescale");
  if (st) add("Short timescale (1/frequency)", freq(st.frequency));
  const pms = d.row("vari_pms_oscillator");
  if (pms) add("PMS oscillator (1/f₁)", freq(pms.pms_frequencies_g));
  for (const o of d.rows("nss_two_body_orbit")) add(`NSS orbit ${o.solution_type}`, num(o.period));
  return out;
}

export default function Photometry({ d }: { d: SourceData }) {
  const gs = d.row("gaia_source");
  const vs = d.row("vari_summary");
  return (
    <div className="grid">
      <Card title="Light curves" hint="Field-of-view transit photometry from DataLink EPOCH_PHOTOMETRY, one panel per band (G, BP, RP) on a shared time axis. Switch to the periodogram to search for a period and fold the light curve, or to colour–magnitude to see how the colour changes with brightness." className="span-12">
        <Gate st={d.datalink["EPOCH_PHOTOMETRY"]} label="epoch photometry" onRetry={() => d.loadDatalink("EPOCH_PHOTOMETRY")} absent="No epoch photometry is published for this source.">
          {(dl) => <LightCurves d={d} ep={epochPhotometry(dl)} />}
        </Gate>
      </Card>

      <Card title="Mean photometry" hint="Catalogue values from gaia_source: magnitudes of the mean G, BP and RP fluxes (Vega system); BP − RP is the colour (larger = redder)." className="span-4">
        {gs ? (
          <KV
            items={[
              ["G", `${fmt(gs.phot_g_mean_mag, 6)} mag (${fmt(gs.phot_g_n_obs)} obs)`],
              ["BP", `${fmt(gs.phot_bp_mean_mag, 6)} mag (${fmt(gs.phot_bp_n_obs)} obs)`],
              ["RP", `${fmt(gs.phot_rp_mean_mag, 6)} mag (${fmt(gs.phot_rp_n_obs)} obs)`],
              ["BP − RP", fmt(gs.bp_rp, 5)],
              ["G flux", `${fmt(gs.phot_g_mean_flux, 6)} ± ${fmt(gs.phot_g_mean_flux_error, 3)} e⁻/s`],
              ["external G_RVS", fmt(gs.external_apparent_grvs, 5)],
              ["phot_proc_flag", fmt(gs.phot_proc_flag)],
              ["variable flag", `${gs.phot_variable_flag ?? "—"} (score ${fmt(gs.phot_variable_score, 3)})`],
            ]}
          />
        ) : (
          <div className="empty">—</div>
        )}
      </Card>

      <Card title="Synthetic photometry (GSPC)" hint="Spectral energy distribution from synthetic fluxes in standard Johnson–Kron–Cousins, SDSS and HST passbands, computed from the Gaia BP/RP spectrum (synthetic_photometry_gspc)." className="span-8">
        {d.row("synthetic_photometry_gspc") ? (
          <Sed row={d.row("synthetic_photometry_gspc")!} />
        ) : (
          <Gate st={d.tables["synthetic_photometry_gspc"]} label="synthetic_photometry_gspc" absent="Not in the Gaia Synthetic Photometry Catalogue." children={() => <div className="empty">Not in GSPC.</div>} />
        )}
      </Card>

      {vs && (
        <Card title="Variability statistics" hint="Per-band summary statistics of the epoch photometry from vari_summary (magnitudes; G is the per-field-of-view G series, G RVS the RVS-band series)." className="span-6">
          <VariStats vs={vs} />
        </Card>
      )}

      {d.rows("vari_classifier_result").length > 0 && (
        <Card title="Variability classification" hint="Supervised classifier probabilities (vari_classifier_result), top classes per classifier; class labels are the DR4 classifier's own abbreviations (e.g. LPV long-period variable, RR RR Lyrae, CEP Cepheid, YSO young stellar object)." className="span-6">
          <ClassifierBars rows={d.rows("vari_classifier_result")} />
        </Card>
      )}

      {sourcePeriodAmp(d) && (
        <Card title="Period–amplitude diagram" hint="This source among DR4 RR Lyrae (fundamental-mode period pf, so RRc stars are not shown), Cepheids and long-period variables (random subsets of the vari_* tables). Amplitude is peak-to-peak in G. Each class of pulsator occupies its own region, so the position of the star suggests which class its variability resembles." className="span-12">
          <PeriodAmplitude src={sourcePeriodAmp(d)!} />
        </Card>
      )}

      {VARI_TABLES.filter((t) => d.table(t)?.rows.length).map((t) => (
        <Card key={t} title={t} hint="Full row; filter with the search box in “All tables”." className="span-12">
          <RecordTable table={d.table(t)!} />
        </Card>
      ))}
    </div>
  );
}

const VARI_TABLES = [
  "vari_long_period_variable",
  "vari_rrlyrae",
  "vari_cepheid",
  "vari_eclipsing_binary",
  "vari_rotation_modulation",
  "vari_short_timescale",
  "vari_planetary_transit",
  "vari_flaring_star",
  "vari_yso",
  "vari_agn",
  "vari_microlensing",
  "vari_compact_companion",
  "vari_pms_oscillator",
];

function LightCurves({ d, ep }: { d: SourceData; ep: EpochPhot | null }) {
  const p = palette();
  const color: Record<Band, string> = { G: p.g, BP: p.bp, RP: p.rp };
  const [rejected, setRejected] = useAnalysisValue("rejected", "0", ["0", "1"]);
  const showRej = rejected === "1";
  const [unit, setUnit] = useAnalysisValue("unit", "mag", ["mag", "flux"]);
  const [view, setView] = useAnalysisValue("light", "time", ["time", "fold", "cmd"]);
  const [visit, setVisit] = useAnalysisValue("transit", "", (v) => /^\d{1,19}$/.test(v));
  const periods = catalogPeriods(d);

  if (!ep || !BANDS.some((b) => ep[b].t.length)) return <div className="empty">The epoch photometry product contained no measurements.</div>;

  const traces: Record<string, unknown>[] = [];
  BANDS.forEach((b, i) => {
    const s = ep[b];
    const idx = s.t.map((_, k) => k).filter((k) => showRej || !s.rejected[k]);
    const y = idx.map((k) => (unit === "mag" ? s.mag[k] : s.flux[k]));
    const err = idx.map((k) => (unit === "mag" ? s.magErr[k] : s.fluxErr[k]));
    traces.push({
      type: "scattergl",
      mode: "markers",
      x: idx.map((k) => gaiaTimeToJyear(s.t[k])),
      y,
      customdata: idx.map((k) => s.transit[k]),
      error_y: { type: "data", array: err, color: p.grid, thickness: 1, width: 0 },
      marker: { size: 5, color: idx.map((k) => (s.rejected[k] ? p.text2 : color[b])), symbol: SYMBOL[b] },
      name: b,
      xaxis: "x",
      yaxis: i === 0 ? "y" : `y${i + 1}`,
      text: idx.map((k) => `${gaiaTimeToDate(s.t[k])}<br>BJD−2455197.5 = ${s.t[k].toFixed(5)}${s.rejected[k] ? "<br>rejected" : ""}`),
      hovertemplate: `${b} %{y:.4f}<br>%{text}<extra></extra>`,
    });
  });
  const counts = BANDS.map((b) => `${b}: ${ep[b].t.length}`).join(" · ");
  const yTitle = (b: Band) => (unit === "mag" ? `${b} [mag]` : `${b} flux [e⁻/s]`);

  // Per-band mean and peak-to-peak range of the accepted (non-rejected) points in the plotted unit.
  const fmtV = (v: number) => {
    if (unit === "mag") return v.toFixed(3);
    const a = Math.abs(v);
    return a >= 1e6 ? `${(v / 1e6).toFixed(3)}M` : a >= 1e3 ? `${(v / 1e3).toFixed(1)}k` : v.toFixed(1);
  };
  const nRej = BANDS.reduce((n, b) => n + ep[b].rejected.filter(Boolean).length, 0);
  const nSel = num(d.row("vari_summary")?.num_selected_g_fov);
  const marks = ann(
    ...BANDS.map((b, i) => {
      const s = ep[b];
      const v = finite(s.t.map((_, k) => (s.rejected[k] ? NaN : unit === "mag" ? s.mag[k] : s.flux[k])));
      if (v.length < 2) return null;
      const yref = i === 0 ? "y" : `y${i + 1}`;
      const lo = Math.min(...v);
      const hi = Math.max(...v);
      const unitTxt = unit === "mag" ? "mag" : "e⁻/s";
      return ann(hline(mean(v), undefined, { xref: "x", yref }), sideBracket(lo, hi, `mean ${fmtV(mean(v))}<br>p-p ${fmtV(hi - lo)}<br>${unitTxt}`, yref));
    }),
    topKey(
      `${unit === "mag" ? "↑ brighter (magnitude axes run downward)" : "↑ brighter (more flux)"} · dotted line: mean of accepted points · bracket at right: peak-to-peak range (max − min)`,
    ),
  );

  return (
    <>
      <div className="controls" style={{ marginBottom: 6 }}>
        <Toggle options={[["time", "Time series"], ["fold", "Periodogram & folding"], ["cmd", "Colour–magnitude"]]} value={view} onChange={setView} />
        {view === "time" && (
          <>
            <Toggle options={[["mag", "Magnitude"], ["flux", "Flux"]]} value={unit} onChange={setUnit} />
            <label>
              <input type="checkbox" checked={showRej} onChange={(e) => setRejected(e.target.checked ? "1" : "0")} /> show rejected
            </label>
          </>
        )}
        <span>{counts}</span>
      </div>
      {view === "time" && (
        <Plot
          height={560}
          onClick={ev => setVisit(String(ev.points?.[0]?.customdata ?? ""))}
          data={traces}
          layout={{
            grid: { rows: 3, columns: 1, pattern: "coupled", roworder: "top to bottom" },
            showlegend: false,
            xaxis: { title: { text: "epoch [Julian year]" } },
            yaxis: { title: { text: yTitle("G") }, autorange: unit === "mag" ? "reversed" : true },
            yaxis2: { title: { text: yTitle("BP") }, autorange: unit === "mag" ? "reversed" : true },
            yaxis3: { title: { text: yTitle("RP") }, autorange: unit === "mag" ? "reversed" : true },
            hovermode: "closest",
            margin: { t: 30, r: 92 },
            ...marks,
          }}
        />
      )}
      {view === "time" && (
        <p className="note">
          Each point is one field-of-view transit; bars are 1σ uncertainties. The mean and the max − min range at the right use accepted points only.{" "}
          {nRej === 0
            ? `No rejection flag is recognised in this product, so all transits are treated as accepted${nSel != null && ep.G.t.length ? ` (the variability pipeline, vari_summary, selected ${nSel} of the ${ep.G.t.length} G transits)` : ""}.`
            : showRej
              ? `Grey points are the ${nRej} transits rejected by the Gaia photometric or variability processing (outliers, crowding, calibration problems); they are excluded from the mean and range.`
              : `${nRej} transits rejected by the Gaia photometric or variability processing are hidden; tick “show rejected” to see them in grey.`}
        </p>
      )}
      {view === "time" && d.rows("vari_planetary_transit").map((row,i)=><TransitEvidence key={i} row={row} series={ep.G} choose={setVisit} />)}
      {view === "time" && <VisitInspector d={d} ep={ep} visit={visit} select={setVisit} />}
      {view === "fold" && <FoldView ep={ep} periods={periods} d={d} />}
      {view === "cmd" && <ColourEvolution ep={ep} />}
    </>
  );
}

function FoldView({ ep, periods, d }: { ep: EpochPhot; periods: Array<{ label: string; period: number }>; d: SourceData }) {
  const p = palette();
  const color: Record<Band, string> = { G: p.g, BP: p.bp, RP: p.rp };
  const [selectedBand, setBand] = useAnalysisValue("band", "G", BANDS);
  const band = selectedBand as Band;
  const [freq, setFreq] = useAnalysisValue("fmax", "2", (v) => Number(v) >= 0.05 && Number(v) <= 50);
  const fmax = Number(freq);
  const [harmonics, setHarmonics] = useAnalysisValue("harmonics", "3", (v) => /^[1-8]$/.test(v));
  const nh = Number(harmonics);
  const [manual, setManual] = useAnalysisValue("period", "", (v) => /^[+\d.eE-]{0,32}$/.test(v));

  const s = ep[band];
  const { t, y, dy } = useMemo(() => {
    const sel = s.t.map((_, k) => k).filter((k) => !s.rejected[k] && Number.isFinite(s.mag[k]));
    return {
      t: sel.map((k) => s.t[k]),
      y: sel.map((k) => s.mag[k]),
      dy: sel.map((k) => (Number.isFinite(s.magErr[k]) ? s.magErr[k] : null)),
    };
  }, [s]);

  const pg = useMemo(() => {
    if (t.length < 10 || Math.max(...t) <= Math.min(...t)) return null;
    const freqs = freqGrid(t, 1 / (2 * (Math.max(...t) - Math.min(...t))), fmax, 8, 30000);
    const power = lombScargle(t, y, dy, freqs);
    let best = 0;
    power.forEach((v, i) => v > power[best] && (best = i));
    // Refine the peak on a 100× finer local grid so the quoted period is not limited by the coarse step.
    const df = freqs.length > 1 ? freqs[1] - freqs[0] : 0;
    const fine = Array.from({ length: 201 }, (_, i) => freqs[best] + ((i - 100) / 100) * df).filter((f) => f > 0);
    const fp = lombScargle(t, y, dy, fine);
    let fb = 0;
    fp.forEach((v, i) => v > fp[fb] && (fb = i));
    return { freqs, power, best: fp[fb] >= power[best] ? fine[fb] : freqs[best] };
  }, [t, y, dy, fmax]);

  const options = [...(pg ? [{ label: "Periodogram peak", period: 1 / pg.best }] : []), ...periods];
  const [choice, setChoice] = useAnalysisValue("periodSource", "Periodogram peak");
  const selected = options.find((o) => o.label === choice) ?? options[0];
  const override = num(manual);
  const period = override != null && override > 0 && Number.isFinite(1 / override) ? override : selected?.period;

  const folded = useMemo(() => {
    if (!period) return null;
    const t0 = Math.min(...t);
    const fit = fourierFit(t, y, dy, 1 / period, nh);
    const ph = t.map((ti) => (((ti - t0) / period) % 1 + 1) % 1);
    const mx = Array.from({ length: 201 }, (_, i) => i / 200);
    const my = fit ? mx.map((x) => fit.evalAt(t0 + x * period)) : [];
    return { ph, mx, my, fit };
  }, [t, y, dy, period, nh]);

  const bandControl = <label>Band <select value={band} onChange={(e) => setBand(e.target.value)}>
    {BANDS.map((b) => <option key={b}>{b}</option>)}
  </select></label>;
  if (!pg) return <><div className="controls">{bandControl}</div><div className="empty">Too few {band} points for a periodogram.</div></>;
  const pgMarks = periodogramMarks(pg.freqs, pg.best);
  const t0 = Math.min(...t);
  const fitMy = folded?.fit ? folded.my : [];
  const foldMarks = (() => {
    if (!folded?.fit || fitMy.length < 2) return ann();
    const lo = Math.min(...fitMy);
    const hi = Math.max(...fitMy);
    const iMax = fitMy.indexOf(lo); // smallest magnitude = maximum light
    const phMax = folded.mx[iMax];
    return ann(
      shade("x", 1, 2),
      hline(folded.fit.beta[0], undefined, {}),
      sideBracket(lo, hi, `fit mean<br>${folded.fit.beta[0].toFixed(3)}<br>p-p ${(hi - lo).toFixed(3)}<br>mag`),
      { annotations: [{ x: phMax, y: lo, xref: "x", yref: "y", text: `max light φ=${phMax.toFixed(2)}`, showarrow: true, ax: 0, ay: -26, arrowhead: 2, arrowsize: 0.8, arrowwidth: 1, arrowcolor: p.text2, font: { size: 10, color: p.text2 }, bgcolor: "rgba(0,0,0,0)" }] },
    );
  })();
  return (
    <div className="grid">
      <div className="span-12 controls">
        {bandControl}
        <label>
          f<sub>max</sub> [1/d]
          <input type="number" min={0.05} max={50} step={0.5} value={fmax} onChange={(e) => setFreq(String(Math.min(50, Math.max(0.05, Number(e.target.value) || 2))))} style={{ width: 70 }} />
        </label>
        <label>
          Period
          <select value={selected?.label ?? choice} onChange={(e) => { setChoice(e.target.value); setManual(""); }}>
            {options.map((o) => (
              <option key={o.label} value={o.label}>
                {o.label}: {o.period.toPrecision(6)} d
              </option>
            ))}
          </select>
        </label>
        <label>
          or enter [d]
          <input type="text" value={manual} placeholder="e.g. 0.5668" onChange={(e) => setManual(e.target.value)} style={{ width: 90 }} />
        </label>
        <label>
          Harmonics
          <input type="number" min={1} max={8} value={nh} onChange={(e) => setHarmonics(String(Math.min(8, Math.max(1, Math.round(Number(e.target.value)) || 1))))} style={{ width: 50 }} />
        </label>
      </div>
      <div className="span-6">
        <Plot
          height={340}
          data={[
            { type: "scattergl", mode: "lines", x: pg.freqs, y: pg.power, line: { color: color[band], width: 1.2 }, name: "GLS power", hovertemplate: "f=%{x:.5f} d⁻¹ (P=%{customdata:.5g} d)<br>power %{y:.3f}<extra></extra>", customdata: pg.freqs.map((f) => 1 / f) },
            ...periods
              .filter((o) => 1 / o.period < fmax)
              .map((o, i) => ({
                type: "scatter",
                mode: "lines",
                x: [1 / o.period, 1 / o.period],
                y: [0, 1],
                line: { color: p.s[(i + 1) % 8], width: 1 },
                name: o.label,
                hovertemplate: `${o.label}: P=${o.period.toPrecision(6)} d<extra></extra>`,
              })),
          ]}
          layout={{
            xaxis: { title: { text: "frequency [1/day] (log) · ← longer periods" }, type: "log" },
            yaxis: { title: { text: "normalised GLS power" }, range: [0, 1.32], tickvals: [0, 0.2, 0.4, 0.6, 0.8, 1] },
            legend: { y: -0.3, yanchor: "top" },
            ...pgMarks.parts,
          }}
        />
        <div className="note">
          Generalised Lomb–Scargle on {t.length} {band} points. Highest peak: f = {pg.best.toFixed(6)} d⁻¹, P = {(1 / pg.best).toPrecision(6)} d. Power (0–1) is the fraction of the variance explained by a sinusoid at
          that frequency. Dotted lines mark the highest peak, its harmonics (2f, 3f) and sub-harmonic (f/2, the true period of e.g. eclipsing binaries) and the aliases f ± 1/62.97 d⁻¹ produced by the 63-day
          precession of Gaia&apos;s spin axis{pgMarks.spinShown ? "; the 4 d⁻¹ line is the 6-hour spin period of the satellite" : ""}. Peaks at those positions can be artefacts of the scanning law rather than real periods.
          {pgMarks.dropped > 0 ? ` ${pgMarks.dropped} overlapping line label${pgMarks.dropped > 1 ? "s are" : " is"} omitted (hover the plot to read positions).` : ""} No false-alarm probability is computed here. Coloured vertical lines are catalogue periods from
          the DR4 tables (legend).
        </div>
      </div>
      <div className="span-6">
        {folded && (
          <>
            <Plot
              foldRecipe={period ? {id:d.sourceId,band,period,harmonics:nh,photometry:ep} : undefined}
              height={340}
              data={[
                ...[0, 1].map((off) => ({
                  type: "scattergl",
                  mode: "markers",
                  x: folded.ph.map((x) => x + off),
                  y,
                  marker: { size: 5, color: color[band], symbol: SYMBOL[band], opacity: off ? 0.45 : 0.9 },
                  name: off ? `${band} (repeated)` : band,
                  showlegend: !off,
                  hovertemplate: "phase %{x:.3f}<br>%{y:.4f} mag<extra></extra>",
                })),
                ...(folded.fit
                  ? [
                      {
                        type: "scatter",
                        mode: "lines",
                        x: [...folded.mx, ...folded.mx.map((x) => x + 1)],
                        y: [...folded.my, ...folded.my],
                        line: { color: p.text, width: 2 },
                        name: `${nh}-harmonic fit`,
                        hoverinfo: "skip",
                      },
                    ]
                  : []),
              ]}
              layout={{
                showlegend: false,
                margin: { t: 30, r: 84 },
                xaxis: { title: { text: `phase (P = ${period?.toPrecision(7)} d; φ = 0 at the first epoch)` }, range: [0, 2] },
                yaxis: { title: { text: `${band} [mag] · ↑ brighter` }, autorange: "reversed" },
                ...ann(foldMarks, topKey(`points: accepted ${band} transits (paler, shaded: same points one cycle later)${folded.fit ? ` · line: ${nh}-harmonic Fourier fit` : ""}`)),
              }}
            />
            <div className="note">
              Phase = fractional number of cycles since the first accepted {band} epoch (BJD − 2455197.5 = {t0.toFixed(4)}), so φ = 0 is not maximum light. Two cycles are shown so features near φ = 0/1 are not
              split.
              {folded.fit
                ? ` The curve is a least-squares Fourier series with ${nh} harmonics computed by this tool at the selected period (not a Gaia model): residual RMS ${folded.fit.rms.toFixed(4)} mag, peak-to-peak ${(Math.max(...folded.my) - Math.min(...folded.my)).toFixed(3)} mag. A wrong period scatters the points instead of tracing one curve.`
                : " The Fourier fit failed at this period."}
            </div>
          </>
        )}
      </div>
      {period && <PeriodReliability times={t} mags={y} freqs={pg.freqs} power={pg.power} best={pg.best}
        period={period} series={s} astrometry={d.dl("EPOCH_ASTROMETRY")} band={band} />}
    </div>
  );
}

/** Gaia's spin-axis precession period (d) and spin period (6 h) leave aliases in Gaia periodograms. */
const GAIA_PRECESSION_D = 62.97;
const GAIA_SPIN_FREQ = 4; // 1 / 6 h in d⁻¹

/**
 * Dotted reference lines for a log-frequency periodogram: the best peak, its harmonics and the
 * scanning-law frequencies, with labels placed in the headroom above power 1 (y-range is [0, 1.32]),
 * in up to three rows; labels that would overlap are dropped (the line stays).
 */
function periodogramMarks(freqs: number[], fBest: number) {
  const p = palette();
  const fmin = freqs[0];
  const fmax = freqs[freqs.length - 1];
  const lmin = Math.log10(fmin);
  const span = Math.log10(fmax) - lmin || 1;
  const fp = 1 / GAIA_PRECESSION_D;
  const fmtP = (f: number) => {
    const P = 1 / f;
    return P >= 100 ? P.toFixed(0) : P >= 1 ? P.toPrecision(4) : P.toPrecision(3);
  };
  type Cand = { f: number; text: string; width: number; dash: "dot" | "dash"; strong?: boolean };
  const all: Cand[] = [
    { f: fBest, text: `highest peak: P = ${fmtP(fBest)} d`, width: 1.2, dash: "dot", strong: true },
    { f: 2 * fBest, text: "2f", width: 1, dash: "dot" },
    { f: fBest / 2, text: "f/2", width: 1, dash: "dot" },
    { f: 3 * fBest, text: "3f", width: 1, dash: "dot" },
    { f: fBest + fp, text: "f + 1/63 d", width: 1, dash: "dot" },
    { f: fBest - fp, text: "f − 1/63 d", width: 1, dash: "dot" },
    { f: fp, text: "63 d precession", width: 1, dash: "dash" },
    { f: GAIA_SPIN_FREQ, text: "6 h spin", width: 1, dash: "dash" },
  ];
  const cands = all.filter((c) => c.f > fmin && c.f < fmax);
  const rows = [0.99, 0.915, 0.84];
  const placed: Array<Array<[number, number]>> = rows.map(() => []);
  const plotPx = 520; // approximate plot width; only used to estimate label extents
  const shapes: any[] = [];
  const annotations: any[] = [];
  let dropped = 0;
  for (const c of cands) {
    shapes.push(...(vline(c.f, undefined, { dash: c.dash, width: c.width }).shapes ?? []).map((sh) => ({ ...sh, layer: "below" })));
    const fx = (Math.log10(c.f) - lmin) / span;
    const w = (c.text.length * 5.6 + 8) / plotPx;
    const anchor = fx < w / 2 ? "left" : fx > 1 - w / 2 ? "right" : "center";
    const x0 = anchor === "left" ? fx : anchor === "right" ? fx - w : fx - w / 2;
    const r = rows.findIndex((_, ri) => placed[ri].every(([a, b]) => x0 + w < a || x0 > b));
    if (r < 0) {
      dropped++;
      continue;
    }
    placed[r].push([x0, x0 + w]);
    annotations.push({ xref: "x", yref: "y domain", x: Math.log10(c.f), y: rows[r], xanchor: anchor, yanchor: "top", text: c.text, showarrow: false, font: { size: 10, color: c.strong ? p.text : p.text2 }, bgcolor: hexA(p.surface, 0.85), borderpad: 1 });
  }
  return { parts: { shapes, annotations }, dropped, spinShown: cands.some((c) => c.f === GAIA_SPIN_FREQ) };
}

function ColourEvolution({ ep }: { ep: EpochPhot }) {
  const p = palette();
  const tr = ep.transits;
  if (tr.length < 3) return <div className="empty">Not enough transits with simultaneous G, BP and RP.</div>;
  const med = (a: number[]) => {
    const q = [...a].sort((x, y) => x - y);
    return q.length % 2 ? q[(q.length - 1) / 2] : (q[q.length / 2 - 1] + q[q.length / 2]) / 2;
  };
  const cMed = med(tr.map((r) => r.bp - r.rp));
  const gMed = med(tr.map((r) => r.g));
  return (
    <>
      <Plot
        height={420}
        data={[
          {
            type: "scattergl",
            mode: "markers",
            x: tr.map((r) => r.bp - r.rp),
            y: tr.map((r) => r.g),
            marker: { size: 6, color: tr.map((r) => gaiaTimeToJyear(r.t)), colorscale: p.seq, showscale: true, colorbar: { title: { text: "year" }, thickness: 10 } },
            text: tr.map((r) => gaiaTimeToDate(r.t)),
            hovertemplate: "%{text}<br>BP−RP=%{x:.3f}<br>G=%{y:.3f}<extra></extra>",
          },
        ]}
        layout={{
          showlegend: false,
          xaxis: { title: { text: "BP − RP (per transit) [mag] · redder →" } },
          yaxis: { title: { text: "G [mag] · ↑ brighter" }, autorange: "reversed" },
          ...ann(vline(cMed), hline(gMed)),
        }}
      />
      <div className="note">
        Each point is one field-of-view transit with G, BP and RP measured together; colour shows time (the earliest transits are closest to the background colour; see the colour bar). Dotted lines
        cross at the median colour ({cMed.toFixed(3)}) and median G ({gMed.toFixed(3)}). Points running from upper left to lower right mean the star is redder when fainter, as expected when its temperature changes
        (pulsation, spots); a purely vertical spread is a brightness change without colour change; a round cloud of the size of the error bars is noise.
      </div>
    </>
  );
}

const SED_BANDS: Array<[string, number, string]> = [
  ["u_sdss", 355.1, "SDSS u"],
  ["u_jkc", 366.3, "Johnson U"],
  ["b_jkc", 436.1, "Johnson B"],
  ["g_sdss", 468.6, "SDSS g"],
  ["v_jkc", 544.8, "Johnson V"],
  ["f606w_acswfc", 588.7, "ACS F606W"],
  ["r_sdss", 616.5, "SDSS r"],
  ["r_jkc", 640.7, "Cousins R"],
  ["i_sdss", 748.1, "SDSS i"],
  ["i_jkc", 798.0, "Cousins I"],
  ["f814w_acswfc", 802.4, "ACS F814W"],
  ["z_sdss", 893.1, "SDSS z"],
];

function Sed({ row }: { row: Row }) {
  const p = palette();
  const pts = SED_BANDS.map(([k, wl, name]) => ({ k, wl, name, f: num(row[`${k}_flux`]), e: num(row[`${k}_flux_error`]), mag: num(row[`${k}_mag`]), ok: row[`${k}_flag`] })).filter((x) => x.f != null && x.f > 0);
  if (!pts.length) return <div className="empty">No valid synthetic fluxes.</div>;
  const fam = (n: string) => (n.startsWith("SDSS") ? 1 : n.startsWith("ACS") ? 2 : 0);
  // Short passband names next to each point, alternating above/below in wavelength order so neighbours do not overlap.
  const short = (n: string) => n.split(" ").pop()!;
  const order = [...pts].sort((a, b) => a.wl - b.wl).map((x) => x.k);
  const pos = (k: string) => (order.indexOf(k) % 2 ? "bottom center" : "top center");
  const top = pts.reduce((a, b) => (b.f! * b.wl > a.f! * a.wl ? b : a));
  const topIsReddest = top.k === order[order.length - 1];
  const topIsBluest = top.k === order[0];
  const sym = ["circle", "square", "diamond"];
  const names = ["Johnson–Kron–Cousins", "SDSS", "HST ACS/WFC"];
  return (
    <>
      <Plot
        height={300}
        data={[0, 1, 2].map((fi) => {
          const sel = pts.filter((x) => fam(x.name) === fi);
          return {
            type: "scatter",
            mode: "markers+text",
            x: sel.map((x) => x.wl),
            y: sel.map((x) => x.f! * x.wl),
            texttemplate: sel.map((x) => short(x.name)),
            textposition: sel.map((x) => pos(x.k)),
            textfont: { size: 10, color: p.text2 },
            cliponaxis: false,
            error_y: { type: "data", array: sel.map((x) => (x.e ?? 0) * x.wl), color: p.grid, thickness: 1, width: 0 },
            marker: { size: 9, color: p.s[fi], symbol: sym[fi], line: { color: p.surface, width: 2 } },
            name: names[fi],
            text: sel.map((x) => `${x.name}: ${x.mag?.toFixed(3) ?? "—"} mag${x.ok === false ? " (outside validated range)" : ""}`),
            hovertemplate: "%{text}<br>λ=%{x} nm<br>λF_λ=%{y:.3e} W/m²<extra></extra>",
          };
        })}
        layout={{ xaxis: { title: { text: "wavelength [nm] · redder →" } }, yaxis: { title: { text: "λ F_λ [W m⁻²]" }, type: "log", exponentformat: "power" }, margin: { t: 24 } }}
      />
      <p className="note">
        Each point is a standard passband (u, U, B, g, V, … z) whose flux was synthesised by integrating the Gaia BP/RP spectrum through that filter curve, plotted at the passband&apos;s nominal wavelength. λF_λ is
        the energy per logarithmic wavelength interval, so the highest point ({top.name}, {top.wl} nm) shows roughly where the star emits most of its light in this range
        {topIsReddest ? " — here the SED still rises at the red end, so the true peak lies beyond 900 nm (a cool or strongly reddened star)" : topIsBluest ? " — here the SED rises towards the blue end, so the true peak lies below 350 nm (a hot, little-reddened star)" : ""}. Hover a point
        for its magnitude; points flagged outside the validated range are marked in the tooltip. No blackbody or model spectrum is fitted here.
      </p>
    </>
  );
}

function VariStats({ vs }: { vs: Row }) {
  const rows: Array<[string, string]> = [
    ["num_selected", "points"],
    ["mean_mag", "mean mag"],
    ["range_mag", "range"],
    ["trimmed_range_mag", "trimmed range"],
    ["std_dev_mag", "std dev"],
    ["mad_mag", "MAD"],
    ["skewness_mag", "skewness"],
    ["kurtosis_mag", "kurtosis"],
    ["abbe_mag", "Abbe"],
    ["iqr_mag", "IQR"],
    ["stetson_mag", "Stetson"],
    ["std_dev_over_rms_err_mag", "σ / ⟨err⟩"],
    ["time_duration", "duration [d]"],
  ];
  const sfx = { G: "g_fov", BP: "bp", RP: "rp", "G RVS": "grvs" } as Record<string, string>;
  return (
    <div className="table-wrap" style={{ maxHeight: "none" }}>
      <table className="data">
        <thead>
          <tr>
            <th>statistic</th>
            {Object.keys(sfx).map((b) => (
              <th key={b} style={{ textAlign: "right" }}>
                {b}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([k, label]) => (
            <tr key={k}>
              <td>{label}</td>
              {Object.values(sfx).map((s) => {
                const key = `${k}_${s}`;
                return (
                  <td key={s} className="num">
                    {fmt(vs[key], 4)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="note" style={{ padding: "6px 10px" }}>
        Correlations: Pearson G/BP {fmt(vs.pearson_mag_g_bp, 3)}, G/RP {fmt(vs.pearson_mag_g_rp, 3)}, BP/RP {fmt(vs.pearson_mag_bp_rp, 3)}.
      </div>
      <div className="note" style={{ padding: "0 10px 6px" }}>
        How to read: σ / ⟨err⟩ ≫ 1 means the scatter exceeds the measurement errors (real variability); the Abbe value is ≈ 1 for uncorrelated noise and ≪ 1 when consecutive points follow a slow, smooth trend (variations slower than the sampling); a large
        Stetson index means the deviations of observations taken close together in time are correlated, i.e. variability rather than noise; trimmed range drops the most extreme points, so it is less affected by outliers than range. Pearson correlations near 1 mean the bands brighten and fade
        together, as for genuine stellar variability.
      </div>
    </div>
  );
}

function ClassifierBars({ rows }: { rows: Row[] }) {
  const p = palette();
  return (
    <>
      {rows.map((r, i) => {
        const all = Object.entries(r)
          .filter(([k, v]) => k.startsWith("prob_") && num(v) != null)
          .map(([k, v]) => [k.slice(5).toUpperCase(), num(v)!] as const);
        const total = all.reduce((acc, x) => acc + x[1], 0);
        const probs = [...all]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 8)
          .reverse();
        const best = r.classifier_best_class_name != null ? String(r.classifier_best_class_name).toUpperCase() : null;
        return (
          <div key={i}>
            <div className="note">
              <b>{String(r.classifier_name)}</b> — best: {String(r.classifier_best_class_name)} ({fmt(r.classifier_best_class_prob, 3)}) · the {all.length} class probabilities of this classifier sum to {total.toFixed(2)}
            </div>
            <Plot
              height={Math.max(160, probs.length * 26 + 40)}
              data={[
                {
                  type: "bar",
                  orientation: "h",
                  x: probs.map((x) => x[1]),
                  y: probs.map((x) => x[0]),
                  marker: { color: probs.map((x) => (best == null || x[0] === best ? p.s[0] : hexA(p.s[0], 0.55))) },
                  hovertemplate: "%{y}: %{x:.4f}<extra></extra>",
                  text: probs.map((x) => x[1].toFixed(3)),
                  textposition: "outside",
                  textfont: { color: p.text2, size: 11 },
                  cliponaxis: false,
                },
              ]}
              layout={{ showlegend: false, xaxis: { range: [0, 1.12], title: { text: "probability that the source belongs to the class" } }, margin: { l: 90, r: 20, t: 6, b: 40 }, bargap: 0.35, ...vline(0.5, undefined, {}) }}
            />
          </div>
        );
      })}
      <p className="note">
        How to read: each bar is the classifier&apos;s probability for one class (the eight highest are shown); the full-colour bar is the class it adopted as best (all bars are full colour when no best class is published). The dotted line marks 0.5. “Ovr”
        (one-vs-rest) classifiers score each class independently, so their probabilities need not sum to 1 and several classes can be likely at once (e.g. a class and its sub-class); compare the sum printed
        above each chart.
        These are machine-learning scores from the light curve and other Gaia data, not confirmed classifications.
      </p>
    </>
  );
}

/** The source's own (period, G amplitude) from its variability table, or a catalogue period + trimmed range. */
function sourcePeriodAmp(d: SourceData): { period: number; amp: number; label: string } | null {
  const first = (v: unknown) => (Array.isArray(v) ? num(v[0]) : num(v));
  const rr = d.row("vari_rrlyrae");
  if (rr && num(rr.pf) && num(rr.peak_to_peak_g)) return { period: num(rr.pf)!, amp: num(rr.peak_to_peak_g)!, label: `RR Lyrae ${rr.best_classification ?? ""} (pf, peak_to_peak_g)` };
  if (rr && num(rr.p1_o) && num(rr.peak_to_peak_g)) return { period: num(rr.p1_o)!, amp: num(rr.peak_to_peak_g)!, label: "RR Lyrae (p1_o, peak_to_peak_g)" };
  const ce = d.row("vari_cepheid");
  if (ce && (num(ce.pf) ?? num(ce.p1_o)) && num(ce.peak_to_peak_g)) return { period: (num(ce.pf) ?? num(ce.p1_o))!, amp: num(ce.peak_to_peak_g)!, label: `Cepheid ${ce.type_best_classification ?? ""}` };
  const lpv = d.row("vari_long_period_variable");
  const f = first(lpv?.model_phot_frequency);
  const a = first(lpv?.model_g_amplitude);
  if (lpv && f && f > 0 && a != null) return { period: 1 / f, amp: 2 * a, label: "LPV (1/model_phot_frequency, 2 × model_g_amplitude)" };
  const vs = d.row("vari_summary");
  const tr = num(vs?.trimmed_range_mag_g_fov);
  const per = catalogPeriods(d).find((q) => !q.label.startsWith("NSS"));
  if (per && tr != null) return { period: per.period, amp: tr, label: `${per.label}; amplitude = trimmed G range` };
  return null;
}

function PeriodAmplitude({ src }: { src: { period: number; amp: number; label: string } }) {
  const bg = useBackground<VariBg>("vari");
  const p = palette();
  const groups = useMemo(() => {
    if (!bg) return [];
    const pick = (o: { logp: number[]; amp: number[]; cls?: string[] }, want?: (c: string) => boolean) => {
      const x: number[] = [];
      const y: number[] = [];
      o.logp.forEach((lp, i) => {
        if (!want || want(o.cls?.[i] ?? "")) {
          x.push(10 ** lp);
          y.push(o.amp[i]);
        }
      });
      return { x, y };
    };
    return [
      { name: "RR Lyrae RRab", ...pick(bg.rrl, (c) => c === "RRab"), color: p.s[0], symbol: "circle" },
      { name: "RR Lyrae RRd", ...pick(bg.rrl, (c) => c !== "RRab"), color: p.s[2], symbol: "triangle-up" },
      { name: "Cepheids", ...pick(bg.cep), color: p.s[4], symbol: "diamond" },
      { name: "Long-period variables", ...pick(bg.lpv), color: p.s[3], symbol: "square" },
    ];
  }, [bg, p.s]);

  // Group labels placed from the background data itself (quantiles in log space), above or below each cloud.
  const marks = useMemo(() => {
    const q = (a: number[], f: number) => {
      const s = [...a].sort((x, y) => x - y);
      return s.length ? s[Math.min(s.length - 1, Math.max(0, Math.round(f * (s.length - 1))))] : NaN;
    };
    const lab = (x: number, y: number, text: string, below: boolean) =>
      Number.isFinite(x) && Number.isFinite(y) && x > 0 && y > 0
        ? { annotations: [{ xref: "x", yref: "y", x: Math.log10(x), y: Math.log10(y), text, showarrow: false, xanchor: "center", yanchor: below ? "top" : "bottom", font: { size: 10, color: p.text2 }, bgcolor: hexA(p.surface, 0.75), borderpad: 2 }] }
        : null;
    const g = Object.fromEntries(groups.map((x) => [x.name, x]));
    const rrab = g["RR Lyrae RRab"];
    const rrc = g["RR Lyrae RRd"];
    const cep = g["Cepheids"];
    const lpv = g["Long-period variables"];
    const parts = [
      !!rrab?.x.length && lab(q(rrab.x, 0.5), q(rrab.y, 0.98), "RR Lyrae (RRab)", false),
      !!rrc?.x.length && lab(q(rrc.x, 0.5), q(rrc.y, 0.02), "other RR Lyrae", true),
      !!cep?.x.length && lab(q(cep.x, 0.5), q(cep.y, 0.98), "Cepheids", false),
      !!lpv?.x.length && lab(q(lpv.x, 0.75), q(lpv.y, 0.99), "Miras: largest-amplitude LPVs (V amplitude > 2.5 mag)", false),
      !!lpv?.x.length && lab(q(lpv.x, 0.4), q(lpv.y, 0.01), "semi-regular & small-amplitude LPVs", true),
    ];
    // This source: dotted cross-hairs to read P and amplitude off the axes.
    const cross = onLog(
      ann(
        vline(src.period, `P = ${fmtNum(src.period)} d`, { at: "bottom", yref: "y" }),
        hline(src.amp, `amplitude ${src.amp.toFixed(3)} mag`, { at: "left", xref: "x" }),
      ),
      { x: true, y: true },
    );
    return ann(...parts, cross);
  }, [groups, src.period, src.amp, p.text2, p.surface]);
  return (
    <>
      <Plot
        height={420}
        data={[
          ...groups.map((g) => ({ type: "scattergl", mode: "markers", x: g.x, y: g.y, name: `${g.name} (${g.x.length.toLocaleString()})`, marker: { size: 3, color: g.color, symbol: g.symbol, opacity: 0.45 }, hoverinfo: "skip" })),
          { type: "scatter", mode: "markers", x: [src.period], y: [src.amp], name: "This source", marker: { size: 16, symbol: "star", color: p.s[1], line: { color: p.surface, width: 2 } }, hovertemplate: "P %{x:.5g} d, amplitude %{y:.3f} mag<extra>this source</extra>" },
        ]}
        layout={{ xaxis: { title: { text: "period [d] (log) · longer →" }, type: "log" }, yaxis: { title: { text: "G amplitude [mag] (log)" }, type: "log" }, legend: { y: -0.2, yanchor: "top" }, ...marks }}
      />
      <div className="note">
        This source (star, with dotted cross-hairs): P = {fmt(src.period, 6)} d, amplitude {fmt(src.amp, 3)} mag — {src.label}. Background amplitudes: peak_to_peak_g for RR Lyrae and Cepheids, 2 ×
        model_g_amplitude for LPVs. How to read: pulsating stars of each class occupy their own region — RR Lyrae below about 1 d, classical Cepheids from about 1 to 100 d, long-period variables (red giants)
        from tens to about 1000 d. Among LPVs, Miras are the large-amplitude upper sequence (defined as &gt; 2.5 mag in V; G amplitudes are smaller), semi-regulars lie below them. Group labels are placed at the
        edges of each background cloud, not at class boundaries.
      </div>
    </>
  );
}
