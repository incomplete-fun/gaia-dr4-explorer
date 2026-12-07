"use client";

// BP/RP spectra that do not depend on ESA's DataLink data server:
//   - the Gaia DR3 mean spectrum, flux-calibrated and sampled at 400–800 nm (GAVO Data Center mirror),
//   - the DR4 prototype XP spectrum of the self-organised-map neuron the source was assigned to (ESA TAP).

import { useEffect, useMemo, useState } from "react";
import { dr3Xp, tapQuery, type Dr3Xp } from "@/lib/client/api";
import { tableStatus, truthy, useRetryFailed, type SourceData } from "@/lib/client/useSourceData";
import { fmt, num } from "@/lib/astro";
import { rowsAsObjects, type TableResult } from "@/lib/types";
import { Card, ErrorLine, KV, Loading } from "../ui";
import Plot, { palette } from "../Plot";
import { ann, band } from "../annot";

type Load<T> = { state: "idle" | "loading" | "done" | "error"; data?: T; error?: string };

/** The DR3 counterpart: the probable match closest on the sky (dr3_neighbourhood). */
function dr3Match(d: SourceData): { id: string; sep: number | null; dmag: number | null } | null {
  const rows = d.rows("dr3_neighbourhood").filter((r) => r.dr3_source_id != null);
  if (!rows.length) return null;
  const best = [...rows].sort((a, b) => {
    const pa = truthy(a.probable_match) ? 0 : 1;
    const pb = truthy(b.probable_match) ? 0 : 1;
    return pa - pb || (num(a.angular_distance) ?? 1e9) - (num(b.angular_distance) ?? 1e9);
  })[0];
  if (!truthy(best.probable_match)) return null;
  return { id: String(best.dr3_source_id), sep: num(best.angular_distance), dmag: num(best.magnitude_difference) };
}

// Balmer lines (air, nm) and Na D. At XP resolution (tens of nm) only strong lines show, e.g. Balmer lines in A stars.
const LINES: Array<[number, string]> = [
  [410.17, "Hδ"],
  [434.05, "Hγ"],
  [486.13, "Hβ"],
  [589.3, "Na D"],
  [656.28, "Hα"],
];
// Strongest TiO absorption bands of M stars (band heads ≈ 705 and 759/767 nm); shaded "where present".
const TIO: Array<[number, number]> = [
  [705, 720],
  [759, 770],
];
// Wavelength range where BP (≈ 330–680 nm) and RP (≈ 640–1050 nm) overlap.
const XP_OVERLAP: [number, number] = [640, 680];

export function Dr3XpCard({ d }: { d: SourceData }) {
  const st = tableStatus(d, "dr3_neighbourhood");
  const match = useMemo(() => (st === "done" ? dr3Match(d) : null), [st, d]);
  const [res, setRes] = useState<Load<Dr3Xp>>({ state: "idle" });
  const [n, setN] = useState(0); // retry counter

  const matchId = match?.id ?? null;
  const refresh = d.refresh;
  useEffect(() => {
    if (!matchId) return;
    const ac = new AbortController();
    setRes({ state: "loading" });
    dr3Xp(matchId, ac.signal, refresh).then(
      (data) => setRes({ state: "done", data }),
      (e: Error) => !ac.signal.aborted && setRes({ state: "error", error: e.message }),
    );
    return () => ac.abort();
    // d.gen: "Reload all" starts over
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchId, n, d.gen]);
  useRetryFailed(d, res.state === "error", () => setN((k) => k + 1));

  const hint =
    "Gaia DR3 mean BP/RP spectrum, externally calibrated and sampled every 10 nm (400–800 nm), from the GAVO Data Center mirror. " +
    "This is the DR3 counterpart's spectrum (34 months of data); DR4's own mean spectrum is the coefficient card below, which needs ESA's data server. " +
    "Dotted lines mark Balmer lines (strong in A/B stars) and Na D; shaded bands mark the TiO molecular bands of M stars (only where present) and the 640–680 nm range where the BP and RP halves are joined. " +
    "Gaia observes from space, so there are no telluric (atmospheric) bands such as the O₂ A-band.";

  let body: React.ReactNode;
  if (st === "loading") body = <Loading label="Finding the DR3 counterpart" />;
  else if (st === "error") body = <div className="empty">Could not load dr3_neighbourhood, so the DR3 counterpart is unknown.</div>;
  else if (!match) body = <div className="empty">This source has no probable Gaia DR3 counterpart (dr3_neighbourhood), so there is no DR3 spectrum to show.</div>;
  else if (res.state === "error") body = <ErrorLine error={res.error ?? "error"} onRetry={() => setN((x) => x + 1)} />;
  else if (res.state !== "done" || !res.data) body = <Loading label="Loading the DR3 spectrum from GAVO" />;
  else if (!res.data.found)
    body = (
      <div className="empty">
        Gaia DR3 published no sampled XP spectrum for the counterpart {match.id} (DR3 released XP spectra mainly for G &lt; 17.65).
      </div>
    );
  else body = <Dr3XpPlot sp={res.data} />;

  return (
    <Card title="BP/RP spectrum (Gaia DR3, calibrated)" hint={hint} className="span-8">
      {body}
      {match && (
        <p className="note">
          DR3 counterpart {match.id}
          {match.sep != null ? `, ${fmt(match.sep, 3)} mas away` : ""}
          {match.dmag != null ? `, ΔG = ${fmt(match.dmag, 2)} mag` : ""} (dr3_neighbourhood, probable match).
          {res.data?.found ? ` Source: ${res.data.source}.` : ""}
        </p>
      )}
      {res.data?.found && (
        <p className="note">
          How to read: the overall slope is the star&apos;s colour, i.e. mostly its temperature (hot stars peak in the blue, cool stars beyond 800 nm), reddened by interstellar dust.
          Each point is a 10 nm sample of a low-resolution spectrum, so narrow lines are smeared out; only strong features such as Balmer lines in hot stars or TiO bands in M stars leave a
          visible dip. Wiggles around 640–680 nm can come from joining the BP and RP halves.
        </p>
      )}
    </Card>
  );
}

