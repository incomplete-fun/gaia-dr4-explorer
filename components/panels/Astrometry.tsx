"use client";

import { useAnalysisValue } from "@/lib/client/analysisView";

import { useMemo } from "react";
import type { SourceData } from "@/lib/client/useSourceData";
import { fmt, jyearToGaiaTime, gaiaTimeToJyear, K_KMS, num, pm, skyPath, uvw, wls, thieleInnesOffset, thieleInnesFromRow, median, withUnit } from "@/lib/astro";
import { epochAstrometry } from "@/lib/products";
import { Card, Gate, KV, Tile, RowsTable, Toggle } from "../ui";
import Plot, { palette } from "../Plot";
import { ann, band, corner, hline, label, vline, arrow, hexA, type AnnParts } from "../annot";
import type { Row } from "@/lib/types";
import { useBackground, type QualityBg } from "@/lib/client/background";

/* eslint-disable @typescript-eslint/no-explicit-any */
type AnyObj = Record<string, any>;

/** Plotly positions annotations on a log axis in log10 units, while shapes use data units. Convert the
 *  annotation y of the given (log-scaled) y axes so helper labels land next to their lines. */
function logY(a: { shapes: AnyObj[]; annotations: AnyObj[] }, axes: string[]) {
  for (const an of a.annotations) if (axes.includes(an.yref ?? "y") && typeof an.y === "number" && an.y > 0) an.y = Math.log10(an.y);
  return a;
}

/** vline with its bottom label on the given side of the line (the helper's xshift assumes the left anchor). */
function vlineSide(x: number, text: string, side: "left" | "right", dash: "dot" | "dash" = "dot") {
  const v = vline(x, text, { at: "bottom", xanchor: side, dash });
  if (side === "right") v.annotations![0].xshift = -3;
  return v;
}

/** Compass direction (8 points) for a position angle east of north. */
function compass(pa: number) {
  return ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round((((pa % 360) + 360) % 360) / 45) % 8];
}

/** Running median of y in bins of x (bins with fewer than minN points are skipped). */
function runningMedian(x: number[], y: (number | null)[], lo: number, hi: number, step: number, minN = 15) {
  const nb = Math.ceil((hi - lo) / step);
  const bins: number[][] = Array.from({ length: nb }, () => []);
  for (let i = 0; i < x.length; i++) {
    const v = y[i];
    if (v == null || !Number.isFinite(v) || !Number.isFinite(x[i])) continue;
    const k = Math.floor((x[i] - lo) / step);
    if (k >= 0 && k < nb) bins[k].push(v);
  }
  const xs: number[] = [];
  const ys: number[] = [];
  bins.forEach((b, k) => {
    if (b.length >= minN) {
      xs.push(lo + (k + 0.5) * step);
      ys.push(median(b));
    }
  });
  return { x: xs, y: ys };
}

/** Value of a binned curve at x (nearest bin centre), or null if x is outside it. */
function curveAt(c: { x: number[]; y: number[] }, x: number | null, step: number) {
  if (x == null || !c.x.length) return null;
  let best = -1;
  let bd = Infinity;
  c.x.forEach((xi, i) => {
    const dd = Math.abs(xi - x);
    if (dd < bd) {
      bd = dd;
      best = i;
    }
  });
  return bd <= step ? c.y[best] : null;
}

const PARAMS = ["ra", "dec", "parallax", "pmra", "pmdec", "pseudocolour"] as const;
const LABELS: Record<string, string> = { ra: "α", dec: "δ", parallax: "ϖ", pmra: "μα*", pmdec: "μδ", pseudocolour: "ν̂eff" };

function corrMatrix(gs: Row) {
  const n = PARAMS.length;
  const M: (number | null)[][] = [];
  for (let i = 0; i < n; i++) {
    M.push([]);
    for (let j = 0; j < n; j++) {
      if (i === j) M[i].push(1);
      else {
        const a = PARAMS[Math.min(i, j)];
        const b = PARAMS[Math.max(i, j)];
        M[i].push(num(gs[`${a}_${b}_corr`]));
      }
    }
  }
  const keep = PARAMS.map((p, i) => M[i].some((v, j) => j !== i && v != null));
  const idx = PARAMS.map((_, i) => i).filter((i) => keep[i]);
  return { labels: idx.map((i) => LABELS[PARAMS[i]]), z: idx.map((i) => idx.map((j) => M[i][j])) };
}

/** Distance posterior with an exponentially decreasing space density prior (Bailer-Jones 2015). */
function distancePosterior(plx: number, sig: number, L = 1350) {
  // Grid bounded by ±8σ in parallax so nearby stars (e.g. ϖ ≈ 768 mas) are resolved as well as distant ones.
  const rmax = Math.max(50000, 5 * L);
  const rlo = plx + 8 * sig > 0 ? 1000 / (plx + 8 * sig) : 0;
  const rhi = plx - 8 * sig > 0 ? Math.min(rmax, 1000 / (plx - 8 * sig)) : rmax;
  const n = 3000;
  const dr = (rhi - rlo) / n;
  const r: number[] = [];
  const p: number[] = [];
  for (let i = 1; i <= n; i++) {
    const ri = rlo + dr * i;
    const like = Math.exp(-0.5 * ((plx - 1000 / ri) / sig) ** 2);
    r.push(ri);
    p.push(ri * ri * Math.exp(-ri / L) * like);
  }
  const s = p.reduce((a, b) => a + b, 0);
  if (!(s > 0)) return null;
  const pn = p.map((v) => v / s);
  let c = 0;
  const q = (x: number) => {
    c = 0;
    for (let i = 0; i < n; i++) {
      c += pn[i];
      if (c >= x) return r[i];
    }
    return r[n - 1];
  };
  const mode = r[pn.indexOf(Math.max(...pn))];
  // trim the plotting range to where the posterior lives
  const lo = q(0.001);
  const hi = q(0.999);
  const sel = r.map((ri, i) => [ri, pn[i]] as const).filter(([ri]) => ri >= lo * 0.8 && ri <= hi * 1.2);
  return { r: sel.map((x) => x[0]), p: sel.map((x) => x[1] / dr), mode, q16: q(0.16), q50: q(0.5), q84: q(0.84) };
}

