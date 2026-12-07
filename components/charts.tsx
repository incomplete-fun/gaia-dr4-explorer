"use client";

import { useMemo } from "react";
import Plot, { palette } from "./Plot";
import { ann, arrow, corner, hexA, label, type AnnParts } from "./annot";
import { useBackground, type HrdBg, type KielBg, type SkyBg } from "@/lib/client/background";
import { fmt, num } from "@/lib/astro";
import type { Row } from "@/lib/types";

/* eslint-disable @typescript-eslint/no-explicit-any */

// ---------------------------------------------------------------------------------------------------
// Local annotation helpers (built on components/annot.ts).
// ---------------------------------------------------------------------------------------------------

/**
 * On a log-type x axis Plotly places shapes in data units but annotations in log10 units.
 * Pass annotation fragments through this to convert the annotation x (and arrow tail ax) of the given axis.
 */
export function logX(parts: AnnParts, xref = "x"): AnnParts {
  return {
    shapes: parts.shapes,
    annotations: parts.annotations?.map((a) =>
      a.xref === xref ? { ...a, x: Math.log10(a.x), ...(a.axref === xref ? { ax: Math.log10(a.ax) } : {}) } : a,
    ),
  };
}

/** Dotted rectangle or ellipse marking an approximate region, with a label placed explicitly (data coordinates). */
export function zone(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  text: string | null,
  o: { lx?: number; ly?: number; xanchor?: "left" | "right" | "center"; yanchor?: "top" | "bottom" | "middle"; shape?: "rect" | "circle"; xref?: string; yref?: string; size?: number; layer?: "above" | "below"; outline?: boolean } = {},
): AnnParts {
  const p = palette();
  const xref = o.xref ?? "x";
  const yref = o.yref ?? "y";
  return {
    // outline: false keeps only the label (population names on the CMD/Kiel diagrams, which are not boxes in reality)
    shapes: o.outline === false ? [] : [{ type: o.shape ?? "rect", xref, yref, x0, x1, y0, y1, line: { color: p.text2, width: 1, dash: "dot" }, fillcolor: hexA(p.text2, 0.04), layer: o.layer ?? "below" }],
    annotations: text
      ? label(o.lx ?? x0, o.ly ?? y1, text, { xref, yref, xanchor: o.xanchor ?? "left", yanchor: o.yanchor ?? "bottom", size: o.size ?? 10 }).annotations
      : [],
  };
}

/** Dotted closed polygon (linear axes only). */
export function poly(pts: Array<[number, number]>, o: { xref?: string; yref?: string } = {}): AnnParts {
  const p = palette();
  const path = pts.map(([x, y], i) => `${i ? "L" : "M"}${x},${y}`).join(" ") + " Z";
  return { shapes: [{ type: "path", xref: o.xref ?? "x", yref: o.yref ?? "y", path, line: { color: p.text2, width: 1, dash: "dot" }, fillcolor: hexA(p.text2, 0.04), layer: "below" }] };
}

/**
 * Arrowed value label for "this source": the text is pushed toward the preferred side (sx: +1 right / −1 left,
 * sy: +1 up / −1 down) but flipped when the marker (paper position px, py in 0..1) is close to that edge.
 */