function Dr3XpPlot({ sp }: { sp: Dr3Xp }) {
  const p = palette();
  const scale = 1e-17;
  const f = sp.flux.map((v) => v / scale);
  const e = sp.flux_error.map((v) => v / scale);
  const hi = f.map((v, i) => v + e[i]);
  const lo = f.map((v, i) => v - e[i]);
  const ymax = Math.max(...hi) * 1.08;

  return (
    <Plot
      height={340}
      data={[
        { type: "scatter", mode: "lines", x: sp.wavelength, y: hi, line: { width: 0 }, showlegend: false, hoverinfo: "skip" },
        { type: "scatter", mode: "lines", x: sp.wavelength, y: lo, line: { width: 0 }, fill: "tonexty", fillcolor: "rgba(51,140,237,0.22)", name: "±1σ", hoverinfo: "skip" },
        {
          type: "scatter",
          mode: "lines+markers",
          x: sp.wavelength,
          y: f,
          line: { color: p.s[0], width: 2 },
          marker: { size: 5, color: p.s[0] },
          name: "DR3 mean spectrum",
          customdata: e,
          hovertemplate: "%{x} nm: %{y:.4g} ± %{customdata:.2g} ×10⁻¹⁷ W m⁻² nm⁻¹<extra></extra>",
        },
      ]}
      layout={{
        xaxis: { title: { text: "wavelength [nm]" }, range: [395, 805] },
        yaxis: { title: { text: "flux [10⁻¹⁷ W m⁻² nm⁻¹]" }, range: [Math.min(0, Math.min(...lo)), ymax] },
        ...ann(
          {
            shapes: LINES.map(([w]) => ({ type: "line", x0: w, x1: w, yref: "paper", y0: 0, y1: 1, line: { color: p.text2, width: 1, dash: "dot" } })),
            annotations: LINES.map(([w, t]) => ({ x: w, yref: "paper", y: 1, text: t, showarrow: false, yshift: 8, font: { size: 10, color: p.text2 } })),
          },
          ...TIO.map(([a, b], k) => band("x", a, b, k === 0 ? "TiO (M stars)" : "TiO", { opacity: 0.07 })),
          band("x", XP_OVERLAP[0], XP_OVERLAP[1], undefined, { opacity: 0.05 }),
          { annotations: [{ x: (XP_OVERLAP[0] + XP_OVERLAP[1]) / 2, yref: "paper", y: 0, yanchor: "bottom", text: "BP | RP join", showarrow: false, font: { size: 9, color: p.text2 } }] },
        ),
        legend: { y: -0.22, yanchor: "top" },
      }}
    />
  );
}