export default function Astrometry({ d }: { d: SourceData }) {
  const gs = d.row("gaia_source");
  const p = palette();
  if (!gs) return <Gate st={d.tables["gaia_source"]} label="gaia_source" onRetry={() => d.loadTable("gaia_source")} absent="No gaia_source row." children={() => null} />;

  const plx = num(gs.parallax);
  const eplx = num(gs.parallax_error);
  const bias = num(gs.tentative_parallax_bias) ?? 0;
  const plxc = plx != null ? plx - bias : null;
  const pmra = num(gs.pmra);
  const pmdec = num(gs.pmdec);
  const rv = num(gs.radial_velocity);
  const vt = plxc && plxc > 0 && num(gs.pm) != null ? (K_KMS * num(gs.pm)!) / plxc : null;
  const space = plxc && plxc > 0 && pmra != null && pmdec != null && rv != null ? uvw(num(gs.ra)!, num(gs.dec)!, plxc, pmra, pmdec, rv) : null;

  return (
    <div className="grid">
      <div className="span-12">
        <div className="tiles">
          <Tile k="Parallax (corrected)" v={fmt(plxc, 4)} unit="mas" e={`raw ${pm(plx, eplx)} · bias ${fmt(bias, 3)}`} />
          <Tile k="ϖ / σϖ" v={fmt(gs.parallax_over_error, 4)} />
          <Tile k="μα*" v={pm(pmra, gs.pmra_error)} unit="mas/yr" />
          <Tile k="μδ" v={pm(pmdec, gs.pmdec_error)} unit="mas/yr" />
          <Tile k="Tangential velocity" v={vt != null ? vt.toFixed(1) : "—"} unit="km/s" e="4.74 μ / ϖ" />
          {space && <Tile k="U, V, W (helio.)" v={`${space.U.toFixed(1)}, ${space.V.toFixed(1)}, ${space.W.toFixed(1)}`} unit="km/s" e="U → GC, V → rotation, W → NGP" />}
          <Tile k="RUWE" v={fmt(gs.ruwe, 4)} e={`excess noise ${fmt(gs.astrometric_excess_noise, 3)} mas`} />
          <Tile k="Observations" v={fmt(gs.astrometric_n_good_obs_al)} e={`${gs.astrometric_matched_transits ?? "?"} transits · ${gs.visibility_periods_used ?? "?"} visibility periods`} />
        </div>
      </div>

      <Card title="Parallax and distance" hint="Likelihood of the bias-corrected parallax and a distance posterior with an exponentially decreasing space-density prior (L = 1.35 kpc). The posterior is prior × likelihood: with a precise parallax it peaks near 1/ϖ; with a poor one it is pulled toward the prior." className="span-6">
        <ParallaxPlot plx={plxc} sig={eplx} />
      </Card>

      <Card title="Proper motion" hint="Proper-motion vector (from μ = 0 to the measured motion) with its 1σ and 3σ error ellipses, oriented by pmra_pmdec_corr. In two dimensions these contain about 39% and 99% of the probability." className="span-6">
        <PmPlot gs={gs} />
      </Card>

      <Card title="Predicted apparent path on the sky" hint="Parallax wobble + proper motion over the DR4 observing window (2014.6–2020.1), relative to the reference-epoch position. The yearly loop is the parallax ellipse; the drift between loops is the proper motion." className="span-6">
        <SkyPathPlot gs={gs} plx={plxc} />
      </Card>

      <Card title="Correlation matrix of the astrometric solution" hint="Off-diagonal correlation coefficients ρ between the errors of the fitted parameters, from gaia_source. Red: errors tend to have the same sign; blue: opposite sign; grey: independent." className="span-6">
        {(() => {
          const { labels, z } = corrMatrix(gs);
          const strong = z.flatMap((r, i) => r.map((v, j) => (j > i && v != null && Math.abs(v) >= 0.5 ? `${labels[i]}–${labels[j]} (${v.toFixed(2)})` : null))).filter(Boolean);
          return (
            <>
            <Plot
              height={340}
              data={[
                {
                  type: "heatmap",
                  x: labels,
                  y: labels,
                  z,
                  zmin: -1,
                  zmax: 1,
                  colorscale: [
                    [0, "#1757ac"],
                    [0.5, p.grid],
                    [1, "#dc3c3d"],
                  ],
                  text: z.map((r) => r.map((v) => (v == null ? "" : v.toFixed(2)))),
                  texttemplate: "%{text}",
                  hovertemplate: "%{y} × %{x}: %{z:.3f}<extra></extra>",
                  colorbar: {
                    thickness: 10,
                    len: 0.9,
                    title: { text: "ρ", font: { color: p.text2, size: 12 } },
                    tickvals: [-1, -0.5, 0, 0.5, 1],
                    ticktext: ["−1 anti-correlated", "−0.5", "0 independent", "+0.5", "+1 correlated"],
                    tickfont: { color: p.text2, size: 10 },
                  },
                },
              ]}
              layout={{ yaxis: { autorange: "reversed" }, margin: { l: 50, r: 10, t: 10, b: 40 } }}
            />
            <p className="note">
              How to read: each cell is the correlation between the errors of the row and column parameters; the matrix is symmetric and the diagonal is 1 by definition. |ρ| near 0 means the
              two uncertainties are independent; |ρ| ≳ 0.5 means an error in one is largely mirrored in the other, so they should not be treated separately (e.g. when propagating to
              distance or velocity). {strong.length ? `Strongly coupled here: ${strong.join(", ")}.` : "No pair here has |ρ| ≥ 0.5."}
            </p>
            </>
          );
        })()}
      </Card>

      <Card title="Epoch astrometry" hint="Per-CCD along-scan (AL) positions from DataLink EPOCH_ASTROMETRY. Gaia measures each transit precisely only along its scan direction; the 5 astrometric parameters come from combining many scans at different angles and times." className="span-12">
        <Gate st={d.datalink["EPOCH_ASTROMETRY"]} label="epoch astrometry" onRetry={() => d.loadDatalink("EPOCH_ASTROMETRY")} absent="No epoch astrometry is published for this source.">
          {(dl) => <EpochAstrometry d={d} gs={gs} obsRaw={dl} />}
        </Gate>
      </Card>

      <Card title="Astrometric quality in context" hint="This source against a random sample of 25 000 DR4 stars: RUWE and parallax uncertainty as functions of G magnitude. The dotted curve is the sample median in 0.5-mag bins, i.e. what is typical at each brightness." className="span-12">
        <QualityContext gs={gs} />
      </Card>

      <Card title="Astrometric quality" className="span-6">
        <KV
          items={[
            ["astrometry_origin", String(gs.astrometry_origin ?? "—")],
            ["astrometric_params", fmt(gs.astrometric_params)],
            ["ref_epoch", `J${String(gs.ref_epoch ?? "—")}`],
            ["ra_error / dec_error", `${fmt(gs.ra_error, 3)} / ${fmt(gs.dec_error, 3)} mas`],
            ["astrometric_sigma5d_max", withUnit(fmt(gs.astrometric_sigma5d_max, 3), "mas")],
            ["astrometric_gof_al", fmt(gs.astrometric_gof_al, 4)],
            ["astrometric_chi2_al", fmt(gs.astrometric_chi2_al, 5)],
            ["astrometric_excess_noise", withUnit(fmt(gs.astrometric_excess_noise, 3), "mas")],
            ["ipd_gof_harmonic_amplitude", fmt(gs.ipd_gof_harmonic_amplitude, 3)],
            ["ipd_frac_multi_peak", withUnit(fmt(gs.ipd_frac_multi_peak), "%")],
            ["ipd_frac_odd_win", withUnit(fmt(gs.ipd_frac_odd_win), "%")],
            ["pseudocolour", `${pm(gs.pseudocolour, gs.pseudocolour_error)} μm⁻¹`],
            ["nu_eff_used_in_astrometry", withUnit(fmt(gs.nu_eff_used_in_astrometry, 4), "μm⁻¹")],
            ["rv_used_in_astrometry", withUnit(fmt(gs.rv_used_in_astrometry, 4), "km/s")],
            ["blended", fmt(gs.blended)],
          ]}
        />
      </Card>

      <Card title="Gaia DR3 counterpart(s)" hint="From gaiadr4.dr3_neighbourhood." className="span-6">
        {d.rows("dr3_neighbourhood").length ? (
          <RowsTable table={d.table("dr3_neighbourhood")!} />
        ) : (
          <Gate st={d.tables["dr3_neighbourhood"]} label="dr3_neighbourhood" absent="No DR3 neighbourhood entry." children={() => <div className="empty">No DR3 neighbourhood entry.</div>} />
        )}
      </Card>
    </div>
  );
}

