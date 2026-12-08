"use client";

import { useAnalysisValue } from "@/lib/client/analysisView";

import { useMemo } from "react";
import { tableStatus, type SourceData } from "@/lib/client/useSourceData";
import { mcmcSamples } from "@/lib/products";
import { fmt, num, quantile, withUnit } from "@/lib/astro";
import { Card, Gate, KV, Loading, RecordTable } from "../ui";
import Plot, { palette } from "../Plot";
import { CMD, Kiel, avoid, logX, zone } from "../charts";
import { ann, band, corner, hexA, hline, label, vline, type AnnParts } from "../annot";
import type { Row } from "@/lib/types";
import { useBackground, type FlameBg } from "@/lib/client/background";
import { gaiaTimeToJyear, obmtNsToGaiaTime } from "@/lib/astro";

const ELEMENTS = ["fem", "feiim", "nfe", "nafe", "mgfe", "alfe", "sife", "pfe", "sfe", "clfe", "kfe", "cafe", "tife", "crfe", "nife", "srfe", "zrfe", "cefe", "ndfe", "smfe", "hffe"];

export default function AstroParams({ d }: { d: SourceData }) {
  const gs = d.row("gaia_source");
  const xp = d.row("ap_xp");
  const rvs = d.row("ap_rvs");
  const hot = d.row("ap_hot");
  const cls = d.row("ap_class");
  const chem = d.row("ap_chem");
  const p = palette();

  const kielPts = useMemo(() => {
    const pts: Array<{ name: string; teff: number; logg: number; color: string; symbol?: string }> = [];
    if (num(xp?.teff_gspphot) != null && num(xp?.logg_gspphot) != null) pts.push({ name: "GSP-Phot (XP)", teff: num(xp?.teff_gspphot)!, logg: num(xp?.logg_gspphot)!, color: p.s[1], symbol: "square" });
    const tSpec = num(rvs?.teff_gspspec_calib) ?? num(rvs?.teff_gspspec);
    const gSpec = num(rvs?.logg_gspspec_calib) ?? num(rvs?.logg_gspspec);
    if (tSpec != null && gSpec != null) pts.push({ name: "GSP-Spec (RVS)", teff: tSpec, logg: gSpec, color: p.s[2], symbol: "diamond" });
    if (num(hot?.teff_esphs) != null && num(hot?.logg_esphs) != null) pts.push({ name: "ESP-HS (hot stars)", teff: num(hot?.teff_esphs)!, logg: num(hot?.logg_esphs)!, color: p.s[3], symbol: "triangle-up" });
    if (num(gs?.teff) != null && num(gs?.logg) != null) pts.push({ name: `adopted (${gs?.ap_origin})`, teff: num(gs?.teff)!, logg: num(gs?.logg)!, color: p.s[0] });
    return pts;
  }, [gs, xp, rvs, hot, p.s]);

  const nothing = !xp && !rvs && !hot && !cls && !chem && !gs?.teff;

  return (
    <div className="grid">
      <Card
        title="Kiel diagram"
        hint="Teff–log g from each DR4 module that published them, over a GSP-Spec background sample. Surface gravity log g falls as a star swells, so dwarfs sit at the bottom (log g ≈ 4–5) and giants climb towards the top."
        className="span-6"
      >
        {kielPts.length ? <Kiel points={kielPts} /> : <div className="empty">No Teff/log g pair available.</div>}
        <p className="note">
          How to read: both axes are reversed so that hot stars are on the left and large, evolved stars at the top, as in an HR diagram. Grey labels name where the main populations
          typically lie (approximate); each marker is one module&apos;s estimate for this source, and the values are listed in a lower corner.
        </p>
      </Card>
      <Card
        title="Colour–magnitude diagram"
        hint="Observed position (star, with the M_G range from parallax ± 1σ) and dereddened position (diamond, shifted by −E(BP−RP) and −A_G as published in gaia_source) over ~42 000 random DR4 stars with ϖ/σϖ > 10."
        className="span-6"
      >
        <CMD gs={gs} />
        <p className="note">
          How to read: absolute magnitude M_G = G + 5 log₁₀ ϖ[mas] − 10 puts every star at a common distance. Dust makes a star fainter and redder (small arrow), so the observed point
          lies down and to the right of the dereddened one. Grey labels name the main populations (approximate positions); the dotted band follows the main sequence.
        </p>
      </Card>

      <Card
        title="Physical HR diagram"
        hint="FLAME luminosity vs GSP-Phot Teff, over a random DR4 sample. Dotted diagonal lines mark constant radius (L ∝ R² T⁴); bars on the source are the published lower–upper bounds."
        className="span-6"
      >
        <PhysicalHrd xp={xp} />
      </Card>
      <Card
        title="Epoch astrophysical parameters"
        hint="Per-transit parameters from single RVS spectra (ap_rvs_epoch) and RP spectra (ap_xp_epoch). The dashed line is the value from the combined (mean) spectrum; the shaded band is its published lower–upper interval where given."
        className="span-6"
      >
        {["ap_rvs_epoch", "ap_xp_epoch"].some((t) => tableStatus(d, t) === "loading") ? (
          <Loading label="Loading epoch parameters" />
        ) : (
          <EpochAps rvsEp={d.rows("ap_rvs_epoch")} xpEp={d.rows("ap_xp_epoch")} rvs={rvs} xp={xp} />
        )}
      </Card>

      <Card
        title="Parameters by module"
        hint="Each module's estimate with its published lower–upper interval (ESP-HS: value ± uncertainty). A point without bars means no interval is published, not zero error."
        className="span-12"
      >
        <ModuleComparison gs={gs} xp={xp} rvs={rvs} hot={hot} />
        <p className="note">
          How to read: rows are separate DR4 modules (GSP-Phot from BP/RP spectra, GSP-Spec from RVS spectra, ESP-HS for hot stars, FLAME from evolution models fed with GSP-Phot output; "adopted" is the copy in gaia_source). Intervals that do not
          overlap point to model or calibration differences rather than noise. The dotted vertical line marks the adopted gaia_source value (or 1/ϖ for distance); for [M/H] a second line
          marks solar (0).
        </p>
      </Card>

      <Card
        title="GSP-Phot posterior samples"
        hint="MCMC chains from DataLink MCMC_GSP_PHOT: marginal distributions of each parameter and the joint samples of any two. Dashed line = median, dotted lines and shading = 16th–84th percentiles (the central 68 %)."
        className="span-12"
      >
        <Gate st={d.datalink["MCMC_GSP_PHOT"]} label="GSP-Phot MCMC" onRetry={() => d.loadDatalink("MCMC_GSP_PHOT")} absent="No MCMC samples are published for this source.">
          {(dl) => <McmcView samples={mcmcSamples(dl)} />}
        </Gate>
      </Card>

      {chem && (
        <Card
          title="Chemical abundances (GSP-Spec)"
          hint="[X/Fe] (calibrated where available) with lower–upper bounds; [Fe/M] and [FeII/M] are iron relative to the overall metallicity. 0 means the solar ratio."
          className="span-6"
        >
          <Abundances chem={chem} />
        </Card>
      )}

      {cls && (
        <Card
          title="Source classification (DSC)"
          hint="Discrete Source Classifier probabilities for each model, stacked: each bar shows how a model splits its belief between star, quasar and galaxy."
          className="span-6"
        >
          <DscBars cls={cls} />
        </Card>
      )}

      {xp && (
        <Card
          title="FLAME (evolution)"
          hint="FLAME results with lower–upper bounds in brackets: luminosity from G, distance, extinction and a bolometric correction; radius from L and Teff; mass and age from stellar-evolution models. FLAME L with GSP-Phot Teff places the source in the physical HR diagram above."
          className="span-6"
        >
          <KV
            items={[
              ["radius", `${fmt(xp.radius_flame, 4)} R☉ [${fmt(xp.radius_flame_lower, 3)}, ${fmt(xp.radius_flame_upper, 3)}]`],
              ["luminosity", `${fmt(xp.lum_flame, 4)} L☉ [${fmt(xp.lum_flame_lower, 3)}, ${fmt(xp.lum_flame_upper, 3)}]`],
              ["mass", `${fmt(xp.mass_flame, 4)} M☉ [${fmt(xp.mass_flame_lower, 3)}, ${fmt(xp.mass_flame_upper, 3)}]`],
              ["age", `${fmt(xp.age_flame, 4)} Gyr [${fmt(xp.age_flame_lower, 3)}, ${fmt(xp.age_flame_upper, 3)}]`],
              ["evolutionary stage", fmt(xp.evolstage_flame)],
              ["bolometric correction", fmt(xp.bc_flame, 4)],
              ["ESP-ELS spectral type", String(xp.spectraltype_espels ?? "—")],
              ["Hα EW (ESP-ELS)", withUnit(fmt(xp.ew_espels_halpha, 4), "nm")],
              ["ESP-UCD Teff", fmt(xp.teff_espucd, 4)],
            ]}
          />
        </Card>
      )}

      {nothing && <div className="span-12 empty">No astrophysical parameters published for this source (yet loaded).</div>}

      {["ap_xp", "ap_rvs", "ap_hot", "ap_emission", "ap_class_ir", "ap_xp_supp", "ap_rvs_epoch", "ap_xp_epoch", "lmc_smc_members", "m31_m33_members", "gbms", "nearest_stars_dynamics"]
        .filter((t) => d.table(t)?.rows.length)
        .map((t) => (
          <Card key={t} title={t} className="span-12">
            <details className="raw">
              <summary>
                Show all {d.table(t)!.columns.length} columns<span className="meta">{d.table(t)!.rows.length} row(s)</span>
              </summary>
              <RecordTable table={d.table(t)!} />
            </details>
          </Card>
        ))}
    </div>
  );
}

