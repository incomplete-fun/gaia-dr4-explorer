"use client";

import Link from "next/link";
import { useAnalysisValue } from "@/lib/client/analysisView";
import { useEffect, useRef, useState } from "react";
import { fmt, num } from "@/lib/astro";
import type { Row } from "@/lib/types";

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    A?: any;
  }
}

const SCRIPT = "https://aladin.cds.unistra.fr/AladinLite/api/v3/latest/aladin.js";
let loader: Promise<any> | null = null;
function loadAladin(): Promise<any> {
  if (!loader) {
    loader = new Promise((resolve, reject) => {
      if (window.A) return resolve(window.A);
      const s = document.createElement("script");
      s.src = SCRIPT;
      s.charset = "utf-8";
      s.async = true;
      s.onload = () => (window.A ? window.A.init.then(() => resolve(window.A)) : reject(new Error("Aladin failed to load")));
      s.onerror = () => reject(new Error("Could not load Aladin Lite from CDS"));
      document.head.appendChild(s);
    });
  }
  return loader;
}

export const SURVEYS: Array<[string, string]> = [
  ["P/DSS2/color", "DSS2 colour"],
  ["P/PanSTARRS/DR1/color-z-zg-g", "Pan-STARRS DR1"],
  ["P/DESI-Legacy-Surveys/DR10/color", "Legacy Surveys DR10"],
  ["P/2MASS/color", "2MASS"],
  ["P/allWISE/color", "AllWISE"],
  ["P/Mellinger/color", "Mellinger (wide)"],
];

/** A Gaia DR4 neighbour as drawn on the sky view. */
export interface SkyStar {
  id: string;
  ra: number;
  dec: number;
  g: number | null;
  bpRp: number | null;
  plx: number | null;
  plxErr: number | null;
  pmra: number | null;
  pmdec: number | null;
  sep: number | null;
  /** Parallax and proper motion consistent with the target's (see `skyStars`). */
  comoving: boolean;
}

/** How many of the brightest neighbours get a magnitude label. */
const LABEL_N = 12;
const C_NB = "#f2a600";
const C_CO = "#ff5fd2";
const C_TARGET = "#00e0b0";

/**
 * Cone-search rows -> sky-view stars. A neighbour is flagged as a candidate co-moving companion when
 * the target has a well-measured parallax (ϖ/σ > 5) and a clear proper motion (> 10 mas/yr), the two
 * parallaxes agree within 3σ (combined), and the proper motions differ by less than 20% of the
 * target's (room for orbital motion and projection). This is a screening cut, not a membership test.
 */
export function skyStars(rows: Row[], targetId: string, target: Row | null): SkyStar[] {
  const tPlx = num(target?.parallax);
  const tPlxE = num(target?.parallax_error);
  const tPmra = num(target?.pmra);
  const tPmdec = num(target?.pmdec);
  const tPm = tPmra != null && tPmdec != null ? Math.hypot(tPmra, tPmdec) : null;
  const screen = tPlx != null && tPlxE != null && tPlx / tPlxE > 5 && tPm != null && tPm > 10;
  const out: SkyStar[] = [];
  for (const r of rows) {
    const id = String(r.source_id);
    const ra = num(r.ra);
    const dec = num(r.dec);
    if (id === targetId || ra == null || dec == null) continue;
    const s: SkyStar = {
      id,
      ra,
      dec,
      g: num(r.phot_g_mean_mag),
      bpRp: num(r.bp_rp),
      plx: num(r.parallax),
      plxErr: num(r.parallax_error),
      pmra: num(r.pmra),
      pmdec: num(r.pmdec),
      sep: num(r.sep_arcsec),
      comoving: false,
    };
    if (screen && s.plx != null && s.plxErr != null && s.pmra != null && s.pmdec != null) {
      const dPlx = Math.abs(s.plx - tPlx!) / Math.hypot(s.plxErr, tPlxE!);
      const dPm = Math.hypot(s.pmra - tPmra!, s.pmdec - tPmdec!);
      s.comoving = dPlx < 3 && dPm < 0.2 * tPm!;
    }
    out.push(s);
  }
  return out;
}