const L_PRIOR = 1350; // pc, length scale of the distance prior used by distancePosterior()

function ParallaxPlot({ plx, sig }: { plx: number | null; sig: number | null }) {
  const p = palette();
  const [view, setView] = useAnalysisValue("distanceView", "dist", ["dist", "plx"]);
  const post = useMemo(() => (plx != null && sig ? distancePosterior(plx, sig, L_PRIOR) : null), [plx, sig]);
  if (plx == null || !sig) return <div className="empty">No parallax (2-parameter solution).</div>;
  const snr = plx / sig;
  const toggle = <Toggle options={[["dist", "Distance posterior"], ["plx", "Parallax likelihood"]]} value={view} onChange={setView} />;
  if (view === "plx") {
    const xs = Array.from({ length: 300 }, (_, i) => plx - 5 * sig + (10 * sig * i) / 299);
    const peak = 1 / (sig * Math.sqrt(2 * Math.PI));
    const zeroIn = plx - 5 * sig < 0 && plx + 5 * sig > 0;
    return (
      <>
        {toggle}
        <Plot
          height={300}
          data={[
            {
              type: "scatter",
              mode: "lines",
              x: xs,
              y: xs.map((x) => Math.exp(-0.5 * ((x - plx) / sig) ** 2) / (sig * Math.sqrt(2 * Math.PI))),
              line: { color: p.s[0], width: 2 },
              fill: "tozeroy",
              fillcolor: "rgba(51,140,237,0.15)",
              name: "N(ϖ, σϖ)",
              hovertemplate: "ϖ=%{x:.4f} mas<extra></extra>",
            },
          ]}
          layout={{
            showlegend: false,
            xaxis: { title: { text: "parallax [mas]" } },
            yaxis: { title: { text: "density" }, range: [0, peak * 1.35] },
            ...ann(
              band("x", plx - sig, plx + sig, "±1σ (68%)", { labelAt: "middle" }),
              // the two bottom labels extend away from each other
              vlineSide(plx, `ϖ = ${fmt(plx, 4)} mas`, zeroIn && plx < 0 ? "right" : "left"),
              zeroIn && vlineSide(0, "ϖ = 0", plx < 0 ? "left" : "right", "dash"),
              corner(`ϖ/σϖ = ${snr.toFixed(1)}`, "top-right"),
            ),
          }}
        />
        <p className="note">
          How to read: the curve is the Gaussian measurement of the bias-corrected parallax (width σϖ = {fmt(sig, 3)} mas). Parallax is measured, distance is inferred: {plx > 0 ? `1/ϖ = ${fmt(1000 / plx, 4)} pc` : "1/ϖ is undefined for ϖ ≤ 0"}
          {zeroIn ? ". Zero and negative parallaxes lie within 5σ, so 1/ϖ is not a usable distance." : snr < 5 ? ", but with ϖ/σϖ < 5 the inverse is biased; prefer the posterior." : "."}
        </p>
      </>
    );
  }
  if (!post) return <>{toggle}<div className="empty">The distance posterior could not be computed.</div></>;
  const peak = Math.max(...post.p);
  const r0 = post.r[0];
  const r1 = post.r[post.r.length - 1];
  const prior = post.r.map((r) => (r * r * Math.exp(-r / L_PRIOR)) / (2 * L_PRIOR ** 3));
  const priorMax = Math.max(...prior);
  const showPrior = priorMax > 0.03 * peak;
  const inv = plx > 0 ? 1000 / plx : null;
  const invIn = inv != null && inv >= r0 && inv <= r1;
  // Labels for the mode / median / 1/ϖ lines are stacked in the head-room above the curve so they never overlap,
  // even when the three values coincide (precise parallaxes).
  const ytop = peak * 1.7;
  // enough significant digits that the interval ends differ (Proxima's is ~0.00003 pc wide)
  const nd = Math.min(8, Math.max(4, Math.ceil(Math.log10(post.q50 / Math.max(post.q84 - post.q16, 1e-12))) + 2));
  const right = (x: number) => x > r0 + 0.6 * (r1 - r0);
  const tag = (x: number, text: string, y: number, dash: "dot" | "dash" | "solid"): AnnParts => ({
    shapes: [{ type: "line", xref: "x", yref: "y", x0: x, x1: x, y0: 0, y1: y * ytop, line: { color: p.text2, width: 1, dash } }],
    annotations: [{ xref: "x", yref: "y domain", x, y, yanchor: "middle", xanchor: right(x) ? "right" : "left", xshift: right(x) ? -3 : 3, text, showarrow: false, font: { size: 10, color: p.text2 }, bgcolor: hexA(p.surface, 0.75), borderpad: 2 }],
  });
  // fraction of the y domain for a given data height
  const yf = (v: number) => v / ytop;
  const regime = plx <= 0 || snr < 5 ? "prior-dominated: the median and interval depend on the assumed L" : snr < 10 ? "the prior shifts the posterior noticeably" : "the parallax dominates; the prior barely matters";
  return (
    <>
      {toggle}
      <Plot
        height={300}
        data={[
          {
            type: "scatter",
            mode: "lines",
            x: post.r,
            y: post.p,
            line: { color: p.s[0], width: 2 },
            fill: "tozeroy",
            fillcolor: "rgba(51,140,237,0.15)",
            name: "posterior",
            hovertemplate: "r=%{x:.0f} pc<extra></extra>",
          },
          ...(showPrior
            ? [{ type: "scatter", mode: "lines", x: post.r, y: prior, line: { color: p.text2, width: 1, dash: "dash" }, name: "prior", hovertemplate: "prior at r=%{x:.0f} pc<extra></extra>" }]
            : []),
        ]}
        layout={{
          showlegend: false,
          xaxis: { title: { text: "distance [pc]" }, range: [r0, r1] },
          yaxis: { title: { text: "probability density [1/pc]" }, range: [0, ytop] },
          ...ann(
            band("x", post.q16, post.q84),
            {
              shapes: [
                { type: "line", xref: "x", yref: "y", x0: post.q16, x1: post.q84, y0: peak * 1.08, y1: peak * 1.08, line: { color: p.text2, width: 1 } },
                { type: "line", xref: "x", yref: "y", x0: post.q16, x1: post.q16, y0: peak * 1.04, y1: peak * 1.12, line: { color: p.text2, width: 1 } },
                { type: "line", xref: "x", yref: "y", x0: post.q84, x1: post.q84, y0: peak * 1.04, y1: peak * 1.12, line: { color: p.text2, width: 1 } },
              ],
              annotations: [
                { xref: "x", yref: "y", x: (post.q16 + post.q84) / 2, y: peak * 1.12, yanchor: "bottom", text: `68% interval ${fmt(post.q16, nd)}–${fmt(post.q84, nd)} pc`, showarrow: false, font: { size: 10, color: p.text2 }, bgcolor: hexA(p.surface, 0.75), borderpad: 2 },
              ],
            },
            tag(post.mode, `mode ${fmt(post.mode, nd)} pc`, yf(peak * 1.62), "dot"),
            tag(post.q50, `median ${fmt(post.q50, nd)} pc`, yf(peak * 1.48), "solid"),
            invIn && tag(inv!, `1/ϖ ${fmt(inv, nd)} pc`, yf(peak * 1.34), "dash"),
            !invIn && corner(inv != null ? `1/ϖ = ${fmt(inv, 4)} pc (off scale)` : "ϖ ≤ 0: 1/ϖ undefined", "top-right"),
            showPrior &&
              label(post.r[Math.floor(post.r.length * 0.88)], prior[Math.floor(post.r.length * 0.88)], `prior, L = ${L_PRIOR / 1000} kpc`, { yanchor: "bottom", xanchor: "right" }),
          ),
        }}
      />
      <p className="note">
        median {fmt(post.q50, nd)} pc · 68% interval {fmt(post.q16, nd)}–{fmt(post.q84, nd)} pc · mode {fmt(post.mode, nd)} pc · naive 1/ϖ = {inv != null ? fmt(inv, nd) + " pc" : "undefined"}.
        How to read: shaded = 16th–84th percentile; ϖ/σϖ = {snr.toFixed(1)}, so {regime}.{" "}
        {showPrior ? "The dashed curve is the prior alone (density of stars with distance before measuring ϖ)." : "The prior is too flat to show on this scale."}
      </p>
    </>
  );
}