function ModuleComparison({ gs, xp, rvs, hot }: { gs: Row | null; xp: Row | null; rvs: Row | null; hot: Row | null }) {
  const p = palette();
  type It = { mod: string; v: number | null; lo: number | null; hi: number | null };
  const params: Array<{ key: string; label: string; items: It[] }> = [
    {
      key: "teff",
      label: "Teff [K]",
      items: [
        { mod: "adopted", v: num(gs?.teff), lo: null, hi: null },
        { mod: "GSP-Phot", v: num(xp?.teff_gspphot), lo: num(xp?.teff_gspphot_lower), hi: num(xp?.teff_gspphot_upper) },
        { mod: "GSP-Spec", v: num(rvs?.teff_gspspec_calib) ?? num(rvs?.teff_gspspec), lo: num(rvs?.teff_gspspec_lower_calib) ?? num(rvs?.teff_gspspec_lower), hi: num(rvs?.teff_gspspec_upper_calib) ?? num(rvs?.teff_gspspec_upper) },
        { mod: "ESP-HS", v: num(hot?.teff_esphs), lo: num(hot?.teff_esphs) != null && num(hot?.teff_esphs_uncertainty) != null ? num(hot?.teff_esphs)! - num(hot?.teff_esphs_uncertainty)! : null, hi: num(hot?.teff_esphs) != null && num(hot?.teff_esphs_uncertainty) != null ? num(hot?.teff_esphs)! + num(hot?.teff_esphs_uncertainty)! : null },
        { mod: "FLAME model", v: num(xp?.teff_flame_model), lo: num(xp?.teff_flame_model_lower), hi: num(xp?.teff_flame_model_upper) },
      ],
    },
    {
      key: "logg",
      label: "log g [dex]",
      items: [
        { mod: "adopted", v: num(gs?.logg), lo: null, hi: null },
        { mod: "GSP-Phot", v: num(xp?.logg_gspphot), lo: num(xp?.logg_gspphot_lower), hi: num(xp?.logg_gspphot_upper) },
        { mod: "GSP-Spec", v: num(rvs?.logg_gspspec_calib) ?? num(rvs?.logg_gspspec), lo: num(rvs?.logg_gspspec_lower_calib), hi: num(rvs?.logg_gspspec_upper_calib) },
        { mod: "ESP-HS", v: num(hot?.logg_esphs), lo: null, hi: null },
      ],
    },
    {
      key: "mh",
      label: "[M/H] [dex]",
      items: [
        { mod: "adopted", v: num(gs?.mh), lo: null, hi: null },
        { mod: "GSP-Phot", v: num(xp?.mh_gspphot), lo: num(xp?.mh_gspphot_lower), hi: num(xp?.mh_gspphot_upper) },
        { mod: "GSP-Spec", v: num(rvs?.mh_gspspec_calib) ?? num(rvs?.mh_gspspec), lo: num(rvs?.mh_gspspec_lower_calib), hi: num(rvs?.mh_gspspec_upper_calib) },
      ],
    },
    {
      key: "dist",
      label: "distance [pc]",
      items: [
        { mod: "1/ϖ (corr.)", v: num(gs?.parallax) && num(gs?.parallax)! - (num(gs?.tentative_parallax_bias) ?? 0) > 0 ? 1000 / (num(gs?.parallax)! - (num(gs?.tentative_parallax_bias) ?? 0)) : null, lo: null, hi: null },
        { mod: "GSP-Phot", v: num(xp?.distance_gspphot), lo: num(xp?.distance_gspphot_lower), hi: num(xp?.distance_gspphot_upper) },
      ],
    },
  ];
  const shown = params.map((x) => ({ ...x, items: x.items.filter((i) => i.v != null) })).filter((x) => x.items.length);
  if (!shown.length) return <div className="empty">No parameters.</div>;
  return (
    <div className="grid">
      {shown.map((par) => {
        const ref = par.items[0]?.mod === "adopted" || par.items[0]?.mod === "1/ϖ (corr.)" ? par.items[0].v : null;
        return (
        <div key={par.key} className="span-3">
          <Plot
            height={60 + par.items.length * 34}
            data={[
              {
                type: "scatter",
                mode: "markers",
                y: par.items.map((i) => i.mod),
                x: par.items.map((i) => i.v),
                error_x: { type: "data", symmetric: false, array: par.items.map((i) => (i.hi != null ? i.hi - i.v! : 0)), arrayminus: par.items.map((i) => (i.lo != null ? i.v! - i.lo : 0)), color: p.s[0], thickness: 2, width: 4 },
                marker: { size: 9, color: p.s[0], line: { color: p.surface, width: 2 } },
                hovertemplate: "%{y}: %{x:.4g}<extra></extra>",
              },
            ]}
            layout={{
              ...ann(ref != null && vline(ref, undefined, { width: 1 }), par.key === "mh" && vline(0, "solar", { at: "bottom", size: 9 })),
              showlegend: false,
              title: { text: par.label, font: { size: 12 }, x: 0, xanchor: "left", y: 0.98 },
              margin: { l: 86, r: 10, t: 26, b: 28 },
              yaxis: { autorange: "reversed" },
            }}
          />
        </div>
        );
      })}
    </div>
  );
}