export function sourceLabel(
  x: number,
  y: number,
  text: string,
  px: number,
  py: number,
  sx: 1 | -1,
  sy: 1 | -1,
  o: { xref?: string; yref?: string; dx?: number; dy?: number; flat?: boolean } = {},
): AnnParts {
  if (sx > 0 && px > 0.62) sx = -1;
  else if (sx < 0 && px < 0.38) sx = 1;
  if (sy > 0 && py > 0.72) sy = -1;
  else if (sy < 0 && py < 0.28) sy = 1;
  const p = palette();
  return {
    annotations: [
      {
        ...label(x, y, text, {
          xref: o.xref,
          yref: o.yref,
          arrow: true,
          ax: sx * (o.dx ?? 34),
          ay: o.flat ? 0 : -sy * (o.dy ?? 34),
          xanchor: sx > 0 ? "left" : "right",
          yanchor: o.flat ? "middle" : sy > 0 ? "bottom" : "top",
        }).annotations![0],
        align: "left",
        bordercolor: hexA(p.text2, 0.35),
        borderwidth: 1,
        arrowhead: 0,
        standoff: 8,
      },
    ],
  };
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/**
 * Keep region labels off the source markers: every plain (arrow-less) data-coordinate label whose estimated text box
 * would cover one of `pts` (or a label already kept) is shifted up or down by its own height, or dropped if that
 * does not help. `kx`, `ky` are the approximate data units per screen pixel, signed (negative for a reversed axis),
 * so that x / kx and y / ky are screen positions (right / up). On a log axis use log10 units, as the annotations do.
 */
export function avoid(parts: AnnParts, pts: Array<[number, number]>, kx: number, ky: number, pad = 10): AnnParts {
  if (!pts.length || !parts.annotations) return parts;
  type Box = [number, number, number, number]; // x0, x1, y0, y1 in screen pixels (y up)
  const overlap = (p: Box, q: Box) => p[0] < q[1] && q[0] < p[1] && p[2] < q[3] && q[2] < p[3];
  const obstacles: Box[] = pts.map(([x, y]) => [x / kx - pad, x / kx + pad, y / ky - pad, y / ky + pad]);
  const out: any[] = [];
  for (const a of parts.annotations) {
    const isData = typeof a.xref === "string" && typeof a.yref === "string" && !/ |paper/.test(a.xref + a.yref);
    if (!isData || a.showarrow || typeof a.text !== "string") {
      out.push(a);
      continue;
    }
    const size = a.font?.size ?? 10;
    const lines = a.text.split(/<br>/i);
    const w = Math.max(...lines.map((l: string) => l.replace(/<[^>]+>/g, "").length)) * size * 0.56 + 6;
    const h = lines.length * size * 1.3 + 4;
    const xs = a.xanchor === "left" ? [0, w] : a.xanchor === "right" ? [-w, 0] : [-w / 2, w / 2];
    const ys = a.yanchor === "bottom" ? [0, h] : a.yanchor === "top" ? [-h, 0] : [-h / 2, h / 2];
    const box = ([dx, dy]: [number, number]): Box => {
      const X = a.x / kx + (a.xshift ?? 0) + dx;
      const Y = a.y / ky + (a.yshift ?? 0) + dy;
      return [X + xs[0], X + xs[1], Y + ys[0], Y + ys[1]];
    };
    // Try in place, then above, below, and pushed sideways away from the anchor side.
    const step = 2 * pad + 6;
    const side = a.xanchor === "right" ? -1 : 1;
    const tries: Array<[number, number]> = [[0, 0], [0, h + 2 * pad], [0, -(h + 2 * pad)], [side * step, 0], [side * 2 * step, 0]];
    const t = tries.find((c) => !obstacles.some((o) => overlap(box(c), o)));
    if (!t) continue;
    obstacles.push(box(t));
    out.push(t[0] || t[1] ? { ...a, xshift: (a.xshift ?? 0) + t[0], yshift: (a.yshift ?? 0) + t[1] } : a);
  }
  return { shapes: parts.shapes, annotations: out };
}

// ---------------------------------------------------------------------------------------------------
// Colour–magnitude diagram
// ---------------------------------------------------------------------------------------------------

/** Approximate solar-neighbourhood main-sequence ridge in (BP−RP, M_G), read off the Gaia DR2/DR3 HRD (drawn as a ±1 mag band). */
const MS_RIDGE: Array<[number, number]> = [
  [-0.2, -0.4],
  [0.0, 1.0],
  [0.3, 2.4],
  [0.6, 3.7],
  [0.82, 4.7],
  [1.0, 5.6],
  [1.5, 7.4],
  [2.0, 8.9],
  [2.5, 10.3],
  [3.0, 11.6],
  [3.5, 12.8],
  [4.0, 14.0],
  [4.5, 15.2],
];

/** Colour–absolute-magnitude diagram with a random DR4 background sample (ϖ/σ > 10). */
export function CMD({ gs, height = 380 }: { gs: Row | null; height?: number }) {
  const bg = useBackground<HrdBg>("hrd");
  const p = palette();
  const { traces, note, src } = useMemo(() => {
    const traces: Record<string, unknown>[] = [];
    if (bg)
      traces.push({
        type: "scattergl",
        mode: "markers",
        x: bg.bp_rp,
        y: bg.mg,
        name: "DR4 sample (ϖ/σϖ>10)",
        marker: { size: 2.5, color: p.muted },
        hoverinfo: "skip",
      });
    let note = "";
    let src: { c: number; M: number; lo: number; hi: number; M0: number | null; c0: number | null } | null = null;
    const G = num(gs?.phot_g_mean_mag);
    const c = num(gs?.bp_rp);
    const plx0 = num(gs?.parallax);
    const bias = num(gs?.tentative_parallax_bias) ?? 0;
    const eplx = num(gs?.parallax_error);
    if (G != null && c != null && plx0 != null) {
      const plx = plx0 - bias;
      if (plx > 0) {
        const M = G + 5 * Math.log10(plx) - 10;
        const lo = eplx ? G + 5 * Math.log10(Math.max(plx - eplx, 1e-6)) - 10 : M;
        const hi = eplx ? G + 5 * Math.log10(plx + eplx) - 10 : M;
        const ag = num(gs?.ag);
        const ebr = num(gs?.ebpminrp);
        src = { c, M, lo, hi, M0: null, c0: null };
        if (ag != null && ebr != null) {
          src.M0 = M - ag;
          src.c0 = c - ebr;
          traces.push({
            type: "scatter",
            mode: "lines+markers",
            x: [c, c - ebr],
            y: [M, M - ag],
            name: "Dereddened (A_G, E(BP−RP))",
            line: { color: p.s[0], width: 2 },
            marker: { size: [0, 9], color: p.s[0], symbol: "diamond", line: { color: p.surface, width: 2 } },
            hovertemplate: "dereddened<br>BP−RP₀=%{x:.3f}<br>M_G,0=%{y:.3f}<extra></extra>",
          });
        }
        traces.push({
          type: "scatter",
          mode: "markers",
          x: [c],
          y: [M],
          name: "This source",
          error_y: { type: "data", symmetric: false, array: [lo - M], arrayminus: [M - hi], color: p.s[1], thickness: 1.5, width: 0 },
          marker: { size: 13, color: p.s[1], symbol: "star", line: { color: p.surface, width: 2 } },
          hovertemplate: "BP−RP=%{x:.3f}<br>M_G=%{y:.3f}<extra>this source</extra>",
        });
        if (eplx && plx / eplx < 5) note = `Parallax S/N is only ${(plx / eplx).toFixed(1)}: the absolute magnitude is uncertain.`;
      } else note = "Parallax is not positive, so the source cannot be placed on the absolute-magnitude axis.";
    } else note = "Missing G, BP−RP or parallax.";
    return { traces, note, src };
  }, [bg, gs, p.muted, p.s, p.surface]);

  // Fixed axis ranges (instead of autorange) so the region annotations stay put; widened to keep the source visible.
  const X0 = -0.6;
  const X1 = 4.6;
  const yTop = Math.min(-5, ...(src ? [src.M - 1.5, ...(src.M0 != null ? [src.M0 - 1.5] : [])] : []));
  const yBot = Math.max(17.5, ...(src ? [src.M + 1.5] : []));

  const ridgeUp = MS_RIDGE.map(([x, y]) => [x, y - 1] as [number, number]);
  const ridgeDn = MS_RIDGE.map(([x, y]) => [x, y + 1] as [number, number]).reverse();

  // Key values of the source in a fixed corner chip (top-right; bottom-right if the star itself sits up there).
  let srcAnn: AnnParts | null = null;
  if (src) {
    const px = clamp01((src.c - X0) / (X1 - X0));
    const py = clamp01((yBot - src.M) / (yBot - yTop));
    const eTxt = src.lo !== src.M ? "<br>vertical bar: M_G for ϖ ± 1σ" : "";
    const dTxt = src.M0 != null && src.c0 != null ? `<br>◆ dereddened: ${fmt(src.c0, 3)}, ${fmt(src.M0, 3)}` : "";
    const txt = `★ this source: BP−RP ${fmt(src.c, 3)}, M_G ${fmt(src.M, 3)}${eTxt}${dTxt}`;
    // The chip covers roughly the top-right 45 % × 18 % of the plot; if the star is there, use the (normally empty) upper left instead.
    const crowded = px > 0.5 && py > 0.8;
    const c = corner(txt, crowded ? "top-left" : "top-right").annotations![0];
    srcAnn = { annotations: [{ ...c, y: crowded ? 0.92 : 0.99, bordercolor: hexA(p.text2, 0.35), borderwidth: 1 }] };
  }

  const srcPts: Array<[number, number]> = src ? [[src.c, src.M], ...(src.M0 != null && src.c0 != null ? [[src.c0, src.M0] as [number, number]] : [])] : [];
  const regions = avoid(
    ann(
    // the default spot (below the cool end of the band) is where M dwarfs sit; move above the band for those
    src && src.c > 2.4 && src.M > 11
      ? label(1.6, 5.0, "main sequence ≈", { xanchor: "left", yanchor: "middle" })
      : label(3.0, 14.5, "main sequence ≈", { xanchor: "left", yanchor: "middle" }),
    zone(1.0, 3.3, -3.6, 2.6, "red giants ≈", { lx: 3.3, ly: 2.6, xanchor: "right", yanchor: "bottom", outline: false }),
    zone(0.95, 1.45, -0.1, 1.1, "red clump", { shape: "circle", lx: 0.95, ly: 0.5, xanchor: "right", yanchor: "middle", size: 9, outline: false }),
    zone(0.72, 1.12, 2.7, 4.3, "subgiants", { lx: 0.72, ly: 3.5, xanchor: "right", yanchor: "middle", size: 9, outline: false }),
    zone(-0.5, 1.1, 10, 15.8, "white dwarfs ≈", { lx: 0.25, ly: 13.4, xanchor: "right", yanchor: "middle", outline: false }),
    zone(-0.55, -0.05, 3.4, 5.6, "hot subdwarfs", { shape: "circle", lx: -0.3, ly: 5.6, xanchor: "center", yanchor: "top", size: 9, outline: false }),
    zone(2.3, 3.7, 5.6, 9.4, "young / pre-MS ≈", { shape: "circle", lx: 3.6, ly: 6.9, xanchor: "right", yanchor: "middle", size: 9, outline: false }),
    ),
    srcPts,
    (X1 - X0) / 460,
    -(yBot - yTop) / (height - 120),
  );
  const annots = ann(
    // main sequence: ±1 mag around an approximate ridge line
    poly([...ridgeUp, ...ridgeDn]),
    regions,
    // generic extinction vector: A_G = 1 mag with E(BP−RP) ≈ A_G / 1.9 (approximate, depends on the spectrum)
    arrow(1.6, 14.0, 1.6 + 1 / 1.9, 15.0, "", {}),
    label(1.6, 14.0, "A_G = 1 mag extinction", { xanchor: "center", yanchor: "bottom", size: 9 }),
    corner("↑ brighter", "top-left"),
    corner("← bluer / hotter", "bottom-left"),
    corner("redder / cooler →", "bottom-right"),
    srcAnn,
  );

  return (
    <>
      <Plot
        data={traces}
        height={height}
        layout={{
          ...annots,
          xaxis: { title: { text: "BP − RP [mag]" }, range: [X0, X1] },
          yaxis: { title: { text: "M_G [mag] (parallax bias-corrected)" }, range: [yBot, yTop] },
        }}
      />
      {note && <div className="note">{note}</div>}
    </>
  );
}

// ---------------------------------------------------------------------------------------------------
// Kiel diagram
// ---------------------------------------------------------------------------------------------------

/** Kiel diagram with GSP-Spec background. */
export function Kiel({ points, height = 380 }: { points: Array<{ name: string; teff: number; logg: number; color: string; symbol?: string }>; height?: number }) {
  const bg = useBackground<KielBg>("kiel");
  const p = palette();
  const data = useMemo(() => {
    const t: Record<string, unknown>[] = [];
    if (bg)
      t.push({
        type: "scattergl",
        mode: "markers",
        x: bg.teff,
        y: bg.logg,
        name: "DR4 GSP-Spec sample",
        marker: { size: 2.5, color: p.muted },
        hoverinfo: "skip",
      });
    for (const pt of points)
      t.push({
        type: "scatter",
        mode: "markers",
        x: [pt.teff],
        y: [pt.logg],
        name: pt.name,
        marker: { size: 12, color: pt.color, symbol: pt.symbol ?? "star", line: { color: p.surface, width: 2 } },
        hovertemplate: `${pt.name}<br>Teff=%{x:.0f} K<br>logg=%{y:.2f}<extra></extra>`,
      });
    return t;
  }, [bg, points, p.muted, p.surface]);

  // Approximate autoranged extent (background + points), to keep labels off the markers and pick a free corner.
  const ext = useMemo(() => {
    const ts = [...(bg?.teff ?? []), ...points.map((q) => q.teff)].filter((v) => v > 0);
    const gs = [...(bg?.logg ?? []), ...points.map((q) => q.logg)].filter((v): v is number => v != null && Number.isFinite(v));
    if (!ts.length || !gs.length) return null;
    let t0 = Infinity, t1 = -Infinity, g0 = Infinity, g1 = -Infinity;
    for (const v of ts) (t0 = Math.min(t0, v)), (t1 = Math.max(t1, v));
    for (const v of gs) (g0 = Math.min(g0, v)), (g1 = Math.max(g1, v));
    return { lt0: Math.log10(Math.min(t0, 2700)), lt1: Math.log10(Math.max(t1, 7000)), g0: Math.min(g0, 0.3), g1: Math.max(g1, 5.3) };
  }, [bg, points]);
  const values = points.map((pt) => `${pt.name.replace(/\s*\(.*\)$/, "")}: ${Math.round(pt.teff)} K, log g ${pt.logg.toFixed(2)}`).join("<br>");
  const kx = -(ext ? ext.lt1 - ext.lt0 : 0.55) / 480; // reversed axis
  const ky = -(ext ? ext.g1 - ext.g0 : 6) / (height - 120);
  // Values chip in the bottom-left (hot dwarfs, usually empty) unless a marker sits there; then bottom-right.
  const inBottomLeft = ext != null && points.some((q) => (ext.lt1 - Math.log10(q.teff)) / (ext.lt1 - ext.lt0) < 0.45 && (ext.g1 - q.logg) / (ext.g1 - ext.g0) < 0.25);
  const annots = ann(
    avoid(
      logX(
        ann(
        zone(2700, 7000, 4.0, 5.3, "main sequence (dwarfs) ≈", { lx: 3300, ly: 5.3, xanchor: "right", yanchor: "top", outline: false }),
        zone(5100, 6500, 3.4, 3.95, "subgiants ≈", { lx: 6500, ly: 3.65, xanchor: "right", yanchor: "middle", size: 9, outline: false }),
        zone(3550, 5150, 0.3, 3.3, "red giant branch ≈", { lx: 5150, ly: 0.9, xanchor: "right", yanchor: "middle", outline: false }),
        zone(4550, 5050, 2.25, 2.85, "red clump", { shape: "circle", lx: 5050, ly: 2.55, xanchor: "right", yanchor: "middle", size: 9, layer: "above", outline: false }),
        zone(3300, 4500, 3.4, 3.95, "young / pre-MS ≈", { lx: 3300, ly: 3.4, xanchor: "right", yanchor: "bottom", size: 9, outline: false }),
        label(5772, 4.44, "☉ Sun", { arrow: true, ax: 0, ay: 30, xanchor: "center", yanchor: "top", size: 9 }),
        ),
      ),
      points.map((q) => [Math.log10(q.teff), q.logg] as [number, number]),
      kx,
      ky,
    ),
    corner("↑ lower gravity: larger, more evolved<br>← hotter", "top-left"),
    !!values && corner(values, inBottomLeft ? "bottom-right" : "bottom-left", { size: 9 }),
  );

  return (
    <Plot
      data={data}
      height={height}
      layout={{
        ...annots,
        xaxis: {
          title: { text: "Teff [K]" },
          autorange: "reversed",
          type: "log",
          tickvals: [2500, 3000, 3500, 4000, 5000, 6000, 7000, 8000, 10000, 15000, 20000, 30000, 50000],
          ticktext: ["2.5k", "3k", "3.5k", "4k", "5k", "6k", "7k", "8k", "10k", "15k", "20k", "30k", "50k"],
        },
        yaxis: { title: { text: "log g [dex]" }, autorange: "reversed" },
      }}
    />
  );
}

// ---------------------------------------------------------------------------------------------------
// Galactic map
// ---------------------------------------------------------------------------------------------------

/** Longitude wrapped to (−180, 180] so that l = 0 is in the middle of the map. */
const wrapL = (l: number) => (l > 180 ? l - 360 : l);

function ellipseTrace(lc: number, bc: number, rl: number, rb: number, color: string): Record<string, unknown> {
  const n = 64;
  const x: number[] = [];
  const y: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = (2 * Math.PI * i) / n;
    x.push(wrapL(lc) + rl * Math.cos(a));
    y.push(bc + rb * Math.sin(a));
  }
  return { type: "scatter", mode: "lines", x, y, line: { color, width: 1, dash: "dot" }, hoverinfo: "skip", showlegend: false };
}