function PmPlot({ gs }: { gs: Row }) {
  const p = palette();
  const a = num(gs.pmra);
  const b = num(gs.pmdec);
  const ea = num(gs.pmra_error);
  const eb = num(gs.pmdec_error);
  const rho = num(gs.pmra_pmdec_corr) ?? 0;
  if (a == null || b == null || ea == null || eb == null) return <div className="empty">No proper motion.</div>;
  const ellipse = (k: number) => {
    // eigen-decomposition of the 2x2 covariance
    const sxx = ea * ea, syy = eb * eb, sxy = rho * ea * eb;
    const tr = sxx + syy, det = sxx * syy - sxy * sxy;
    const l1 = tr / 2 + Math.sqrt((tr * tr) / 4 - det);
    const l2 = tr / 2 - Math.sqrt((tr * tr) / 4 - det);
    const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    const xs: number[] = [], ys: number[] = [];
    for (let i = 0; i <= 100; i++) {
      const t = (2 * Math.PI * i) / 100;
      const u = k * Math.sqrt(l1) * Math.cos(t);
      const v = k * Math.sqrt(Math.max(l2, 0)) * Math.sin(t);
      xs.push(a + u * Math.cos(ang) - v * Math.sin(ang));
      ys.push(b + u * Math.sin(ang) + v * Math.cos(ang));
    }
    return { xs, ys };
  };
  const e1 = ellipse(1);
  const e3 = ellipse(3);
  const R = Math.max(Math.hypot(a, b), 5 * Math.max(ea, eb)) * 1.25;
  const mu = Math.hypot(a, b);
  const pa = (((Math.atan2(a, b) * 180) / Math.PI) + 360) % 360;
  // Notes go in the corners on the side away from the vector (east = +μα* is drawn on the left).
  const side = a > 0 ? "right" : "left";
  const big = 3 * Math.max(ea, eb) > 0.04 * R; // are the ellipses visible at this scale?
  const top = (e: { xs: number[]; ys: number[] }) => {
    const i = e.ys.indexOf(Math.max(...e.ys));
    return [e.xs[i], e.ys[i]] as const;
  };
  const [t1x, t1y] = top(e1);
  const [t3x, t3y] = top(e3);
  const tip = arrow(0, 0, a, b, "", { color: p.s[0], width: 2 });
  tip.annotations![0].standoff = 6;
  // origin label on the side away from the vector (x axis is reversed: +μα* is drawn on the left)
  const origin = label(0, 0, "μ = 0 (no motion)", { yanchor: b < 0 ? "bottom" : "top", xanchor: a < 0 ? "right" : "left" });
  origin.annotations![0].yshift = b < 0 ? 5 : -5;
  origin.annotations![0].xshift = a < 0 ? -5 : 5;
  const annots = ann(
    mu > 0.05 * R && tip,
    origin,
    corner(`|μ| = ${fmt(mu, 4)} mas/yr<br>toward PA ${pa.toFixed(1)}° (${compass(pa)})`, `top-${side}` as "top-left" | "top-right"),
    big
      ? ann(
          label(t1x, t1y, "1σ", { arrow: true, ax: a > 0 ? 30 : -30, ay: -18 }),
          label(t3x, t3y, "3σ", { arrow: true, ax: a > 0 ? 30 : -30, ay: -18 }),
        )
      : corner(`1σ / 3σ ellipses are smaller than the marker:<br>σμα* = ${fmt(ea, 2)}, σμδ = ${fmt(eb, 2)} mas/yr`, `bottom-${side}` as "bottom-left" | "bottom-right"),
  );
  return (
    <>
      <Plot
        height={330}
        data={[
          { type: "scatter", mode: "lines", x: [0, a], y: [0, b], line: { color: p.s[0], width: 2 }, name: "μ vector", hoverinfo: "skip" },
          { type: "scatter", mode: "lines", x: e3.xs, y: e3.ys, line: { color: p.s[0], width: 1 }, name: "3σ", hoverinfo: "skip", opacity: 0.6 },
          { type: "scatter", mode: "lines", x: e1.xs, y: e1.ys, line: { color: p.s[0], width: 1.5 }, fill: "toself", fillcolor: "rgba(51,140,237,0.2)", name: "1σ", hoverinfo: "skip" },
          { type: "scatter", mode: "markers", x: [a], y: [b], marker: { size: 9, color: p.s[0], line: { color: p.surface, width: 2 } }, name: "μ", hovertemplate: "μα*=%{x:.4f}<br>μδ=%{y:.4f} mas/yr<extra></extra>" },
          { type: "scatter", mode: "markers", x: [0], y: [0], marker: { size: 6, color: p.text2, symbol: "cross" }, name: "origin", hoverinfo: "skip" },
        ]}
        layout={{
          showlegend: false,
          xaxis: { title: { text: "μα* [mas/yr]  (east ←)" }, range: [Math.max(R, a + R / 3), Math.min(-R, a - R / 3)] },
          yaxis: { title: { text: "μδ [mas/yr]" }, range: [Math.min(-R, b - R / 3), Math.max(R, b + R / 3)], scaleanchor: "x", scaleratio: 1 },
          ...annots,
        }}
      />
      <div className="note">
        Position angle of motion {pa.toFixed(1)}° (east of north) · correlation ρ = {rho.toFixed(3)}. How to read: the arrow is the star’s yearly motion on the sky as seen from the
        Sun, drawn as on the sky (north up, east left). A tilted ellipse means the μα* and μδ errors are correlated.
      </div>
    </>
  );
}

