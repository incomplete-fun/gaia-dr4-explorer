"use client";

import { useEffect, useRef, useState } from "react";
import { plotNotebook, type FoldRecipe } from "@/lib/notebook";
import { plotRequests } from "@/lib/client/plot-requests";
import { download } from "./ui";

/* eslint-disable @typescript-eslint/no-explicit-any */
type AnyObj = Record<string, any>;

let plotlyPromise: Promise<any> | null = null;
function loadPlotly() {
  if (!plotlyPromise) plotlyPromise = import("plotly.js-dist-min").then((m) => m.default ?? m);
  return plotlyPromise;
}

export function cssVar(name: string, fallback = "#888"): string {
  if (typeof window === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

export function isDark(): boolean {
  if (typeof window === "undefined") return true;
  return getComputedStyle(document.documentElement).colorScheme.includes("dark");
}

/** Theme-aware colours for traces. Call inside render: they are read from CSS custom properties. */
export function palette() {
  return {
    s: [1, 2, 3, 4, 5, 6, 7, 8].map((i) => cssVar(`--series-${i}`)),
    g: cssVar("--band-g"),
    bp: cssVar("--band-bp"),
    rp: cssVar("--band-rp"),
    text: cssVar("--text-primary"),
    text2: cssVar("--text-secondary"),
    grid: cssVar("--grid"),
    muted: cssVar("--muted-point"),
    surface: cssVar("--surface-1"),
    accent: cssVar("--accent"),
    /** One-hue sequential ramp; low values recede toward the surface in either theme. */
    seq: isDark()
      ? [
          [0, "#1757ac"],
          [1, "#cce3fd"],
        ]
      : [
          [0, "#b6d5f8"],
          [1, "#0e3d7e"],
        ],
  };
}

function deepMerge(a: AnyObj, b: AnyObj): AnyObj {
  const out: AnyObj = { ...a };
  for (const [k, v] of Object.entries(b ?? {})) {
    out[k] = v && typeof v === "object" && !Array.isArray(v) && a[k] && typeof a[k] === "object" ? deepMerge(a[k], v) : v;
  }
  return out;
}

function baseLayout(): AnyObj {
  const p = palette();
  const axis = {
    gridcolor: p.grid,
    linecolor: p.grid,
    zerolinecolor: p.grid,
    zeroline: false,
    tickfont: { color: p.text2, size: 11 },
    title: { font: { color: p.text2, size: 12 }, standoff: 8 },
    automargin: true,
  };
  return {
    paper_bgcolor: "rgba(0,0,0,0)",
    plot_bgcolor: "rgba(0,0,0,0)",
    font: { family: "Inter, ui-sans-serif, system-ui, sans-serif", color: p.text, size: 12 },
    margin: { l: 56, r: 16, t: 16, b: 44 },
    xaxis: axis,
    yaxis: axis,
    xaxis2: axis,
    yaxis2: axis,
    xaxis3: axis,
    yaxis3: axis,
    legend: { orientation: "h", x: 0, y: 1.02, yanchor: "bottom", font: { color: p.text2, size: 11 }, bgcolor: "rgba(0,0,0,0)" },
    hoverlabel: { bgcolor: p.surface, bordercolor: p.grid, font: { color: p.text, size: 12 } },
    hovermode: "closest",
    colorway: p.s,
  };
}

export default function Plot({
  data,
  layout = {},
  height = 340,
  config = {},
  onClick, onSelected, foldRecipe,
}: {
  data: AnyObj[];
  layout?: AnyObj;
  height?: number;
  config?: AnyObj;
  onClick?: (ev: any) => void;
  onSelected?: (ev: any) => void;
  foldRecipe?: FoldRecipe;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const callbacks = useRef({ onClick, onSelected });
  callbacks.current = { onClick, onSelected };
  const [err, setErr] = useState<string | null>(null);
  const [theme, setTheme] = useState(0);

  // Re-render when the OS colour scheme flips.
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const f = () => setTheme((t) => t + 1);
    mq.addEventListener("change", f);
    return () => mq.removeEventListener("change", f);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const el = ref.current;
    if (!el) return;
    loadPlotly()
      .then((Plotly) => {
        if (cancelled || !el) return;
        const base = baseLayout();
        // Style every subplot axis the caller uses (xaxis4, yaxis7, ...), not just the first three.
        for (const k of Object.keys(layout)) if (/^[xy]axis\d+$/.test(k) && !base[k]) base[k] = base.xaxis;
        const lay = deepMerge(base, { ...layout, height });
        // WebGL traces render on a canvas above all SVG traces, so an SVG highlight marker drawn over a
        // scattergl background would be hidden. Promote marker-only SVG scatters to WebGL in that case.
        const hasGl = data.some((t) => t.type === "scattergl");
        const traces = hasGl
          ? data.map((t) => (t.type === "scatter" && t.mode === "markers" && !t.fill ? { ...t, type: "scattergl" } : t))
          : data;
        return Plotly.react(el, traces, lay, {
          responsive: true,
          displaylogo: false,
          modeBarButtonsToRemove: ["lasso2d", "select2d", "autoScale2d"],
          toImageButtonOptions: { format: "png", scale: 2 },
          ...config,
        }).then(() => {
          if (!cancelled && !(el as any).__eventsBound) {
            (el as any).on("plotly_click", (ev: any) => callbacks.current.onClick?.(ev));
            (el as any).on("plotly_selected", (ev: any) => callbacks.current.onSelected?.(ev));
            (el as any).__eventsBound = true;
          }
        });
      })
      .catch((e: Error) => setErr(e.message));
    return () => {
      cancelled = true;
    };
  }, [data, layout, height, config, onClick, theme]);

  useEffect(() => {
    const el = ref.current;
    return () => {
      if (el) loadPlotly().then((P) => { P.purge(el); delete (el as any).__eventsBound; });
    };
  }, []);

  if (err) return <div className="status error">Plot failed: {err}</div>;
  function exportNotebook() {
    const heading=ref.current?.closest("section, .card")?.querySelector("h2,h3")?.textContent;
    const title=foldRecipe ? "Folded "+foldRecipe.band+" light curve" : heading || layout.yaxis?.title?.text || "Gaia DR4 plot";
    const shown=deepMerge(baseLayout(),{...layout,height});
    const current=(ref.current as AnyObj | null)?.layout;
    for (const key of Object.keys(current ?? {})) {
      if (/^[xy]axis\d*$/.test(key) && Array.isArray(current[key]?.range))
        shown[key]={...shown[key],range:current[key].range,autorange:false};
    }
    const notebook=plotNotebook(title,window.location.href,data,shown,plotRequests(),foldRecipe);
    download(title.toLowerCase().replace(/[^a-z0-9]+/g,"-").slice(0,70)+".ipynb",JSON.stringify(notebook),"application/x-ipynb+json");
  }
  return <><div ref={ref} className="plot" style={{ minHeight: height }} />
    <button type="button" className="small notebook-export" onClick={exportNotebook}>Export plot notebook</button></>;
}