/** Galactic-coordinate density map (random DR4 sample, 3° cells) with the source position. */
export function GalacticMap({ l, b, height = 300 }: { l: number; b: number; height?: number }) {
  const sky = useBackground<SkyBg>("sky");
  const p = palette();
  const data = useMemo(() => {
    const t: Record<string, unknown>[] = [];
    if (sky) {
      const B = sky.bin;
      const nx = 360 / B;
      const ny = 180 / B;
      const z: (number | null)[][] = Array.from({ length: ny }, () => new Array(nx).fill(null));
      for (const [lc, bc, n] of sky.cells) {
        const i = Math.floor((lc + 180) / B);
        const j = Math.floor((bc + 90) / B);
        if (z[j] && i >= 0 && i < nx) z[j][i] = Math.log10(n);
      }
      t.push({
        type: "heatmap",
        x: Array.from({ length: nx }, (_, i) => -180 + (i + 0.5) * B),
        y: Array.from({ length: ny }, (_, j) => -90 + (j + 0.5) * B),
        z,
        colorscale: [
          [0, "rgba(51,140,237,0.05)"],
          [0.5, "#1b64be"],
          [1, "#cce3fd"],
        ],
        showscale: false,
        hovertemplate: "l=%{x}° b=%{y}°<br>log₁₀ N=%{z:.2f}<extra>DR4 sample density</extra>",
      });
    }
    // Landmark outlines as line traces, so they sit above the density map but below the source marker.
    const guide = hexA(p.text, 0.55);
    t.push({ type: "scatter", mode: "lines", x: [-180, 180], y: [0, 0], line: { color: guide, width: 1, dash: "dot" }, hoverinfo: "skip", showlegend: false });
    t.push(ellipseTrace(0, 0, 12, 9, guide)); // bulge
    t.push(ellipseTrace(280.5, -32.9, 6, 6, guide)); // LMC
    t.push(ellipseTrace(302.8, -44.3, 3.5, 3.5, guide)); // SMC
    const lw = wrapL(l);
    t.push({
      type: "scatter",
      mode: "markers",
      x: [lw],
      y: [b],
      name: "This source",
      marker: { size: 14, color: p.s[1], symbol: "star", line: { color: p.surface, width: 2 } },
      hovertemplate: `l=${l.toFixed(3)}° b=${b.toFixed(3)}°<extra>this source</extra>`,
    });
    return t;
  }, [sky, l, b, p.s, p.surface, p.text]);

  const lw = wrapL(l);
  // x axis is reversed (l = 180 at the left), so paper x = (180 − lw) / 360.
  const px = (180 - lw) / 360;
  const py = (b + 90) / 180;
  const annots = ann(
    label(0, 9, "Galactic centre & bulge", { arrow: true, ax: 0, ay: -42, yanchor: "bottom", size: 9 }),
    label(-79.5, -38.9, "LMC", { xanchor: "center", yanchor: "top", size: 9 }),
    label(-57.2, -47.8, "SMC", { xanchor: "center", yanchor: "top", size: 9 }),
    label(Math.abs(lw - 120) < 55 ? -120 : 120, 0, "Galactic plane (b = 0°)", { xanchor: "center", yanchor: "bottom", size: 9 }),
    label(180, -4, "anticentre", { xanchor: "left", yanchor: "top", size: 9 }),
    label(-180, -4, "anticentre", { xanchor: "right", yanchor: "top", size: 9 }),
    label(0, 90, "north Galactic pole (b = +90°)", { xanchor: "center", yanchor: "top", size: 9 }),
    label(0, -90, "south Galactic pole (b = −90°)", { xanchor: "center", yanchor: "bottom", size: 9 }),
    corner("← l increases", "bottom-left", { size: 9, xref: "x", yref: "y" }),
    sourceLabel(lw, b, `★ this source<br>l ${l.toFixed(2)}°, b ${b.toFixed(2)}°`, px, py, lw >= 0 ? 1 : -1, b >= 0 ? 1 : -1, { dx: 30, dy: 30, flat: Math.abs(b) > 20 }),
  );
  return (
    <Plot
      data={data}
      height={height}
      layout={{
        ...annots,
        showlegend: false,
        xaxis: {
          title: { text: "Galactic longitude l [deg]" },
          range: [180, -180],
          tickvals: [180, 120, 60, 0, -60, -120, -180],
          ticktext: ["180", "120", "60", "0", "300", "240", "180"],
          constrain: "domain",
        },
        yaxis: { title: { text: "Galactic latitude b [deg]" }, range: [-90, 90], scaleanchor: "x", scaleratio: 1, tickvals: [-90, -60, -30, 0, 30, 60, 90] },
        margin: { l: 56, r: 10, t: 10, b: 44 },
      }}
    />
  );
}