function SkyPathPlot({ gs, plx }: { gs: Row; plx: number | null }) {
  const p = palette();
  const ra = num(gs.ra);
  const dec = num(gs.dec);
  const ref = num(gs.ref_epoch) ?? 2017.5;
  const pmra = num(gs.pmra) ?? 0;
  const pmdec = num(gs.pmdec) ?? 0;
  const T0 = 2014.57;
  const T1 = 2020.05;
  const data = useMemo(() => {
    if (ra == null || dec == null) return null;
    const path = skyPath(ra, dec, Math.max(plx ?? 0, 0), pmra, pmdec, ref, T0, T1);
    return path;
  }, [ra, dec, plx, pmra, pmdec, ref]);
  // Parallax-only displacement over one year: the parallax ellipse around the barycentric reference position.
  const ell = useMemo(() => (ra != null && dec != null && plx != null && plx > 0 ? skyPath(ra, dec, plx, 0, 0, ref, ref - 0.5, ref + 0.5, 200) : null), [ra, dec, plx, ref]);
  if (!data) return <div className="empty">No position.</div>;
  const n = data.t.length;
  const xs = data.dra;
  const ys = data.ddec;
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1e-9);
  // integer-year tick marks along the path
  const yearIdx: number[] = [];
  for (let y = Math.ceil(T0); y <= Math.floor(T1); y++) yearIdx.push(Math.round(((y - T0) / (T1 - T0)) * (n - 1)));
  // parallax ellipse and its semi-major axis (≈ ϖ: Gaia orbits ~1.01 au from the Sun)
  let semi: { x: number; y: number; r: number } | null = null;
  if (ell) {
    let best = 0;
    ell.dra.forEach((x, i) => {
      if (Math.hypot(x, ell.ddec[i]) > Math.hypot(ell.dra[best], ell.ddec[best])) best = i;
    });
    semi = { x: ell.dra[best], y: ell.ddec[best], r: Math.hypot(ell.dra[best], ell.ddec[best]) };
  }
  const showEll = semi != null && semi.r > 0.03 * span;
  // "PM per year" arrow, offset sideways from the path so it does not sit on it
  const mu = Math.hypot(pmra, pmdec);
  const showPm = mu > 0.03 * span;
  const off = Math.max(2.4 * (semi?.r ?? 0), 0.12 * span);
  const nx = mu > 0 ? -pmdec / mu : 0;
  const ny = mu > 0 ? pmra / mu : 0;
  const ax0 = nx * off - pmra / 2;
  const ay0 = ny * off - pmdec / 2;
  const pmArrow = arrow(ax0, ay0, ax0 + pmra, ay0 + pmdec, `μ × 1 yr = ${fmt(mu, 3)} mas`);
  // Anchor the texts so they extend away from the path. On screen (x reversed) the arrow side lies along (−nx, ny);
  // the reference label sits on the opposite side.
  const sideX = (dx: number) => (Math.abs(dx) < 0.3 ? "center" : dx > 0 ? "left" : "right");
  const sideY = (dy: number) => (Math.abs(dy) < 0.3 ? "middle" : dy > 0 ? "bottom" : "top");
  Object.assign(pmArrow.annotations![0], { xanchor: sideX(-nx), yanchor: sideY(ny) });
  // reference label on the opposite side of the path from the PM arrow (pixel offsets; x axis reversed, pixel y down)
  const refLab = label(0, 0, `J${ref} position`, mu > 0 ? { arrow: true, ax: 55 * nx, ay: 55 * ny, xanchor: sideX(nx), yanchor: sideY(-ny) } : { arrow: true, ax: -50, ay: 40 });
  // The ellipse note goes in a corner the path does not cross: on screen (east left) the path runs along (−μα*, μδ).
  const ellCorner: "top-left" | "top-right" = -pmra * pmdec > 0 ? "top-left" : "top-right";
  refLab.annotations![0].standoff = 7;
  return (
    <>
      <Plot
        height={330}
        data={[
          ...(showEll
            ? [{ type: "scatter", mode: "lines", x: ell!.dra, y: ell!.ddec, line: { color: p.text2, width: 1, dash: "dot" }, name: "parallax ellipse", hoverinfo: "name" }]
            : []),
          {
            type: "scatter",
            mode: "lines+markers",
            x: xs,
            y: ys,
            marker: { size: 4, color: data.t, colorscale: p.seq, showscale: true, colorbar: { title: { text: "year" }, thickness: 10 } },
            line: { color: p.grid, width: 1 },
            text: data.t.map((t) => t.toFixed(2)),
            hovertemplate: "%{text}<br>Δα*=%{x:.3f} mas<br>Δδ=%{y:.3f} mas<extra></extra>",
            name: "path",
          },
          {
            type: "scatter",
            mode: "markers+text",
            x: yearIdx.map((i) => xs[i]),
            y: yearIdx.map((i) => ys[i]),
            text: yearIdx.map((i) => String(Math.round(data.t[i]))),
            textposition: "top center",
            textfont: { size: 9, color: p.text2 },
            marker: { size: 6, symbol: "circle-open", color: p.text2 },
            name: "1 Jan",
            hoverinfo: "skip",
          },
          { type: "scatter", mode: "markers", x: [0], y: [0], marker: { size: 10, symbol: "x", color: p.s[1] }, name: `J${ref}`, hoverinfo: "name" },
        ]}
        layout={{
          showlegend: false,
          xaxis: { title: { text: "Δα* [mas] (east ←)" }, autorange: "reversed" },
          yaxis: { title: { text: "Δδ [mas]" }, scaleanchor: "x", scaleratio: 1 },
          ...ann(
            // barycentric track: where the star would be without the parallax wobble
            showPm && {
              shapes: [{ type: "line", xref: "x", yref: "y", x0: pmra * (T0 - ref), y0: pmdec * (T0 - ref), x1: pmra * (T1 - ref), y1: pmdec * (T1 - ref), line: { color: p.text2, width: 1, dash: "dash" }, layer: "below" }],
            },
            showPm && pmArrow,
            showEll && {
              shapes: [{ type: "line", xref: "x", yref: "y", x0: 0, y0: 0, x1: semi!.x, y1: semi!.y, line: { color: p.text2, width: 1 } }],
            },
            refLab,
            showEll && corner(`dotted loop: parallax ellipse<br>semi-major axis ≈ ϖ = ${fmt(plx, 3)} mas`, ellCorner),
          ),
        }}
      />
      <p className="note">
        How to read: the coloured curve is where Gaia sees the star over its DR4 window (open circles mark 1 January of each year). {showPm ? "The dashed line is the barycentric track (proper motion alone); the arrow shows one year of proper motion. " : ""}
        {showEll
          ? "The dotted loop is the parallax ellipse traced each year as Gaia orbits the Sun; its semi-major axis ≈ the parallax ϖ. "
          : plx != null && plx > 0
            ? `The parallax ellipse (semi-major axis ϖ = ${fmt(plx, 3)} mas) is too small to show against the proper motion at this scale. `
            : "No positive parallax, so the path is drawn without the parallax wobble. "}
        Offsets are relative to the catalogue position at the reference epoch J{ref} (×).
      </p>
    </>
  );
}

