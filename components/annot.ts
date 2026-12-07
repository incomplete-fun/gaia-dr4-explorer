"use client";

// Small helpers for explanatory plot annotations (reference lines, shaded bands, labelled boxes,
// arrows, corner notes), so every panel annotates in the same visual language:
//   - annotation text is secondary text colour, 10–11 px, on a translucent surface chip;
//   - reference lines are thin and dashed/dotted, never louder than the data;
//   - shaded bands/regions are very low-opacity fills.
//
// Each helper returns { shapes, annotations } fragments; combine them with `ann(...)` and spread the
// result into a Plotly layout:  layout={{ ...ann(vline(...), band(...)), xaxis: ... }}
// If a layout already has shapes/annotations, pass them through `ann({ shapes, annotations }, ...)`.

import { palette } from "./Plot";

/* eslint-disable @typescript-eslint/no-explicit-any */
type AnyObj = Record<string, any>;
export interface AnnParts {
  shapes?: AnyObj[];
  annotations?: AnyObj[];
}

/** Merge annotation fragments (falsy entries are skipped, so `cond && vline(...)` works). */
export function ann(...parts: Array<AnnParts | null | undefined | false>): { shapes: AnyObj[]; annotations: AnyObj[] } {
  const shapes: AnyObj[] = [];
  const annotations: AnyObj[] = [];
  for (const p of parts) {
    if (!p) continue;
    if (p.shapes) shapes.push(...p.shapes);
    if (p.annotations) annotations.push(...p.annotations);
  }
  return { shapes, annotations };
}

interface Common {
  /** Axis ids for subplots, e.g. "x2" / "y2". */
  xref?: string;
  yref?: string;
  color?: string;
  dash?: "solid" | "dot" | "dash" | "dashdot" | "longdash";
  width?: number;
  /** Text size, default 10. */
  size?: number;
}

function chip(p: ReturnType<typeof palette>, size = 10, color?: string): AnyObj {
  return { font: { size, color: color ?? p.text2 }, bgcolor: hexA(p.surface, 0.75), borderpad: 2 };
}

/**
 * Colour with alpha `a`. Accepts #rgb, #rgba, #rrggbb, #rrggbbaa and rgb()/rgba(): theme colours come
 * from CSS variables, and the production CSS minifier shortens e.g. #666666 to #666, so every form
 * must work. Anything else is returned unchanged.
 */