export default function Aladin({
  ra,
  dec,
  label,
  neighbours,
  radiusArcmin,
  fovArcmin = 4,
}: {
  ra: number;
  dec: number;
  label: string;
  neighbours?: SkyStar[];
  /** Cone-search radius the neighbours come from (drawn as a dashed circle). */
  radiusArcmin?: number;
  fovArcmin?: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const inst = useRef<any>(null);
  const layers = useRef<any[]>([]);
  const selOverlay = useRef<any>(null);
  const byId = useRef(new Map<string, SkyStar>());
  const [ready, setReady] = useState(0);
  const [survey, setSurvey] = useAnalysisValue("survey", SURVEYS[0][0], SURVEYS.map(([id]) => id));
  const [err, setErr] = useState<string | null>(null);
  const [hover, setHover] = useState<SkyStar | null>(null);
  const [sel, setSel] = useState<SkyStar | null>(null);

  useEffect(() => {
    let alive = true;
    loadAladin()
      .then((A) => {
        if (!alive || !box.current) return;
        box.current.innerHTML = "";
        const al = A.aladin(box.current, {
          survey: SURVEYS[0][0],
          fov: fovArcmin / 60,
          target: `${ra} ${dec}`,
          cooFrame: "ICRS",
          showReticle: false,
          showCooGridControl: true,
          showSimbadPointerControl: true,
          showFullscreenControl: true,
          showLayersControl: true,
          showProjectionControl: false,
          showFrame: true,
        });
        // Hollow ring (5″ radius) so the source itself stays visible
        const ov = A.graphicOverlay({ name: "Target", color: C_TARGET, lineWidth: 2 });
        al.addOverlay(ov);
        ov.add(A.circle(ra, dec, 5 / 3600));
        selOverlay.current = A.graphicOverlay({ name: "Selected", color: "#ffffff", lineWidth: 2 });
        al.addOverlay(selOverlay.current);
        const pick = (o: any) => {
          const id = o?.data?.source_id;
          return id != null ? (byId.current.get(String(id)) ?? null) : null;
        };
        al.on("objectClicked", (o: any) => setSel(pick(o)));
        al.on("objectHovered", (o: any) => setHover(pick(o)));
        al.on("objectHoveredStop", () => setHover(null));
        layers.current = [];
        inst.current = al;
        setReady((n) => n + 1);
      })
      .catch((e: Error) => setErr(e.message));
    return () => {
      alive = false;
    };
  }, [ra, dec, label, fovArcmin]);

  useEffect(() => {
    const al = inst.current;
    if (!al || !window.A) return;
    try {
      (al.setBaseImageLayer ?? al.setImageSurvey).call(al, survey);
    } catch {
      /* ignore */
    }
  }, [survey, ready]);

  // Neighbours: three catalogue layers (labelled brightest, the rest, candidate co-moving stars) plus the search circle.
  useEffect(() => {
    const A = window.A;
    const al = inst.current;
    if (!A || !al) return;
    for (const l of layers.current) {
      try {
        l.removeAll?.();
        al.removeLayer?.(l);
      } catch {
        /* ignore */
      }
    }
    layers.current = [];
    setSel(null);
    setHover(null);
    byId.current = new Map((neighbours ?? []).map((s) => [s.id, s]));
    if (!neighbours?.length) return;
    const bright = new Set(
      neighbours
        .filter((s) => s.g != null && !s.comoving)
        .sort((a, b) => a.g! - b.g!)
        .slice(0, LABEL_N)
        .map((s) => s.id),
    );
    const src = (s: SkyStar, lab: string) => A.source(s.ra, s.dec, { source_id: s.id, G: s.g != null ? s.g.toFixed(2) : "", label: lab });
    const cat = (name: string, color: string, shape: string, size: number, labelled: boolean, stars: SkyStar[], lab: (s: SkyStar) => string) => {
      if (!stars.length) return;
      const c = A.catalog({
        name,
        color,
        shape,
        sourceSize: size,
        ...(labelled ? { displayLabel: true, labelColumn: "label", labelColor: color, labelFont: "11px sans-serif" } : {}),
      });
      al.addCatalog(c);
      c.addSources(stars.map((s) => src(s, lab(s))));
      layers.current.push(c);
    };
    const gLab = (s: SkyStar) => (s.g != null ? `G ${s.g.toFixed(1)}` : "");
    cat("Gaia DR4 neighbours", C_NB, "square", 8, false, neighbours.filter((s) => !bright.has(s.id) && !s.comoving), gLab);
    cat(`Gaia DR4 · ${LABEL_N} brightest`, C_NB, "square", 12, true, neighbours.filter((s) => bright.has(s.id)), gLab);
    cat("Candidate co-moving", C_CO, "circle", 16, true, neighbours.filter((s) => s.comoving), (s) => `${gLab(s)} co-moving?`);
    if (radiusArcmin) {
      const ov = A.graphicOverlay({ name: `Search radius ${radiusArcmin}′`, color: C_NB, lineWidth: 1, lineDash: [4, 4] });
      al.addOverlay(ov);
      ov.add(A.circle(ra, dec, radiusArcmin / 60));
      layers.current.push(ov);
    }
  }, [neighbours, ready, ra, dec, radiusArcmin]);

  // White ring on the clicked star.
  useEffect(() => {
    const A = window.A;
    const ov = selOverlay.current;
    if (!A || !ov) return;
    ov.removeAll();
    if (sel) ov.add(A.circle(sel.ra, sel.dec, 3 / 3600));
  }, [sel, ready]);

  const focus = hover ?? sel;
  const nCo = neighbours?.filter((s) => s.comoving).length ?? 0;
  const pmTot = focus?.pmra != null && focus?.pmdec != null ? Math.hypot(focus.pmra, focus.pmdec) : null;

  return (
    <div>
      <div className="controls" style={{ marginBottom: 8 }}>
        <label>
          Survey
          <select value={survey} onChange={(e) => setSurvey(e.target.value)}>
            {SURVEYS.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <span>Scroll to zoom · drag to pan · click a marked star · powered by CDS Aladin Lite</span>
      </div>
      {err ? <div className="status error">{err}</div> : <div ref={box} className="sky-viewer" />}
      {neighbours && (
        <div className="sky-legend">
          <span>
            <i style={{ borderColor: C_TARGET, borderRadius: "50%" }} /> this source
          </span>
          <span>
            <i style={{ borderColor: C_NB }} /> Gaia DR4 neighbour{radiusArcmin ? ` (within ${radiusArcmin}′, dashed circle)` : ""}; the {LABEL_N} brightest are labelled with G
          </span>
          {nCo > 0 && (
            <span>
              <i style={{ borderColor: C_CO, borderRadius: "50%" }} /> {nCo} candidate co-moving (same ϖ within 3σ, μ within 20%)
            </span>
          )}
        </div>
      )}
      {neighbours && (
        <div className={`sky-pick${focus ? "" : " empty-pick"}`}>
          {focus ? (
            <>
              <b>Gaia DR4 {focus.id}</b>
              {focus.comoving && <span className="tag" style={{ color: C_CO }}>candidate co-moving</span>}
              <span>G {fmt(focus.g, 4)}</span>
              <span>BP−RP {fmt(focus.bpRp, 3)}</span>
              <span>
                ϖ {fmt(focus.plx, 3)}
                {focus.plxErr != null ? ` ± ${fmt(focus.plxErr, 2)}` : ""} mas
              </span>
              <span>μ {fmt(pmTot, 3)} mas/yr</span>
              <span>{fmt(focus.sep, 3)}″ from target</span>
              {focus === sel ? (
                <Link className="open" href={`/source/${focus.id}`}>
                  Open this source →
                </Link>
              ) : (
                <span className="muted" style={{ marginLeft: "auto" }}>click to select</span>
              )}
            </>
          ) : (
            <span>Hover over a marked star to see its Gaia DR4 values; click it to select it and get a link that opens it here.</span>
          )}
        </div>
      )}
    </div>
  );
}