function EpochAstrometry({ d, gs, obsRaw }: { d: SourceData; gs: Row; obsRaw: Parameters<typeof epochAstrometry>[0] }) {
  const p = palette();
  const ea = useMemo(() => epochAstrometry(obsRaw), [obsRaw]);
  const [mode, setMode] = useAnalysisValue("epochAstrometry", "resid", ["resid", "scan", "raw"]);
  // Astrometric NSS orbit (Thiele–Innes, or Campbell elements converted to Thiele–Innes).
  const orbit = d.rows("nss_two_body_orbit").find((r) => thieleInnesFromRow(r) != null && num(r.period) != null && num(r.t_periastron) != null);
  const ti = orbit ? thieleInnesFromRow(orbit) : null;

  const fit = useMemo(() => {
    if (!ea || !ea.obs.length) return null;
    const ref = jyearToGaiaTime(num(gs.ref_epoch) ?? 2017.5);
    const obs = ea.obs.filter((o) => o.used && Number.isFinite(o.werr) && o.werr > 0);
    if (obs.length < 6) return null;
    const exn = num(gs.astrometric_excess_noise) ?? 0;
    // optional fixed orbit (photocentre) from NSS Thiele-Innes elements
    const orbW = (t: number, th: number) => {
      if (!orbit) return 0;
      const o = { period: num(orbit.period)!, tPeri: ref + num(orbit.t_periastron)!, e: num(orbit.eccentricity) ?? 0 };
      const { dra, ddec } = thieleInnesOffset(t, o, ti!.A, ti!.B, ti!.F, ti!.G);
      const r = (th * Math.PI) / 180;
      return dra * Math.sin(r) + ddec * Math.cos(r);
    };
    const X = obs.map((o) => {
      const r = (o.theta * Math.PI) / 180;
      const tau = (o.t - ref) / 365.25;
      return [Math.sin(r), Math.cos(r), o.pf, tau * Math.sin(r), tau * Math.cos(r)];
    });
    const y = obs.map((o) => o.w - orbW(o.t, o.theta));
    const w = obs.map((o) => 1 / (o.werr * o.werr + exn * exn));
    const sol = wls(X, y, w);
    if (!sol) return null;
    const se = (i: number) => (sol.cov ? Math.sqrt(sol.cov[i][i]) : NaN);
    // residuals including the orbit signal (so the orbit can be overplotted)
    const resid = obs.map((o, i) => sol.resid[i] + orbW(o.t, o.theta));
    return {
      obs,
      resid,
      orbit: obs.map((o) => orbW(o.t, o.theta)),
      plx: [sol.beta[2], se(2)],
      pmra: [sol.beta[3], se(3)],
      pmdec: [sol.beta[4], se(4)],
      rms: Math.sqrt(sol.resid.reduce((s, r) => s + r * r, 0) / sol.resid.length),
      ref,
    };
  }, [ea, gs, orbit]);

  if (!ea || !ea.obs.length) return <div className="empty">The epoch astrometry product contained no usable rows.</div>;

  const years = ea.obs.map((o) => gaiaTimeToJyear(o.t));
  const refYr = num(gs.ref_epoch) ?? 2017.5;
  const nRej = ea.obs.filter((o) => !o.used).length;
  // Split the measurements AGIS did not use into whole rejected transits and single CCDs inside otherwise-used transits
  // (the latter is typically one per transit: a systematic exclusion, not an outlier).
  const byTransit = new Map<string, { n: number; un: number }>();
  for (const o of ea.obs) {
    const b = byTransit.get(o.transit) ?? { n: 0, un: 0 };
    b.n++;
    if (!o.used) b.un++;
    byTransit.set(o.transit, b);
  }
  const rejTransits = [...byTransit.values()].filter((b) => b.n > 1 && b.un === b.n);
  const nRejT = rejTransits.reduce((s, b) => s + b.un, 0);
  const nSingle = nRej - nRejT;
  const unusedText = nRej
    ? `${nRej} of ${ea.obs.length} measurements have used_by_agis_al = false: ${rejTransits.length ? `${rejTransits.length} whole transit${rejTransits.length > 1 ? "s" : ""} (${nRejT} points) rejected` : "no whole transits rejected"}${nSingle ? ` and ${nSingle} single-CCD measurements inside otherwise-used transits (${(nSingle / Math.max(byTransit.size, 1)).toFixed(1)} per transit on average, i.e. a systematic exclusion rather than outliers)` : ""}.`
    : "AGIS used every measurement.";
  const used = ea.obs.map((o, i) => [o, years[i]] as const).filter(([o]) => o.used);
  const rej = ea.obs.map((o, i) => [o, years[i]] as const).filter(([o]) => !o.used);
  // parallax-term guide for the raw view: w = c + ϖ·f_AL, with c the median offset of the used points
  const plxCat = num(gs.parallax);
  const pfs = ea.obs.map((o) => o.pf);
  const guide =
    plxCat != null && used.length
      ? (() => {
          const c = median(used.map(([o]) => o.w - plxCat * o.pf));
          const f0 = Math.min(...pfs);
          const f1 = Math.max(...pfs);
          return { x: [f0, f1], y: [c + plxCat * f0, c + plxCat * f1] };
        })()
      : null;
  // y range from the AGIS-used points, so a single wild outlier does not flatten the plot
  const wUsed = used.map(([o]) => o.w);
  const wLo = wUsed.length ? Math.min(...wUsed) : 0;
  const wHi = wUsed.length ? Math.max(...wUsed) : 1;
  const wPad = Math.max((wHi - wLo) * 0.12, 0.05);
  const nOff = rej.filter(([o]) => o.w < wLo - wPad || o.w > wHi + wPad).length;
  return (
    <>
      <div className="controls" style={{ marginBottom: 8 }}>
        <Toggle
          options={[
            ["resid", "AL residuals vs time"],
            ["scan", "Scan angles"],
            ["raw", "AL position vs parallax factor"],
          ]}
          value={mode}
          onChange={setMode}
        />
        <span>
          {ea.obs.length} CCD measurements · {new Set(ea.obs.map((o) => o.transit)).size} transits · {ea.obs.filter((o) => o.used).length} used by AGIS
        </span>
      </div>
      {mode === "resid" && fit && (
        <>
          <Plot
            height={360}
            data={[
              {
                type: "scattergl",
                mode: "markers",
                x: fit.obs.map((o) => gaiaTimeToJyear(o.t)),
                y: fit.resid,
                error_y: { type: "data", array: fit.obs.map((o) => o.werr), color: p.grid, thickness: 1, width: 0 },
                marker: { size: 4, color: p.s[0], opacity: 0.75 },
                name: "AL residual (per CCD)",
                hovertemplate: "%{x:.4f}<br>%{y:.3f} mas<extra></extra>",
              },
              ...(orbit
                ? [
                    {
                      type: "scattergl",
                      mode: "markers",
                      x: fit.obs.map((o) => gaiaTimeToJyear(o.t)),
                      y: fit.orbit,
                      marker: { size: 5, color: p.s[1], symbol: "diamond-open" },
                      name: `NSS orbit (${orbit.solution_type}) projected on scan`,
                      hovertemplate: "%{x:.4f}<br>orbit %{y:.3f} mas<extra></extra>",
                    },
                  ]
                : []),
            ]}
            layout={{
              xaxis: { title: { text: "epoch [yr]" } },
              yaxis: { title: { text: "AL residual from 5-parameter fit [mas]" } },
              ...ann(
                band("y", -fit.rms, fit.rms, `±RMS ${fit.rms.toFixed(3)} mas${orbit ? " (after removing the orbit)" : ""}`, { labelAt: "end" }),
                hline(0, "0 = perfect fit", { at: "left" }),
                vline(refYr, `reference epoch J${refYr}`, { at: "bottom" }),
              ),
            }}
          />
          <div className="note">
            Fit by this tool to the AGIS-used CCD positions (weights 1/(σ² + excess noise²){orbit ? ", NSS photocentre orbit held fixed" : ""}): ϖ = {pm(fit.plx[0], fit.plx[1])} mas (catalogue {fmt(gs.parallax, 5)}), μα* = {pm(fit.pmra[0], fit.pmra[1])} (catalogue {fmt(gs.pmra, 5)}), μδ ={" "}
            {pm(fit.pmdec[0], fit.pmdec[1])} (catalogue {fmt(gs.pmdec, 5)}) mas/yr · residual RMS {fit.rms.toFixed(3)} mas{orbit ? " (computed after subtracting the NSS orbit, which is still included in the plotted points)" : ""}.{" "}
            {(() => {
              const cat = num(gs.parallax);
              const ce = num(gs.parallax_error) ?? 0;
              if (cat == null) return null;
              const z = Math.abs(fit.plx[0] - cat) / Math.hypot(fit.plx[1], ce);
              return z < 3
                ? `The refit parallax agrees with the catalogue (${z.toFixed(1)}σ), which validates the reconstruction; structure in the residuals points to unmodelled motion (e.g. orbital).`
                : `The refit parallax differs from the catalogue by ${z.toFixed(0)}σ. ${orbit ? "Even with the NSS orbit held fixed, the simple refit does not reproduce the catalogue solution" : "This source has motion a 5-parameter model cannot describe (see the Binarity tab), and Gaia's own solution for it includes more parameters"}; treat the refit as a diagnostic, not a measurement.`;
            })()}
          </div>
          <p className="note">
            How to read: each point is one CCD measurement minus the fitted position, parallax and proper motion, projected on the scan direction. A good single-star fit scatters
            randomly about 0 within the shaded ±RMS band; slow waves or clumps that repeat with time point to an unmodelled orbit or a blend.{" "}
            {unusedText}{nRej ? " They are not shown here (see the parallax-factor view)." : ""}
          </p>
        </>
      )}
      {mode === "resid" && !fit && <div className="empty">Too few usable AL measurements to fit.</div>}
      {mode === "scan" && (
        <div className="grid">
          <div className="span-6">
            <Plot
              height={340}
              data={[
                {
                  type: "barpolar",
                  r: (() => {
                    const h = new Array(36).fill(0);
                    ea.obs.forEach((o) => (h[Math.floor((((o.theta % 360) + 360) % 360) / 10)] += 1));
                    return h;
                  })(),
                  theta: Array.from({ length: 36 }, (_, i) => i * 10 + 5),
                  width: Array(36).fill(9),
                  marker: { color: p.s[0] },
                  hovertemplate: "θ %{theta}°: %{r} CCDs<extra></extra>",
                },
              ]}
              layout={{
                showlegend: false,
                polar: {
                  bgcolor: "rgba(0,0,0,0)",
                  angularaxis: { direction: "clockwise", rotation: 90, gridcolor: p.grid, tickfont: { color: p.text2 } },
                  radialaxis: { gridcolor: p.grid, tickfont: { color: p.text2 } },
                },
                margin: { l: 30, r: 30, t: 20, b: 20 },
              }}
            />
            <div className="note">
              Distribution of scan position angles θ (0° = north, clockwise = east). Each transit constrains the position only along θ; θ and θ + 180° measure the same direction, so an even
              spread over 0–180° is what pins down both coordinates (and the parallax) well. A few dominant angles mean a poorly constrained direction.
            </div>
          </div>
          <div className="span-6">
            <Plot
              height={340}
              data={[
                {
                  type: "scattergl",
                  mode: "markers",
                  x: years,
                  y: ea.obs.map((o) => o.theta),
                  marker: { size: 4, color: p.s[0] },
                  hovertemplate: "%{x:.3f}: θ=%{y:.1f}°<extra></extra>",
                },
              ]}
              layout={{
                showlegend: false,
                xaxis: { title: { text: "epoch [yr]" } },
                yaxis: { title: { text: "scan angle θ [deg]" } },
                ...ann(vline(refYr, `J${refYr}`, { at: "bottom" })),
              }}
            />
            <div className="note">
              Scan angle of every CCD measurement over time; the CCDs of one transit share an angle, so each dot is a transit. Gaia’s scanning law revisits the source at changing
              angles, so the coverage of directions builds up over the years.
            </div>
          </div>
        </div>
      )}
      {mode === "raw" && (
        <>
          <Plot
            height={340}
            data={[
              // rejected first, so the used points of the same transit (nearly identical w and f) stay visible on top
              ...(rej.length
                ? [
                    {
                      type: "scattergl",
                      mode: "markers",
                      x: rej.map(([o]) => o.pf),
                      y: rej.map(([o]) => o.w),
                      marker: { size: 10, symbol: "x-thin-open", color: p.text2, line: { color: p.text2, width: 1 } },
                      hovertemplate: "f_AL=%{x:.3f}<br>w=%{y:.2f} mas<extra>not used by AGIS</extra>",
                      name: "not used by AGIS",
                    },
                  ]
                : []),
              {
                type: "scattergl",
                mode: "markers",
                x: used.map(([o]) => o.pf),
                y: used.map(([o]) => o.w),
                marker: { size: 5, color: used.map(([, y]) => y), colorscale: p.seq, showscale: true, colorbar: { title: { text: "year" }, thickness: 10 } },
                hovertemplate: "f_AL=%{x:.3f}<br>w=%{y:.2f} mas<extra></extra>",
                name: "used by AGIS",
              },
              ...(guide
                ? [
                    {
                      type: "scattergl",
                      mode: "lines",
                      x: guide.x,
                      y: guide.y,
                      line: { color: p.text2, width: 1.5, dash: "dash" },
                      name: `slope = ϖ = ${fmt(plxCat, 4)} mas (parallax term only)`,
                      hoverinfo: "skip",
                    },
                  ]
                : []),
            ]}
            layout={{
              showlegend: true,
              xaxis: { title: { text: "AL parallax factor" } },
              yaxis: { title: { text: "AL local-plane coordinate w [mas]" }, ...(wUsed.length ? { range: [wLo - wPad, wHi + wPad] } : {}) },
              ...ann(vline(0, "f = 0: no parallax shift", { at: "bottom" }), nOff > 0 && corner(`${nOff} unused point${nOff > 1 ? "s" : ""} off scale`, "bottom-right")),
            }}
          />
          <div className="note">
            Median |w| = {median(ea.obs.map((o) => Math.abs(o.w))).toFixed(2)} mas. How to read: the parallax factor f_AL says how much of the parallax shift falls along each scan, so the
            parallax alone would put the points on a line of slope ϖ (dashed, through the median offset). The raw coordinate also contains the position offset and proper motion projected
            on each scan, which scatter the points off that line; the 5-parameter fit removes them.
            {rej.length ? ` Crosses: ${unusedText}` : ""}
          </div>
        </>
      )}
    </>
  );
}