export function hexA(c: string, a: number): string {
  const v = c.trim();
  let m = /^#([0-9a-f]{3,4})$/i.exec(v);
  if (m) {
    const [r, g, b] = [...m[1]].slice(0, 3).map((h) => parseInt(h + h, 16));
    return `rgba(${r},${g},${b},${a})`;
  }
  m = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(v);
  if (m) {
    const n = parseInt(m[1], 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(v);
  if (m) return `rgba(${m[1]},${m[2]},${m[3]},${a})`;
  return c;
}

/** Vertical reference line across the plot, with an optional label at the top (or bottom). */
export function vline(x: number, label?: string, o: Common & { at?: "top" | "bottom"; xanchor?: "left" | "right" | "center" } = {}): AnnParts {
  const p = palette();
  const xref = o.xref ?? "x";
  const yref = o.yref ? `${o.yref} domain` : "paper";
  return {
    shapes: [{ type: "line", xref, yref, x0: x, x1: x, y0: 0, y1: 1, line: { color: o.color ?? p.text2, width: o.width ?? 1, dash: o.dash ?? "dot" }, layer: "above" }],
    annotations: label
      ? [{ xref, yref, x, y: o.at === "bottom" ? 0 : 1, yanchor: o.at === "bottom" ? "bottom" : "top", xanchor: o.xanchor ?? "left", text: label, showarrow: false, xshift: o.xanchor === "right" ? -3 : o.xanchor === "center" ? 0 : 3, ...chip(p, o.size, o.color) }]
      : [],
  };
}

/** Horizontal reference line across the plot, with an optional label at the right (or left). */
export function hline(y: number, label?: string, o: Common & { at?: "left" | "right"; yanchor?: "top" | "bottom" } = {}): AnnParts {
  const p = palette();
  const yref = o.yref ?? "y";
  // Span the subplot that owns this y axis (x domain), not the whole figure.
  const xref = `${o.xref ?? (yref === "y" ? "x" : yref.replace("y", "x"))} domain`;
  return {
    shapes: [{ type: "line", xref, yref, x0: 0, x1: 1, y0: y, y1: y, line: { color: o.color ?? p.text2, width: o.width ?? 1, dash: o.dash ?? "dot" }, layer: "above" }],
    annotations: label
      ? [{ xref, yref, x: o.at === "left" ? 0 : 1, y, xanchor: o.at === "left" ? "left" : "right", yanchor: o.yanchor ?? "bottom", text: label, showarrow: false, ...chip(p, o.size, o.color) }]
      : [],
  };
}

/** Shaded band between two x values (axis = "x") or two y values (axis = "y"), optionally labelled. */
export function band(axis: "x" | "y", lo: number, hi: number, label?: string, o: Common & { opacity?: number; labelAt?: "start" | "end" | "middle" } = {}): AnnParts {
  const p = palette();
  const color = o.color ?? p.text2;
  const xref = o.xref ?? "x";
  const yref = o.yref ?? "y";
  const shape =
    axis === "x"
      ? { type: "rect", xref, yref: `${yref} domain`, x0: lo, x1: hi, y0: 0, y1: 1 }
      : { type: "rect", xref: `${xref} domain`, yref, x0: 0, x1: 1, y0: lo, y1: hi };
  const annotations: AnyObj[] = [];
  if (label) {
    const where = o.labelAt ?? "start";
    if (axis === "x") {
      annotations.push({ xref, yref: `${yref} domain`, x: where === "middle" ? (lo + hi) / 2 : where === "end" ? hi : lo, y: 1, yanchor: "top", xanchor: where === "middle" ? "center" : where === "end" ? "right" : "left", text: label, showarrow: false, ...chip(p, o.size, o.color) });
    } else {
      annotations.push({ xref: `${xref} domain`, yref, x: where === "end" ? 1 : 0, y: where === "middle" ? (lo + hi) / 2 : hi, xanchor: where === "end" ? "right" : "left", yanchor: where === "middle" ? "middle" : "top", text: label, showarrow: false, ...chip(p, o.size, o.color) });
    }
  }
  return { shapes: [{ ...shape, fillcolor: hexA(color, o.opacity ?? 0.08), line: { width: 0 }, layer: "below" }], annotations };
}

/** Labelled rectangle (or ellipse) in data coordinates, e.g. to mark a region of a diagram. */
export function region(x0: number, x1: number, y0: number, y1: number, label?: string, o: Common & { shape?: "rect" | "circle"; fill?: number; labelPos?: "top-left" | "top-right" | "center" | "bottom-left" | "bottom-right" } = {}): AnnParts {
  const p = palette();
  const color = o.color ?? p.text2;
  const xref = o.xref ?? "x";
  const yref = o.yref ?? "y";
  const pos = o.labelPos ?? "top-left";
  const lx = pos.endsWith("left") ? x0 : pos.endsWith("right") ? x1 : (x0 + x1) / 2;
  const ly = pos.startsWith("top") ? Math.max(y0, y1) : pos.startsWith("bottom") ? Math.min(y0, y1) : (y0 + y1) / 2;
  return {
    shapes: [{ type: o.shape ?? "rect", xref, yref, x0, x1, y0, y1, line: { color, width: o.width ?? 1, dash: o.dash ?? "dot" }, fillcolor: hexA(color, o.fill ?? 0.04), layer: "below" }],
    annotations: label
      ? [{ xref, yref, x: lx, y: ly, xanchor: pos.endsWith("left") ? "left" : pos.endsWith("right") ? "right" : "center", yanchor: pos.startsWith("top") ? "bottom" : pos.startsWith("bottom") ? "top" : "middle", text: label, showarrow: false, ...chip(p, o.size, o.color) }]
      : [],
  };
}

/** Text label at a data point, optionally with an arrow pointing at it (ax/ay = pixel offset of the text). */
export function label(x: number, y: number, text: string, o: Common & { arrow?: boolean; ax?: number; ay?: number; xanchor?: "left" | "right" | "center"; yanchor?: "top" | "bottom" | "middle" } = {}): AnnParts {
  const p = palette();
  return {
    annotations: [
      {
        xref: o.xref ?? "x",
        yref: o.yref ?? "y",
        x,
        y,
        text,
        showarrow: !!o.arrow,
        ...(o.arrow ? { ax: o.ax ?? 30, ay: o.ay ?? -30, arrowhead: 2, arrowsize: 0.8, arrowwidth: 1, arrowcolor: o.color ?? p.text2 } : {}),
        xanchor: o.xanchor ?? "center",
        yanchor: o.yanchor ?? "middle",
        ...chip(p, o.size, o.color),
      },
    ],
  };
}

/** Note in a corner of the plot area (paper coordinates), e.g. "↑ brighter" or a short caption. */
export function corner(text: string, pos: "top-left" | "top-right" | "bottom-left" | "bottom-right" = "top-right", o: Common = {}): AnnParts {
  const p = palette();
  const xref = o.xref ? `${o.xref} domain` : "paper";
  const yref = o.yref ? `${o.yref} domain` : "paper";
  return {
    annotations: [
      {
        xref,
        yref,
        x: pos.endsWith("left") ? 0.01 : 0.99,
        y: pos.startsWith("top") ? 0.99 : 0.01,
        xanchor: pos.endsWith("left") ? "left" : "right",
        yanchor: pos.startsWith("top") ? "top" : "bottom",
        text,
        showarrow: false,
        align: pos.endsWith("left") ? "left" : "right",
        ...chip(p, o.size, o.color),
      },
    ],
  };
}

/** Arrow between two data points (e.g. extinction vector, direction of motion) with optional text at its tail. */
export function arrow(x0: number, y0: number, x1: number, y1: number, text = "", o: Common = {}): AnnParts {
  const p = palette();
  return {
    annotations: [
      {
        xref: o.xref ?? "x",
        yref: o.yref ?? "y",
        axref: o.xref ?? "x",
        ayref: o.yref ?? "y",
        ax: x0,
        ay: y0,
        x: x1,
        y: y1,
        text,
        showarrow: true,
        arrowhead: 2,
        arrowsize: 1,
        arrowwidth: o.width ?? 1.2,
        arrowcolor: o.color ?? p.text2,
        ...chip(p, o.size, o.color),
      },
    ],
  };
}

/** A bracket-like vertical span (e.g. an amplitude 2K) drawn as a line with end ticks and a label. */
export function span(x: number, y0: number, y1: number, text: string, o: Common & { tick?: number } = {}): AnnParts {
  const p = palette();
  const color = o.color ?? p.text2;
  const xref = o.xref ?? "x";
  const yref = o.yref ?? "y";
  const t = o.tick ?? 0;
  const line = { color, width: o.width ?? 1, dash: o.dash ?? "solid" };
  const shapes: AnyObj[] = [{ type: "line", xref, yref, x0: x, x1: x, y0, y1, line }];
  if (t) shapes.push({ type: "line", xref, yref, x0: x - t, x1: x + t, y0, y1: y0, line }, { type: "line", xref, yref, x0: x - t, x1: x + t, y0: y1, y1, line });
  return { shapes, annotations: [{ xref, yref, x, y: (y0 + y1) / 2, text, showarrow: false, xanchor: "left", xshift: 4, ...chip(p, o.size, o.color) }] };
}