const MCMC_PARAMS: Array<[string, string]> = [
  ["teff", "Teff [K]"],
  ["logg", "log g"],
  ["mh", "[M/H]"],
  ["distancepc", "distance [pc]"],
  ["azero", "A₀ [mag]"],
  ["ag", "A_G [mag]"],
  ["absmag_g", "M_G [mag]"],
  ["radius", "radius [R☉]"],
  ["mass", "mass [M☉]"],
  ["logage", "log age"],
  ["ebpminrp", "E(BP−RP)"],
  ["log_pos", "log posterior"],
];

function McmcView({ samples }: { samples: Record<string, number[]> | null }) {
  const p = palette();
  const [x, setX] = useAnalysisValue("mcmcX", "teff", MCMC_PARAMS.map(([k]) => k));
  const [y, setY] = useAnalysisValue("mcmcY", "logg", MCMC_PARAMS.map(([k]) => k));
  if (!samples) return <div className="empty">Empty product.</div>;
  const avail = MCMC_PARAMS.filter(([k]) => samples[k]?.length);
  return (
    <>
      <div className="grid">
        {avail.map(([k, label]) => {
          const s = [...samples[k]].sort((a, b) => a - b);
          const q = [0.16, 0.5, 0.84].map((f) => quantile(s, f));
          return (
            <div key={k} className="span-3">
              <Plot
                height={170}
                data={[{ type: "histogram", x: samples[k], nbinsx: 40, marker: { color: p.s[0], line: { color: p.surface, width: 1 } }, hovertemplate: "%{x}: %{y}<extra></extra>" }]}
                layout={{
                  ...(q.every((v) => v != null && Number.isFinite(v))
                    ? ann(band("x", q[0]!, q[2]!, undefined, { opacity: 0.1 }), vline(q[0]!), vline(q[2]!), vline(q[1]!, undefined, { dash: "dash", color: p.text }))
                    : {}),
                  showlegend: false,
                  title: { text: `${label}: ${fmt(q[1], 4)} (+${fmt(q[2] - q[1], 2)} / −${fmt(q[1] - q[0], 2)})`, font: { size: 11 }, x: 0, xanchor: "left", y: 0.97 },
                  margin: { l: 36, r: 8, t: 26, b: 26 },
                  bargap: 0.04,
                  yaxis: { showticklabels: false },
                }}
              />
            </div>
          );
        })}
      </div>
      <div className="controls" style={{ marginTop: 10 }}>
        Joint samples:
        <select value={x} onChange={(e) => setX(e.target.value)}>
          {avail.map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
        vs
        <select value={y} onChange={(e) => setY(e.target.value)}>
          {avail.map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
        <span>{samples[x]?.length ?? 0} samples</span>
      </div>
      {samples[x] && samples[y] && (
        <>
        <Plot
          height={340}
          data={[
            {
              type: "histogram2dcontour",
              x: samples[x],
              y: samples[y],
              colorscale: [
                [0, "rgba(0,0,0,0)"],
                [0.2, "#1b64be"],
                [1, "#cce3fd"],
              ],
              showscale: false,
              contours: { coloring: "fill", showlines: false },
              ncontours: 12,
              hoverinfo: "skip",
            },
            { type: "scattergl", mode: "markers", x: samples[x], y: samples[y], marker: { size: 2.5, color: p.text2, opacity: 0.4 }, hoverinfo: "skip" },
          ]}
          layout={{
            ...jointAnn(samples[x], samples[y]),
            showlegend: false,
            xaxis: { title: { text: (MCMC_PARAMS.find(([k]) => k === x)?.[1] ?? x) + (x === "teff" ? "   (← hotter)" : "") }, autorange: x === "teff" ? "reversed" : true },
            yaxis: {
              title: { text: (MCMC_PARAMS.find(([k]) => k === y)?.[1] ?? y) + (y === "logg" ? " (↑ lower gravity)" : y === "absmag_g" ? " (↑ brighter)" : "") },
              autorange: y === "logg" || y === "absmag_g" ? "reversed" : true,
            },
          }}
        />
        <p className="note">
          How to read: each dot is one MCMC sample of the GSP-Phot fit and the filled contours show where samples concentrate. Dotted lines cross at the median of each parameter; the dotted
          box spans the 16th–84th percentiles of each. A tilted or curved cloud means the two parameters are correlated (degenerate) in the fit, so their errors are not independent.
        </p>
        </>
      )}
    </>
  );
}

/** Median cross-hair and 16th–84th percentile box for the joint MCMC plot. */
function jointAnn(xs: number[], ys: number[]) {
  const sx = xs.filter(Number.isFinite).sort((a, b) => a - b);
  const sy = ys.filter(Number.isFinite).sort((a, b) => a - b);
  if (sx.length < 3 || sy.length < 3) return ann();
  const [x16, x50, x84] = [0.16, 0.5, 0.84].map((f) => quantile(sx, f));
  const [y16, y50, y84] = [0.16, 0.5, 0.84].map((f) => quantile(sy, f));
  if ([x16, x50, x84, y16, y50, y84].some((v) => v == null || !Number.isFinite(v))) return ann();
  return ann(
    zone(x16!, x84!, y16!, y84!, null, { layer: "above" }),
    vline(x50!, "median", { at: "bottom", size: 9 }),
    hline(y50!, "median", { size: 9 }),
  );
}

function Abundances({ chem }: { chem: Row }) {
  const p = palette();
  const items = ELEMENTS.map((e) => {
    const v = num(chem[`${e}_gspspec_calib`]) ?? num(chem[`${e}_gspspec`]);
    const lo = num(chem[`${e}_gspspec_calib_lower`]) ?? num(chem[`${e}_gspspec_lower`]);
    const hi = num(chem[`${e}_gspspec_calib_upper`]) ?? num(chem[`${e}_gspspec_upper`]);
    const label = e === "fem" ? "[Fe/M]" : e === "feiim" ? "[FeII/M]" : `[${e.slice(0, -2).replace(/^./, (c) => c.toUpperCase())}/Fe]`;
    return { e, v, lo, hi, label, n: num(chem[`${e}_gspspec_nlines`]) };
  }).filter((x) => x.v != null);
  if (!items.length) return <div className="empty">No abundance values (all null) for this source.</div>;
  const hasAlpha = items.some((i) => ["mgfe", "sife", "sfe", "cafe", "tife"].includes(i.e));
  const top = (x: number, text: string, xanchor: "left" | "right") => label(x, 1, text, { yref: "paper", xanchor, yanchor: "bottom", size: 9 });
  return (
    <>
    <Plot
      height={Math.max(200, items.length * 30 + 60)}
      data={[
        {
          type: "scatter",
          mode: "markers",
          y: items.map((i) => i.label),
          x: items.map((i) => i.v),
          error_x: { type: "data", symmetric: false, array: items.map((i) => (i.hi != null ? i.hi - i.v! : 0)), arrayminus: items.map((i) => (i.lo != null ? i.v! - i.lo : 0)), color: p.s[0], thickness: 2, width: 4 },
          marker: { size: 9, color: p.s[0], line: { color: p.surface, width: 2 } },
          text: items.map((i) => `${i.n ?? "?"} lines`),
          hovertemplate: "%{y}: %{x:.3f} dex (%{text})<extra></extra>",
        },
        { type: "scatter", mode: "lines", x: [0, 0], y: [items[0].label, items[items.length - 1].label], line: { color: p.text2, width: 1 }, hoverinfo: "skip" },
      ]}
      layout={{
        ...ann(top(0, "0 = solar ratio", "right"), hasAlpha && band("x", 0.2, 0.4, undefined, { opacity: 0.07 }), hasAlpha && top(0.2, "α-rich ≈ +0.2…+0.4 (halo, thick disc)", "left")),
        showlegend: false,
        xaxis: { title: { text: "abundance [dex]   (← below solar ratio · above →)" } },
        yaxis: { autorange: "reversed" },
        margin: { l: 80, r: 16, t: 24, b: 44 },
      }}
    />
    <p className="note">
      How to read: [X/Fe] = log₁₀(N_X/N_Fe) of the star minus that of the Sun, so +0.3 means 2× the solar X-to-iron ratio. Bars span the lower–upper bound columns as published (missing bar: none published; for calibrated values the bounds may come from the uncalibrated columns, so a bar need not bracket its point); hover for the number of spectral lines used. {hasAlpha ? "The shaded band is where α-elements (Mg, Si, S, Ca, Ti) typically sit in old, metal-poor (halo or thick-disc) stars; thin-disc stars are near 0." : ""}
    </p>
    </>
  );
}

function DscBars({ cls }: { cls: Row }) {
  const p = palette();
  const models = ["combmod", "specmod", "allosmod", "combmodalpha", "specmodsupp", "combmodsupp"];
  const kinds = ["star", "quasar", "galaxy"] as const;
  const present = models.filter((m) => kinds.some((k) => num(cls[`classprob_dsc_${m}_${k}`]) != null));
  if (!present.length) return <div className="empty">No DSC probabilities.</div>;
  return (
    <>
      <Plot
        height={Math.max(200, present.length * 40 + 70)}
        data={kinds.map((k, i) => ({
          type: "bar",
          orientation: "h",
          name: k,
          y: present,
          x: present.map((m) => num(cls[`classprob_dsc_${m}_${k}`]) ?? 0),
          marker: { color: p.s[i], line: { color: p.surface, width: 1 } },
          hovertemplate: `%{y} · ${k}: %{x:.4f}<extra></extra>`,
        }))}
        layout={{ ...ann(vline(0.5)), barmode: "stack", xaxis: { range: [0, 1], title: { text: "probability (dotted line: 0.5)" } }, margin: { l: 100, r: 10, t: 10, b: 44 }, bargap: 0.35 }}
      />
      <div className="note">
        joint label: <b>{String(cls.classlabel_dsc_joint ?? "—")}</b> · OA: {String(cls.classlabel_oa ?? "—")} · UCA: {String(cls.classlabel_uca ?? "—")}
      </div>
      <p className="note">
        How to read: one bar per classifier model, coloured by class. specmod uses the BP/RP spectrum only, allosmod uses photometry, astrometry and sky position without the spectrum, and
        combmod combines the two; the -alpha and -supp variants are further DR4 models. A class whose segment is longer than half the axis (p &gt; 0.5, dotted line) is that model's majority answer.
      </p>
    </>
  );
}

const TSUN = 5772;

function PhysicalHrd({ xp }: { xp: Row | null }) {
  const bg = useBackground<FlameBg>("flame");
  const p = palette();
  const T = num(xp?.teff_gspphot);
  const L = num(xp?.lum_flame);
  const radiusLines = [0.01, 0.1, 1, 10, 100, 1000].map((R) => {
    const ts = [2500, 50000];
    return {
      type: "scatter",
      mode: "lines",
      x: ts,
      y: ts.map((t) => Math.log10(R * R * (t / TSUN) ** 4)),
      line: { color: p.grid, width: 1, dash: "dot" },
      showlegend: false,
      hoverinfo: "skip",
    };
  });
  const labels = [0.01, 0.1, 1, 10, 100, 1000].map((R) => {
    const t = 3000;
    return { xref: "x", yref: "y", x: Math.log10(t), y: Math.log10(R * R * (t / TSUN) ** 4), text: `${R} R☉`, showarrow: false, font: { size: 10, color: p.text2 }, xanchor: "left" };
  });
  const tLo = num(xp?.teff_gspphot_lower);
  const tHi = num(xp?.teff_gspphot_upper);
  const lLo = num(xp?.lum_flame_lower);
  const lHi = num(xp?.lum_flame_upper);

  // Source chip: below the supergiant band on the left, or bottom-left if the source itself is up there.
  let srcAnn = null;
  if (T != null && L != null && L > 0) {
    const px = (Math.log10(40000) - Math.log10(T)) / (Math.log10(40000) - Math.log10(2500));
    const py = (Math.log10(L) + 4.5) / 10.5;
    const crowded = px < 0.48 && py > 0.55;
    const bars = (tLo != null && tHi != null) || (lLo != null && lHi != null) ? "<br>bars: published lower–upper bounds" : "";
    const c = corner(`★ this source: L = ${fmt(L, 3)} L☉ (FLAME)<br>Teff = ${fmt(T, 4)} K (GSP-Phot)${bars}`, crowded ? "bottom-left" : "top-left").annotations![0];
    srcAnn = { annotations: [{ ...c, y: crowded ? 0.01 : 0.84, bordercolor: hexA(p.text2, 0.35), borderwidth: 1 }] };
  }
  // Region labels (in log10 Teff for the log axis), kept off the source marker.
  const regionLabels = logX(
    ann(
      label(9500, 1.3, "main sequence", { arrow: true, ax: -50, ay: 22, xanchor: "right", yanchor: "middle", size: 9 }),
      label(TSUN, 0, "☉ Sun", { arrow: true, ax: -20, ay: 46, xanchor: "right", yanchor: "top", size: 9 }),
      zone(5000, 6500, 0.35, 1.0, "subgiants", { lx: 6500, ly: 0.68, xanchor: "right", yanchor: "middle", size: 9 }),
      zone(3400, 5200, 1.0, 3.6, "red giants ≈", { lx: 3400, ly: 3.6, xanchor: "right", yanchor: "bottom", size: 9 }),
      zone(4450, 5150, 1.5, 2.15, "red clump", { shape: "circle", lx: 5150, ly: 1.82, xanchor: "right", yanchor: "middle", size: 9, layer: "above" }),
      zone(3100, 4600, -0.4, 0.8, "young / pre-MS ≈", { lx: Math.sqrt(3100 * 4600), ly: 0.8, xanchor: "center", yanchor: "top", size: 9 }),
      label(10000, -3.04, "white dwarfs (R ≈ 0.01 R☉)", { arrow: true, ax: -40, ay: -18, xanchor: "right", yanchor: "middle", size: 9 }),
    ),
  );
  // Constant-radius labels sit in a column at 3000 K; hide the one that would cover a very cool source.
  const radiusLabels = labels.filter((a) => !(T != null && L != null && L > 0 && T < 3700 && Math.abs(a.y - Math.log10(L)) < 0.5));
  const regions = ann(
    { annotations: radiusLabels },
    band("y", 4.5, 6, "supergiants ≈ (log L ≳ 4.5)", { labelAt: "middle", opacity: 0.05, size: 9 }),
    avoid(
      regionLabels,
      T != null && L != null && L > 0 ? [[Math.log10(T), Math.log10(L)]] : [],
      -(Math.log10(40000) - Math.log10(2500)) / 480, // reversed x axis
      10.5 / 250,
    ),
    corner("↑ more luminous · ← hotter", "bottom-right", { size: 9 }),
    srcAnn,
  );
  return (
    <>
      <Plot
        height={380}
        data={[
          ...radiusLines,
          ...(bg ? [{ type: "scattergl", mode: "markers", x: bg.teff, y: bg.loglum, marker: { size: 2, color: p.muted, opacity: 0.5 }, name: `DR4 sample (${bg.teff.length.toLocaleString()})`, hoverinfo: "skip" }] : []),
          ...(T != null && L != null && L > 0
            ? [
                {
                  type: "scatter",
                  mode: "markers",
                  x: [T],
                  y: [Math.log10(L)],
                  error_x: tLo != null && tHi != null ? { type: "data", symmetric: false, array: [tHi - T], arrayminus: [T - tLo], color: p.s[1], thickness: 1.2 } : undefined,
                  error_y: lLo != null && lHi != null && lLo > 0 ? { type: "data", symmetric: false, array: [Math.log10(lHi) - Math.log10(L)], arrayminus: [Math.log10(L) - Math.log10(lLo)], color: p.s[1], thickness: 1.2 } : undefined,
                  marker: { size: 15, symbol: "star", color: p.s[1], line: { color: p.surface, width: 2 } },
                  name: "This source",
                  hovertemplate: "Teff %{x:.0f} K, log L %{y:.3f}<extra></extra>",
                },
              ]
            : []),
        ]}
        layout={{
          xaxis: { title: { text: "Teff (GSP-Phot) [K]" }, type: "log", range: [Math.log10(40000), Math.log10(2500)], tickvals: [40000, 20000, 10000, 7000, 5000, 4000, 3000], ticktext: ["40k", "20k", "10k", "7k", "5k", "4k", "3k"] },
          yaxis: { title: { text: "log L / L☉ (FLAME)" }, range: [-4.5, 6] },
          ...regions,
          legend: { y: -0.22, yanchor: "top" },
        }}
      />
      {(T == null || L == null) && <div className="note">No FLAME luminosity with a GSP-Phot Teff for this source; only the background is shown.</div>}
    </>
  );
}

function EpochAps({ rvsEp, xpEp, rvs, xp }: { rvsEp: Row[]; xpEp: Row[]; rvs: Row | null; xp: Row | null }) {
  const p = palette();
  const panels = useMemo(() => {
    const yr = (r: Row) => {
      const t = num(r.observation_time);
      return t == null ? null : gaiaTimeToJyear(obmtNsToGaiaTime(t));
    };
    const series = (rows: Row[], col: string, lo?: string, hi?: string) => {
      const pts = rows
        .map((r) => ({ t: yr(r), v: num(r[col]), lo: lo ? num(r[lo]) : null, hi: hi ? num(r[hi]) : null }))
        .filter((q): q is { t: number; v: number; lo: number | null; hi: number | null } => q.t != null && q.v != null)
        .sort((a, b) => a.t - b.t);
      return pts;
    };
    type Ref = { lo: number | null; hi: number | null; text: string };
    const out: Array<{ label: string; pts: ReturnType<typeof series>; ref: number | null; color: string; symbol: string; refInfo: Ref }> = [];
    const add = (label: string, pts: ReturnType<typeof series>, ref: number | null, i: number, symbol: string, refInfo: Ref = { lo: null, hi: null, text: "" }) => {
      if (pts.length) out.push({ label, pts, ref, color: p.s[i], symbol, refInfo });
    };
    // Presentation only: the combined-spectrum value and its published interval, for the reference line/band.
    const comb = (row: Row | null, col: string): Ref => {
      const v = num(row?.[col]);
      return { lo: num(row?.[`${col}_lower`]), hi: num(row?.[`${col}_upper`]), text: v == null ? "" : `combined ${fmt(v, 4)}` };
    };
    add("Teff GSP-Spec [K]", series(rvsEp, "teff_gspspec", "teff_gspspec_lower", "teff_gspspec_upper"), num(rvs?.teff_gspspec), 0, "circle", comb(rvs, "teff_gspspec"));
    add("log g GSP-Spec", series(rvsEp, "logg_gspspec", "logg_gspspec_lower", "logg_gspspec_upper"), num(rvs?.logg_gspspec), 0, "circle", comb(rvs, "logg_gspspec"));
    add("[M/H] GSP-Spec", series(rvsEp, "mh_gspspec", "mh_gspspec_lower", "mh_gspspec_upper"), num(rvs?.mh_gspspec), 0, "circle", comb(rvs, "mh_gspspec"));
    add("ΔRV GSP-Spec [km/s]", series(rvsEp, "delta_rv_gspspec"), 0, 2, "diamond", { lo: null, hi: null, text: "0 = no shift" });
    add("Teff ESP-UCD [K]", series(xpEp, "teff_espucd"), num(xp?.teff_espucd), 1, "square", comb(xp, "teff_espucd"));
    add("Hα EW ESP-UCD [nm]", series(xpEp, "ew_espucd_halpha"), null, 3, "triangle-up");
    return out;
  }, [rvsEp, xpEp, rvs, xp, p.s]);

  if (!rvsEp.length && !xpEp.length) return <div className="empty">No per-epoch parameters are published for this source (ap_rvs_epoch / ap_xp_epoch).</div>;
  if (!panels.length) return <div className="empty">Epoch rows exist but carry no parameter values.</div>;

  const n = panels.length;
  const gap = 0.06;
  const h = (1 - gap * (n - 1)) / n;
  const layout: Record<string, unknown> = { showlegend: false, margin: { l: 64, r: panels.some((pn) => pn.refInfo.text) ? 64 : 16, t: 8, b: 44 } };
  const data: Record<string, unknown>[] = [];
  const parts: AnnParts[] = [];
  panels.forEach((pn, i) => {
    const ax = i === 0 ? "" : String(i + 1);
    const top = 1 - i * (h + gap);
    layout[`yaxis${ax}`] = { domain: [top - h, top], title: { text: pn.label, font: { size: 10 } }, zeroline: false };
    layout[`xaxis${ax}`] = { anchor: `y${ax}`, matches: i === 0 ? undefined : "x", showticklabels: i === n - 1, title: i === n - 1 ? { text: "epoch [yr] (from OBMT, ±minutes)" } : undefined };
    const hasErr = pn.pts.some((q) => q.lo != null && q.hi != null);
    data.push({
      type: "scatter",
      mode: "markers",
      x: pn.pts.map((q) => q.t),
      y: pn.pts.map((q) => q.v),
      xaxis: `x${ax}`,
      yaxis: `y${ax}`,
      marker: { size: 6, color: pn.color, symbol: pn.symbol },
      error_y: hasErr ? { type: "data", symmetric: false, array: pn.pts.map((q) => (q.hi != null ? q.hi - q.v : 0)), arrayminus: pn.pts.map((q) => (q.lo != null ? q.v - q.lo : 0)), color: p.grid, thickness: 1, width: 0 } : undefined,
      hovertemplate: `%{x:.3f}: %{y:.4g}<extra>${pn.label}</extra>`,
    });
    if (pn.ref != null) {
      const xs = [pn.pts[0].t, pn.pts[pn.pts.length - 1].t];
      data.push({ type: "scatter", mode: "lines", x: xs, y: [pn.ref, pn.ref], xaxis: `x${ax}`, yaxis: `y${ax}`, line: { color: p.text2, width: 1, dash: "dash" }, hoverinfo: "skip" });
      const { lo, hi, text } = pn.refInfo;
      parts.push(
        ann(
          lo != null && hi != null && hi > lo && band("y", lo, hi, undefined, { xref: `x${ax}`, yref: `y${ax}`, opacity: 0.08 }),
          // in the right margin, so it never covers late epochs
          !!text && { annotations: [{ ...label(1, pn.ref, text.replace(" ", "<br>"), { xref: `x${ax} domain`, yref: `y${ax}`, xanchor: "left", yanchor: "middle", size: 9 }).annotations![0], xshift: 4, align: "left" }] },
        ),
      );
    }
    // Number of epochs in each panel, top-left of the panel.
    parts.push(corner(`${pn.pts.length} epoch${pn.pts.length === 1 ? "" : "s"}`, "top-left", { xref: `x${ax}`, yref: `y${ax}`, size: 9 }));
  });
  Object.assign(layout, ann(...parts));
  return (
    <>
      <Plot height={Math.max(260, 120 * n + 60)} data={data} layout={layout} />
      <div className="note">
        {rvsEp.length} RVS and {xpEp.length} XP epochs. Times are converted from on-board mission time (OBMT); dashed lines show the combined-spectrum value
        {panels.some((pn) => pn.refInfo.lo != null && pn.refInfo.hi != null) ? " and the shaded band its published lower–upper interval" : ""}.
        {panels.some((pn) => pn.pts.some((q) => q.lo != null && q.hi != null)) ? " Grey bars on the points are the per-epoch lower–upper bounds." : ""} Scatter of single-transit values
        around the combined value reflects their lower S/N and, in some stars, real variability (e.g. pulsation).
        {panels.some((pn) => pn.label.startsWith("ΔRV")) ? " ΔRV is a per-epoch velocity offset, so 0 means none." : ""}
      </div>
    </>
  );
}