export function PrototypeXpCard({ d }: { d: SourceData }) {
  const st = tableStatus(d, "ap_class");
  const ac = d.row("ap_class");
  const ucaId = ac?.neuron_uca_id != null ? String(ac.neuron_uca_id) : null;
  const oaId = ac?.neuron_oa_id != null ? String(ac.neuron_oa_id) : null;
  const [res, setRes] = useState<Load<{ uca?: TableResult; oa?: TableResult }>>({ state: "idle" });
  const [n, setN] = useState(0);

  const refresh = d.refresh;
  useEffect(() => {
    if (!ucaId && !oaId) return;
    let live = true;
    setRes({ state: "loading" });
    const r: Record<string, string> = refresh ? { refresh: "1" } : {};
    Promise.all([
      ucaId ? tapQuery({ preset: "neuron", som: "uca", id: ucaId, ...r }) : Promise.resolve(undefined),
      oaId ? tapQuery({ preset: "neuron", som: "oa", id: oaId, ...r }) : Promise.resolve(undefined),
    ]).then(
      ([uca, oa]) => live && setRes({ state: "done", data: { uca, oa } }),
      (e: Error) => live && setRes({ state: "error", error: e.message }),
    );
    return () => {
      live = false;
    };
    // d.gen: "Reload all" starts over
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ucaId, oaId, n, d.gen]);
  useRetryFailed(d, res.state === "error", () => setN((k) => k + 1));

  const hint =
    "DR4 XP spectrum of the self-organised-map neuron this source was assigned to by the unsupervised classification (UCA) and, for outliers, the outlier analysis (OA). " +
    "It is the neuron's prototype, i.e. what spectra like this one look like, not the source's own spectrum. " +
    "A self-organising map arranges similar spectra next to each other on a 2-D grid of neurons; each neuron holds one prototype spectrum, and every source is assigned to the neuron whose prototype is closest to its own XP spectrum. The 'distance' says how close that match is (smaller = more typical).";

  let body: React.ReactNode;
  if (st === "loading") body = <Loading label="Loading ap_class" />;
  else if (!ucaId && !oaId) body = <div className="empty">This source is not assigned to a UCA or OA neuron in ap_class, so there is no prototype spectrum.</div>;
  else if (res.state === "error") body = <ErrorLine error={res.error ?? "error"} onRetry={() => setN((x) => x + 1)} />;
  else if (res.state !== "done" || !res.data) body = <Loading label="Loading the prototype spectrum" />;
  else body = <PrototypePlot uca={res.data.uca} oa={res.data.oa} />;

  return (
    <Card title="XP prototype spectrum (DR4 SOM neuron)" hint={hint} className="span-4">
      {body}
      {ac && (ucaId || oaId) && (
        <KV
          items={[
            !!ucaId && ["UCA neuron", `${ucaId} (distance ${fmt(ac.neuron_uca_dist, 3)})`],
            !!oaId && ["OA neuron", `${oaId} (distance ${fmt(ac.neuron_oa_dist, 3)}, percentile ${fmt(ac.neuron_oa_dist_percentile_rank)})`],
          ]}
        />
      )}
      {(ucaId || oaId) && <p className="note">This is the neuron&apos;s typical spectrum, not this source&apos;s own. Shaded: 640–680 nm, where the BP and RP halves meet (a step there is the join, not a stellar feature). The smaller the neuron distance below, the closer this source&apos;s spectrum is to the prototype.</p>}
    </Card>
  );
}

function PrototypePlot({ uca, oa }: { uca?: TableResult; oa?: TableResult }) {
  const p = palette();
  const traces: Record<string, unknown>[] = [];
  const add = (t: TableResult | undefined, name: string, color: string) => {
    if (!t) return;
    const rows = rowsAsObjects(t);
    if (!rows.length) return;
    traces.push({
      type: "scatter",
      mode: "lines",
      x: rows.map((r) => num(r.xp_spectrum_prototype_wavelength)),
      y: rows.map((r) => num(r.xp_spectrum_prototype_flux)),
      line: { color, width: 2 },
      name: `${name} (row ${rows[0].neuron_row_index}, col ${rows[0].neuron_column_index})`,
      hovertemplate: "%{x:.1f} nm: %{y:.4g}<extra></extra>",
    });
  };
  add(uca, "UCA prototype", p.s[2]);
  add(oa, "OA prototype", p.s[3]);
  if (!traces.length) return <div className="empty">The archive returned no prototype spectrum for this neuron.</div>;
  return (
    <Plot
      height={300}
      data={traces}
      layout={{
        xaxis: { title: { text: "wavelength [nm]" } },
        yaxis: { title: { text: "normalised flux" } },
        legend: { y: -0.3, yanchor: "top" },
        showlegend: true,
        ...ann(band("x", 640, 680, undefined, { opacity: 0.08 })),
      }}
    />
  );
}
