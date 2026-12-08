"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRetryFailed, type SourceData } from "@/lib/client/useSourceData";
import { useAnalysisValue } from "@/lib/client/analysisView";
import { CONE_RADII_ARCMIN } from "@/lib/search";
import { MAX_COMPARE } from "@/lib/compare";
import { tapQuery } from "@/lib/client/api";
import { fmt, num } from "@/lib/astro";
import { rowsAsObjects, type Row, type TableResult } from "@/lib/types";
import { Card, DownloadButtons, ErrorLine, Loading } from "../ui";
import Plot, { palette } from "../Plot";
import { ann, arrow, band, corner, hexA, hline, label, vline, type AnnParts } from "../annot";
import Aladin, { skyStars } from "../Aladin";
import { ClusterMembers } from "../ClusterMembers";
import { ResidualImage } from "../ResidualImage";

export default function Field({ d }: { d: SourceData }) {
  const gs = d.row("gaia_source") ?? d.row("all_source_astrometry");
  const ra = num(gs?.ra);
  const dec = num(gs?.dec);
  const [applied, setApplied] = useAnalysisValue("radius", "1", CONE_RADII_ARCMIN.map(String));
  const [draft, setDraft] = useState<string | null>(null);
  const radius = Number(applied);
  const [attempt, setAttempt] = useState(0);
  const [res, setRes] = useState<{ state: "idle" | "loading" | "done" | "error"; data?: TableResult; error?: string; slow?: boolean }>({ state: "idle" });
  const retry = () => setAttempt((n) => n + 1);
  useRetryFailed(d, res.state === "error", retry);
  useEffect(() => {
    if (ra == null || dec == null) return;
    const ctl = new AbortController();
    setRes({ state: "loading" });
    const params: Record<string, string> = { preset: "cone", ra: ra.toFixed(8), dec: dec.toFixed(8), r: (radius / 60).toFixed(5) };
    if (d.refresh) params.refresh = "1";
    tapQuery(params, ctl.signal, () => { if (!ctl.signal.aborted) setRes({ state: "loading", slow: true }); }).then(
      (data) => { if (!ctl.signal.aborted) setRes({ state: "done", data }); },
      (err: Error) => { if (!ctl.signal.aborted) setRes({ state: "error", error: err.message }); },
    );
    return () => ctl.abort();
  }, [ra, dec, radius, d.refresh, d.gen, attempt]);

  const rows = useMemo(() => (res.data ? rowsAsObjects(res.data) : []), [res.data]);
  const nb = rows.filter((r) => String(r.source_id) !== d.sourceId);
  const stars = useMemo(() => (res.state === "done" ? skyStars(rows, d.sourceId, gs) : undefined), [res.state, rows, d.sourceId, gs]);

  if (ra == null || dec == null) return <div className="grid">
    <ResidualImage d={d} />
    <p className="span-12 empty">The field charts require a catalogue position.</p>
  </div>;

  return (
    <div className="grid">
      <ResidualImage d={d} />
      <Card
        title="Cone search"
        hint="Gaia DR4 sources around the target (gaiadr4.gaia_source)."
        className="span-12"
        right={
          <>
            <label>
              radius
              <select value={draft ?? applied} onChange={(e) => setDraft(e.target.value)}>
                {CONE_RADII_ARCMIN.map((r) => (
                  <option key={r} value={r}>
                    {r}′
                  </option>
                ))}
              </select>
            </label>
            <button className="small" onClick={() => { if (draft && draft !== applied) setApplied(draft); else retry(); setDraft(null); }}>
              Search
            </button>
            {res.data && <DownloadButtons table={res.data} base={`gaia_dr4_cone_${d.sourceId}`} />}
          </>
        }
      >
        {res.state === "loading" && <Loading label="Running cone search" slow={res.slow} />}
        {res.state === "error" && <ErrorLine error={res.error!} onRetry={retry} />}
        {res.state === "done" && <div className="note">{nb.length} neighbours within {radius}′ (max 3000).</div>}
      </Card>

      <Card title="Sky chart" hint="Survey image around the target with the Gaia DR4 neighbours from the cone search overlaid; the view is sized to the search radius. Hover a marker for its values, click it to select it and open it." className="span-6">
        <p><Link href={`/images?ra=${ra}&dec=${dec}`}>Find Gaia images covering this position</Link></p>
        <p><Link href={`/dust?ra=${ra}&dec=${dec}&radius=${radius/60}`}>Measure dust along this sightline</Link></p>
        <Aladin ra={ra} dec={dec} label={String(gs?.designation ?? d.sourceId)} neighbours={stars} radiusArcmin={radius} fovArcmin={Math.max(1, 2.3 * radius)} />
        <p className="note">
          How to read: the teal ring (5″ radius) marks the target’s Gaia position; orange squares are Gaia DR4 neighbours within {radius}′ (dashed circle), the 12 brightest labelled with their G magnitude; pink circles, if any, share the target’s parallax and proper motion and are candidate companions. The background image was taken at a
          different epoch than Gaia, so a high-proper-motion star can sit visibly off its ring. Image sources without a square lie outside the search radius, are fainter than Gaia’s limit, or are not resolved by Gaia.
        </p>
      </Card>

      {res.state === "done" && (
        <>
          <ClusterMembers key={`${d.sourceId}-${radius}`} rows={rows} ra={ra} dec={dec} radius={radius} />
          <Card title="Field map" hint="Offsets of the neighbours from the target on the sky (north up, east left); marker size scales with brightness (G). The dotted circle is the search radius." className="span-6">
            <FieldMap rows={nb} ra={ra} dec={dec} target={gs!} radius={radius} />
          </Card>
          <Card title="Vector-point diagram" hint="Proper motions of the neighbours (μα* vs μδ). Stars moving together through space, such as wide binaries and cluster members, sit at the same point as the target; unrelated background stars crowd toward μ = 0." className="span-6">
            <VPD rows={nb} target={gs!} />
          </Card>
          <Card title="Colour–magnitude of the field" hint="Apparent G vs BP−RP of the neighbours. Magnitudes are apparent, so stars at different distances are mixed; a companion at the same distance would lie on the same sequence as the target." className="span-6">
            <FieldCMD rows={nb} target={gs!} />
          </Card>
          <Card title="Parallax and proper-motion distributions" hint="Neighbours within the search radius, with this source marked (line) and its ±1σ uncertainty (band). A physical companion shares the parallax and proper motion, so it would lie at or near the line in both panels, within its own (usually larger) uncertainties." className="span-12">
            <FieldHists rows={nb} target={gs!} />
          </Card>
          <Card title="Neighbours" hint="Click a source_id to explore it." className="span-12">
            <NeighbourTable rows={nb} target={gs!} />
          </Card>
        </>
      )}
    </div>
  );
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type AnyObj = Record<string, any>;

/** k-σ error ellipse of a 2-D measurement (errors ea, eb and correlation rho) centred on (a, b). */
function errEllipse(a: number, b: number, ea: number, eb: number, rho: number, k: number) {
  const sxx = ea * ea, syy = eb * eb, sxy = rho * ea * eb;
  const tr = sxx + syy, det = sxx * syy - sxy * sxy;
  const disc = Math.sqrt(Math.max((tr * tr) / 4 - det, 0));
  const l1 = tr / 2 + disc;
  const l2 = Math.max(tr / 2 - disc, 0);
  const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const xs: number[] = [], ys: number[] = [];
  for (let i = 0; i <= 80; i++) {
    const t = (2 * Math.PI * i) / 80;
    const u = k * Math.sqrt(l1) * Math.cos(t);
    const v = k * Math.sqrt(l2) * Math.sin(t);
    xs.push(a + u * Math.cos(ang) - v * Math.sin(ang));
    ys.push(b + u * Math.sin(ang) + v * Math.cos(ang));
  }
  return { xs, ys, semi: k * Math.sqrt(l1) };
}

/** Pixel offset for a label arrow that points from the plot centre side toward (x, y). */
function towardCentre(x: number, y: number, cx: number, cy: number, k = 45, xReversed = false) {
  const sx = (x > cx ? -1 : 1) * (xReversed ? -1 : 1);
  return { ax: sx * k, ay: y > cy ? k * 0.8 : -k * 0.8 };
}

/** Centred note for a plot that has no neighbour points to show. */
function emptyNote(text: string): AnnParts {
  const p = palette();
  return { annotations: [{ xref: "paper", yref: "paper", x: 0.5, y: 0.5, text, showarrow: false, font: { size: 11, color: p.text2 } }] };
}

function FieldMap({ rows, ra, dec, target, radius }: { rows: Row[]; ra: number; dec: number; target: Row; radius: number }) {
  const p = palette();
  const cd = Math.cos((dec * Math.PI) / 180);
  const x = rows.map((r) => ((num(r.ra)! - ra) * cd * 3600));
  const y = rows.map((r) => (num(r.dec)! - dec) * 3600);
  const g = rows.map((r) => num(r.phot_g_mean_mag) ?? 21);
  const size = g.map((m) => Math.max(5, Math.min(22, 5 + (20.5 - m) * 1.6)));
  const R = radius * 60; // arcsec
  const seps = x.map((xi, i) => Math.hypot(xi, y[i]));
  const iNear = seps.length ? seps.indexOf(Math.min(...seps)) : -1;
  const tgt = label(0, 0, "target", { arrow: true, ax: 34, ay: -30 });
  tgt.annotations![0].standoff = 9;
  return (
    <>
      <Plot
        height={380}
        data={[
          {
            type: "scattergl",
            mode: "markers",
            x,
            y,
            marker: { size, color: p.s[0], opacity: 0.85, line: { color: p.surface, width: 1 } },
            text: rows.map((r) => `${r.source_id}<br>G=${fmt(r.phot_g_mean_mag, 4)} · ϖ=${fmt(r.parallax, 3)} · sep ${fmt(r.sep_arcsec, 3)}″`),
            hovertemplate: "%{text}<extra></extra>",
            name: "neighbours",
          },
          {
            type: "scatter",
            mode: "markers",
            x: [0],
            y: [0],
            marker: { size: 16, symbol: "star", color: p.s[1], line: { color: p.surface, width: 2 } },
            name: "target",
            hovertemplate: `target G=${fmt(target.phot_g_mean_mag, 4)}<extra></extra>`,
          },
        ]}
        layout={{
          showlegend: false,
          xaxis: { title: { text: "Δα* [arcsec] (east ←)" }, range: [R * 1.12, -R * 1.12] },
          yaxis: { title: { text: "Δδ [arcsec]" }, range: [-R * 1.1, R * 1.18], scaleanchor: "x", scaleratio: 1 },
          ...ann(
            {
              shapes: [{ type: "circle", xref: "x", yref: "y", x0: -R, x1: R, y0: -R, y1: R, line: { color: p.text2, width: 1, dash: "dot" }, fillcolor: hexA(p.text2, 0.03), layer: "below" }],
              annotations: [{ xref: "x", yref: "y", x: 0, y: R, yanchor: "bottom", text: `search radius ${radius}′ = ${fmt(R, 3)}″`, showarrow: false, font: { size: 10, color: p.text2 }, bgcolor: hexA(p.surface, 0.75), borderpad: 2 }],
            },
            tgt,
            corner("N ↑   E ←", "bottom-left"),
            corner("larger marker = brighter (G)", "top-left"),
          ),
        }}
      />
      <p className="note">
        How to read: the target is at the centre; each dot is a Gaia DR4 neighbour at its offset on the sky.{" "}
        {iNear >= 0 ? `Nearest neighbour: ${fmt(seps[iNear], 3)}″ away (G = ${fmt(rows[iNear].phot_g_mean_mag, 4)}). ` : "No neighbours in the search radius. "}
        Sources closer than about 1–2″ can contaminate the target’s photometry and spectra (see the blending flags).
      </p>
    </>
  );
}

function VPD({ rows, target }: { rows: Row[]; target: Row }) {
  const p = palette();
  const pr = rows.filter((r) => num(r.pmra) != null && num(r.pmdec) != null);
  const ta = num(target.pmra);
  const tb = num(target.pmdec);
  const ea = num(target.pmra_error);
  const eb = num(target.pmdec_error);
  const rho = num(target.pmra_pmdec_corr) ?? 0;
  const xs = pr.map((r) => num(r.pmra)!);
  const ys = pr.map((r) => num(r.pmdec)!);
  const allX = ta != null ? [...xs, ta, 0] : [...xs, 0];
  const allY = tb != null ? [...ys, tb, 0] : [...ys, 0];
  const spanX = Math.max(...allX) - Math.min(...allX) || 1;
  const spanY = Math.max(...allY) - Math.min(...allY) || 1;
  const e3 = ta != null && tb != null && ea != null && eb != null ? errEllipse(ta, tb, ea, eb, rho, 3) : null;
  const showEll = e3 != null && e3.semi > 0.01 * Math.max(spanX, spanY);
  const cx = (Math.max(...allX) + Math.min(...allX)) / 2;
  const cy = (Math.max(...allY) + Math.min(...allY)) / 2;
  const off = ta != null && tb != null ? towardCentre(ta, tb, cx, cy) : { ax: 40, ay: -40 };
  const comove = ta != null && tb != null ? label(ta, tb, "co-moving companions<br>would sit here", { arrow: true, ...off }) : null;
  if (comove) comove.annotations![0].standoff = 10;
  return (
    <>
      <Plot
        height={380}
        data={[
          {
            type: "scattergl",
            mode: "markers",
            x: xs,
            y: ys,
            marker: { size: 6, color: p.s[0], opacity: 0.7 },
            text: pr.map((r) => `${r.source_id}<br>ϖ=${fmt(r.parallax, 3)}`),
            hovertemplate: "%{text}<br>μα*=%{x:.3f} μδ=%{y:.3f}<extra></extra>",
            name: "neighbours",
          },
          ...(showEll ? [{ type: "scattergl", mode: "lines", x: e3!.xs, y: e3!.ys, line: { color: p.text2, width: 1, dash: "dot" }, name: "target 3σ", hoverinfo: "name" }] : []),
          { type: "scatter", mode: "markers", x: [ta], y: [tb], marker: { size: 16, symbol: "star", color: p.s[1], line: { color: p.surface, width: 2 } }, name: "target" },
        ]}
        layout={{
          showlegend: false,
          xaxis: { title: { text: "μα* [mas/yr]" } },
          yaxis: { title: { text: "μδ [mas/yr]" } },
          ...ann(
            vline(0, "μ = 0", { dash: "dot" }),
            hline(0, undefined, { dash: "dot" }),
            comove,
            !pr.length && emptyNote("no neighbours with proper motions in the search radius"),
          ),
        }}
      />
      <p className="note">
        How to read: each dot is a neighbour’s proper motion. The dotted cross marks μ = 0, toward which distant background stars crowd. A wide binary companion or fellow cluster member shares the target’s motion (up to its own errors and a small
        orbital difference), so it would sit on the star.{" "}
        {showEll ? "The dotted ellipse is the target’s 3σ uncertainty." : e3 ? `The target’s own 3σ uncertainty (${fmt(e3.semi, 2)} mas/yr) is smaller than its marker.` : ""}
      </p>
    </>
  );
}

function FieldCMD({ rows, target }: { rows: Row[]; target: Row }) {
  const p = palette();
  const pr = rows.filter((r) => num(r.bp_rp) != null && num(r.phot_g_mean_mag) != null);
  const tc = num(target.bp_rp);
  const tg = num(target.phot_g_mean_mag);
  const cs = pr.map((r) => num(r.bp_rp)!);
  const gs = pr.map((r) => num(r.phot_g_mean_mag)!);
  const allC = tc != null ? [...cs, tc] : cs;
  const allG = tg != null ? [...gs, tg] : gs;
  // Extinction vector for A_V = 1 mag: A_G ≈ 0.789, E(BP−RP) ≈ 1.002 − 0.589 = 0.413 (Wang & Chen 2019); placed in the bright, blue corner.
  let redd: AnnParts | null = null;
  if (allC.length >= 2) {
    const cMin = Math.min(...allC);
    const gMin = Math.min(...allG);
    const gMax = Math.max(...allG);
    const x0 = cMin + 0.05;
    const y0 = gMin + 0.1 * Math.max(gMax - gMin, 1);
    redd = arrow(x0, y0, x0 + 0.413, y0 + 0.789, "reddening, A<sub>V</sub> = 1 mag");
    Object.assign(redd.annotations![0], { xanchor: "left", yanchor: "bottom" });
  }
  const tgt = tc != null && tg != null ? label(tc, tg, "target", { arrow: true, ax: 36, ay: -28 }) : null;
  if (tgt) tgt.annotations![0].standoff = 9;
  return (
    <>
      <Plot
        height={380}
        data={[
          { type: "scattergl", mode: "markers", x: cs, y: gs, marker: { size: 6, color: p.s[0], opacity: 0.7 }, text: pr.map((r) => String(r.source_id)), hovertemplate: "%{text}<br>BP−RP=%{x:.3f} G=%{y:.3f}<extra></extra>", name: "neighbours" },
          { type: "scatter", mode: "markers", x: [tc], y: [tg], marker: { size: 16, symbol: "star", color: p.s[1], line: { color: p.surface, width: 2 } }, name: "target" },
        ]}
        layout={{
          showlegend: false,
          xaxis: { title: { text: "BP − RP [mag]" } },
          yaxis: { title: { text: "G [mag]" }, autorange: "reversed" },
          ...ann(
            tc != null && vline(tc),
            tg != null && hline(tg),
            tgt,
            redd,
            hline(21, "≈ Gaia faint limit", { at: "right", yanchor: "bottom" }),
            corner("↑ brighter   redder →", "top-right"),
            !pr.length && emptyNote("no neighbours with BP−RP in the search radius"),
          ),
        }}
      />
      <p className="note">
        How to read: up is brighter, right is redder (cooler or more reddened). Because these are apparent magnitudes, a nearby dwarf and a distant giant can sit at the same place;
        compare with the parallaxes below. Dust moves stars {redd ? "along the arrow" : "fainter and redder"} (A<sub>G</sub>/A<sub>V</sub> ≈ 0.79, E(BP−RP)/A<sub>V</sub> ≈ 0.41 for a typical star; Wang &amp; Chen 2019).
        Dotted lines cross at the target.
      </p>
    </>
  );
}

function NeighbourTable({ rows, target }: { rows: Row[]; target: Row }) {
  const [pinned, setPinned] = useState<string[]>([]);
  const sourceIds = [String(target.source_id), ...pinned];
  function toggle(id: string) {
    setPinned((ids) => ids.includes(id) ? ids.filter((v) => v !== id) : ids.length < MAX_COMPARE - 1 ? [...ids, id] : ids);
  }
  const tp = num(target.parallax);
  const tpe = num(target.parallax_error);
  return (
    <div>
      <p><Link href={`/compare?ids=${sourceIds.join(",")}`}>Compare target{pinned.length > 0 ? ` and ${pinned.length} pinned neighbour${pinned.length === 1 ? "" : "s"}` : " with other sources"}</Link></p>
      <div className="table-wrap">
      <table className="data">
        <thead>
          <tr>
            {["Pin", "source_id", "sep [″]", "G", "BP−RP", "ϖ [mas]", "μα*", "μδ", "RV", "RUWE", "ϖ consistent?"].map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, 500).map((r) => {
            const p = num(r.parallax);
            const pe = num(r.parallax_error);
            const cons = p != null && pe != null && tp != null && tpe != null ? Math.abs(p - tp) / Math.hypot(pe, tpe) < 3 : null;
            return (
              <tr key={String(r.source_id)}>
                <td><input type="checkbox" aria-label={`Pin ${r.source_id}`} checked={pinned.includes(String(r.source_id))}
                  disabled={pinned.length >= MAX_COMPARE - 1 && !pinned.includes(String(r.source_id))} onChange={() => toggle(String(r.source_id))} /></td>
                <td className="mono">
                  <Link href={`/source/${r.source_id}`}>{String(r.source_id)}</Link>
                </td>
                <td className="num">{fmt(r.sep_arcsec, 4)}</td>
                <td className="num">{fmt(r.phot_g_mean_mag, 5)}</td>
                <td className="num">{fmt(r.bp_rp, 4)}</td>
                <td className="num">{fmt(r.parallax, 4)}</td>
                <td className="num">{fmt(r.pmra, 4)}</td>
                <td className="num">{fmt(r.pmdec, 4)}</td>
                <td className="num">{fmt(r.radial_velocity, 4)}</td>
                <td className="num">{fmt(r.ruwe, 3)}</td>
                <td>{cons == null ? "—" : cons ? "yes (<3σ)" : "no"}</td>
              </tr>
            );
          })}
        </tbody>
      </table></div>
    </div>
  );
}