function QualityContext({ gs }: { gs: Row | null }) {
  const bg = useBackground<QualityBg>("quality");
  const p = palette();
  const g = num(gs?.phot_g_mean_mag);
  const ruwe = num(gs?.ruwe);
  const pe = num(gs?.parallax_error);
  const STEP = 0.5;
  const typical = useMemo(
    () => (bg && bg.g?.length ? { ruwe: runningMedian(bg.g, bg.ruwe, 2, 21.5, STEP), pe: runningMedian(bg.g, bg.parallax_error, 2, 21.5, STEP) } : null),
    [bg],
  );
  if (!gs) return <div className="empty">Waiting for gaia_source…</div>;
  const star = (x: number | null, y: number | null, xa: string, ya: string, label: string) =>
    x != null && y != null
      ? [{ type: "scatter", mode: "markers", x: [x], y: [y], xaxis: xa, yaxis: ya, marker: { size: 15, symbol: "star", color: p.s[1], line: { color: p.surface, width: 2 } }, name: "This source", showlegend: label === "ruwe", hovertemplate: `G %{x:.2f}, ${label} %{y:.3g}<extra>this source</extra>` }]
      : [];
  const ymax = Math.max(10, (ruwe ?? 1) * 1.5);
  const ruweTyp = typical ? curveAt(typical.ruwe, g, STEP) : null;
  const peTyp = typical ? curveAt(typical.pe, g, STEP) : null;
  const typLine = (c: { x: number[]; y: number[] }, xa: string, ya: string, show: boolean) =>
    c.x.length > 1
      ? [{ type: "scattergl", mode: "lines", x: c.x, y: c.y, xaxis: xa, yaxis: ya, line: { color: p.text, width: 1.5, dash: "dot" }, name: "sample median (typical for this G)", showlegend: show, hovertemplate: "G %{x:.2f}: median %{y:.3g}<extra></extra>" }]
      : [];
  // G ≈ 13 marks the change of observing mode for bright stars (gated / 2D windows, saturation) vs. photon-noise-limited faint stars.
  const gate = 13;
  const gateTag = (text: string, xanchor: "left" | "right") => ({
    annotations: [{ xref: "x2", yref: "y2 domain", x: gate, y: 0.99, yanchor: "top", xanchor, xshift: xanchor === "left" ? 4 : -4, text, showarrow: false, align: xanchor, font: { size: 10, color: p.text2 }, bgcolor: "rgba(0,0,0,0)" }],
  });
  const annots = logY(
    ann(
      band("y", 1.4, ymax, "poor fit: binary, extended or blended source", { labelAt: "start" }),
      hline(1.4, "RUWE = 1.4 threshold (Lindegren et al. 2021)", { at: "left", dash: "dash", xref: "x" }),
      { annotations: [{ xref: "x domain", yref: "y", x: 0, y: 1.4, yanchor: "top", xanchor: "left", text: "good single-star fit", showarrow: false, font: { size: 10, color: p.text2 } }] },
      vline(gate, undefined, { xref: "x2", yref: "y2" }),
      gateTag("← bright: gated / saturated<br>windows, calibration-limited", "right"),
      gateTag("faint: photon-noise limited,<br>σϖ grows toward faint G →", "left"),
    ),
    ["y"],
  );
  return (
    <>
      <Plot
        height={380}
        data={[
          ...(bg
            ? [
                { type: "scattergl", mode: "markers", x: bg.g, y: bg.ruwe, xaxis: "x", yaxis: "y", marker: { size: 2, color: p.muted, opacity: 0.5 }, name: "DR4 random sample", hoverinfo: "skip" },
                { type: "scattergl", mode: "markers", x: bg.g, y: bg.parallax_error, xaxis: "x2", yaxis: "y2", marker: { size: 2, color: p.muted, opacity: 0.5 }, name: "DR4 random sample", showlegend: false, hoverinfo: "skip" },
              ]
            : []),
          ...(typical ? [...typLine(typical.ruwe, "x", "y", true), ...typLine(typical.pe, "x2", "y2", false)] : []),
          ...star(g, ruwe, "x", "y", "ruwe"),
          ...star(g, pe, "x2", "y2", "σϖ"),
        ]}
        layout={{
          grid: { rows: 1, columns: 2, pattern: "independent" },
          xaxis: { title: { text: "G [mag]" }, range: [2, 21.5], domain: [0, 0.46] },
          yaxis: { title: { text: "RUWE (log)" }, type: "log", range: [Math.log10(0.7), Math.log10(ymax)] },
          xaxis2: { title: { text: "G [mag]" }, range: [2, 21.5], domain: [0.54, 1] },
          yaxis2: { title: { text: "parallax error [mas] (log)" }, type: "log" },
          legend: { y: -0.25, yanchor: "top" },
          ...annots,
        }}
      />
      <div className="note">
        RUWE {fmt(ruwe, 3)} {ruwe != null && ruwe > 1.4 ? "is above the usual 1.4 threshold: the single-star model fits poorly (binarity, extended or blended source)." : "is consistent with a well-behaved single-star solution."}
        {ruwe != null && ruweTyp != null ? ` The sample median at this G is ${ruweTyp.toFixed(2)}.` : ""}
        {pe != null && peTyp != null ? ` σϖ = ${fmt(pe, 3)} mas is ${(pe / peTyp).toFixed(1)}× the median for stars of this brightness (${fmt(peTyp, 2)} mas).` : ""}
      </div>
      <p className="note">
        How to read: RUWE (renormalised unit weight error) is ≈ 1 when the 5- or 6-parameter single-star model explains the measurements; the curve shows the typical value at
        each G. Parallax errors are smallest near G ≈ 13 and grow steeply toward the faint end as fewer photons are collected; brighter than G ≈ 13 Gaia shortens the exposure
        (gates) and the images may saturate, so the errors stop improving.
      </p>
    </>
  );
}