function FieldHists({ rows, target }: { rows: Row[]; target: Row }) {
  const p = palette();
  const plx = rows.map((r) => num(r.parallax)).filter((v): v is number => v != null);
  const pmt = rows
    .map((r) => (num(r.pmra) != null && num(r.pmdec) != null ? Math.hypot(num(r.pmra)!, num(r.pmdec)!) : null))
    .filter((v): v is number => v != null);
  const tp = num(target.parallax);
  const tpe = num(target.parallax_error);
  const ta = num(target.pmra);
  const tb = num(target.pmdec);
  const tpm = ta != null && tb != null ? Math.hypot(ta, tb) : null;
  // uncertainty of |μ| propagated from σμα*, σμδ and their correlation
  const ea = num(target.pmra_error);
  const eb = num(target.pmdec_error);
  const rho = num(target.pmra_pmdec_corr) ?? 0;
  const tpme = tpm && ea != null && eb != null ? Math.sqrt(Math.max((ta! * ea) ** 2 + (tb! * eb) ** 2 + 2 * ta! * tb! * rho * ea * eb, 0)) / tpm : null;
  if (plx.length < 3) return <div className="empty">Too few neighbours with astrometry for a distribution.</div>;
  // A solid "this source" line in the highlight colour, a ±1σ band, and a text-coloured label just above the plot.
  // If the source lies far outside the field distribution (e.g. Proxima Cen), keep the axis on the field and point off-scale instead.
  const mark = (x: number | null, e: number | null, xa: string, ya: string, vals: number[], text: string): { parts: AnnParts | null; range?: number[] } => {
    if (x == null || !vals.length) return { parts: null };
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    const w = Math.max(hi - lo, 1e-9);
    const chip = { showarrow: false, font: { size: 10, color: p.text2 }, bgcolor: hexA(p.surface, 0.75), borderpad: 2 };
    if (x > hi + 0.5 * w || x < lo - 0.5 * w) {
      const right = x > hi;
      return {
        range: [lo - 0.04 * w, hi + 0.04 * w],
        parts: { annotations: [{ xref: `${xa} domain`, yref: `${ya} domain`, x: right ? 1 : 0, y: 1, yanchor: "bottom", xanchor: right ? "right" : "left", text: right ? `${text} (off scale) →` : `← ${text} (off scale)`, ...chip } as AnyObj] },
      };
    }
    const lo2 = Math.min(lo, x);
    const rightSide = (x - lo2) / Math.max(Math.max(hi, x) - lo2, 1e-9) > 0.6;
    return {
      parts: ann(
        e != null && e > 0 && band("x", x - e, x + e, undefined, { xref: xa, yref: ya, color: p.s[1], opacity: 0.1 }),
        vline(x, undefined, { xref: xa, yref: ya, color: p.s[1], dash: "solid", width: 2 }),
        { annotations: [{ xref: xa, yref: `${ya} domain`, x, y: 1, yanchor: "bottom", xanchor: rightSide ? "right" : "left", xshift: rightSide ? 6 : -6, text, ...chip } as AnyObj] },
      ),
    };
  };
  const mPlx = mark(tp, tpe, "x", "y", plx, `this source: ϖ = ${fmt(tp, 4)} ± ${fmt(tpe, 2)} mas`);
  const mPm = mark(tpm, tpme, "x2", "y2", pmt, `this source: |μ| = ${fmt(tpm, 4)}${tpme != null ? ` ± ${fmt(tpme, 2)}` : ""} mas/yr`);
  const nCons =
    tp != null && tpe != null
      ? rows.filter((r) => {
          const v = num(r.parallax);
          const e = num(r.parallax_error);
          return v != null && e != null && Math.abs(v - tp) / Math.hypot(e, tpe) < 3;
        }).length
      : null;
  return (
    <>
      <Plot
        height={320}
        data={[
          { type: "histogram", x: plx, xaxis: "x", yaxis: "y", marker: { color: p.s[0], line: { color: p.surface, width: 1 } }, name: "neighbours", nbinsx: 40, hovertemplate: "ϖ %{x}: %{y}<extra></extra>" },
          { type: "histogram", x: pmt, xaxis: "x2", yaxis: "y2", marker: { color: p.s[0], line: { color: p.surface, width: 1 } }, name: "neighbours", showlegend: false, nbinsx: 40, hovertemplate: "μ %{x}: %{y}<extra></extra>" },
        ]}
        layout={{
          showlegend: false,
          grid: { rows: 1, columns: 2, pattern: "independent" },
          margin: { t: 30 },
          xaxis: { title: { text: "parallax [mas]" }, domain: [0, 0.46], ...(mPlx.range ? { range: mPlx.range } : {}) },
          yaxis: { title: { text: "neighbours" } },
          xaxis2: { title: { text: "total proper motion [mas/yr]" }, domain: [0.54, 1], ...(mPm.range ? { range: mPm.range } : {}) },
          yaxis2: { title: { text: "neighbours" } },
          bargap: 0.05,
          ...ann(mPlx.parts, mPm.parts, plx.some((v) => v <= 0) && vline(0, undefined, { xref: "x", yref: "y", dash: "dash" })),
        }}
      />
      <p className="note">
        How to read: bars count neighbours; the orange line is this source and the shaded band its ±1σ range (often thinner than the line). The dashed line marks ϖ = 0. Most field stars are distant, so their
        parallaxes pile up near 0 (noise scatters some below 0, which is allowed for a measurement) and their proper motions are small. A neighbour close to the line in both panels, within the combined uncertainties, is a candidate companion.{" "}
        {nCons != null ? `${nCons} of ${rows.length} neighbours have a parallax consistent with this source within 3σ (see the table).` : ""}
      </p>
    </>
  );
}
