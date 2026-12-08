"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { gaiaTimeToDate } from "@/lib/astro";
import { coversPosition, fitsUrl, imageScope, regions, type ImagePreview } from "@/lib/crowded-images";
import { useTapResult } from "@/lib/client/useTapResult";
import type { LoadState } from "@/lib/client/useSourceData";
import { rowsAsObjects, type TableResult } from "@/lib/types";
import Plot from "./Plot";
import { Card, ErrorLine, Gate, Loading } from "./ui";

function Detector({ preview, id }: { preview: ImagePreview; id: string }) {
  const [overlay, setOverlay] = useState(true);
  const [selected, setSelected] = useState("");
  const star = preview.stars.find(s => s.id === selected);
  const { width, height, stepX, stepY } = preview;
  const stars = overlay ? preview.stars : [];
  return <>
    <div className="controls">
      <label><input type="checkbox" checked={overlay} disabled={!preview.stars.length} onChange={e => setOverlay(e.target.checked)} /> Reference-star overlay ({preview.stars.length})</label>
      {!!preview.stars.length && <label>Reference star <select value={selected} onChange={e => { setSelected(e.target.value); setOverlay(true); }}>
        <option value="">Select a source</option>{preview.stars.map((s,i) => <option key={i} value={s.id}>{s.id}</option>)}</select></label>}
    </div>
    <Plot height={385} data={[{ type: "scattergl", mode: "markers", x: stars.map(s => s.x), y: stars.map(s => s.y),
      customdata: stars.map(s => s.id), marker: { color: "#ffd45a", size: 6, symbol: "circle-open" },
      hovertemplate: "Gaia DR4 %{customdata}<br>x %{x:.1f} · y %{y:.1f}<extra></extra>" },
      { type: "scatter", mode: "markers", x: overlay && star ? [star.x] : [], y: overlay && star ? [star.y] : [],
        marker: { color: "#29ffee", size: 13, symbol: "circle-open" }, hoverinfo: "skip" }]}
      onClick={ev => { const id = ev.points?.[0]?.customdata; if (typeof id === "string") setSelected(id); }}
      layout={{ showlegend: false, uirevision: id, dragmode: "zoom", plot_bgcolor: "#07090b",
        xaxis: { range: [0.5,width + 0.5], title: { text: "Detector x [sample]" }, showgrid: false },
        yaxis: { range: [0.5,height + 0.5], title: { text: "Detector y [sample]" }, showgrid: false },
        images: [{ source: "data:image/png;base64," + preview.png, xref: "x", yref: "y", x: 0.5, y: Math.ceil(height/stepY)*stepY + 0.5,
          sizex: Math.ceil(width/stepX)*stepX, sizey: Math.ceil(height/stepY)*stepY, xanchor: "left", yanchor: "top", sizing: "stretch", layer: "below" }] }} />
    {star && <p><Link href={`/source/${star.id}`}>Explore Gaia DR4 {star.id}</Link> · RA {star.ra.toFixed(6)}°, Dec {star.dec.toFixed(6)}°</p>}
    <p className="note">{preview.date} · {width} × {height} detector samples. Display bins average up to {stepX} × {stepY} samples with an asinh stretch.
      {preview.fakePoints ? " This frame’s WCS used artificial reference points." : " Circles mark the bright sources used to fit this frame’s sky coordinates."}</p>
  </>;
}

function Observation({ region, id }: { region: string; id: string }) {
  const [state, setState] = useState<LoadState<ImagePreview>>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const ctl = new AbortController();
    setState({ state: "loading" });
    fetch(`/api/crowded-image?region=${region}&id=${id}`, { signal: ctl.signal }).then(async res => {
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Image download failed.");
      if (!ctl.signal.aborted) setState({ state: "done", data });
    }).catch(e => { if (!ctl.signal.aborted) setState({ state: "error", error: e.message }); });
    return () => ctl.abort();
  }, [region, id, attempt]);
  return <>
    <p><a href={fitsUrl(region, id)}>Download original FITS</a> · Image {id} · {regions[region]}</p>
    {state.state === "error" ? <ErrorLine error={state.error} onRetry={() => setAttempt(a => a + 1)} />
      : state.state === "done" ? <Detector preview={state.data} id={id} /> : <Loading label="Reading the Gaia FITS image" />}
  </>;
}

function Observations({ table, scope, initial }: { table: TableResult; scope: ReturnType<typeof imageScope>; initial: string }) {
  const [chosen, setChosen] = useState(initial);
  const rows = useMemo(() => {
    const rows = rowsAsObjects(table);
    return "ra" in scope ? rows.filter(r => coversPosition(r, scope.ra, scope.dec)) : rows;
  }, [table, scope]);
  if (!rows.length) return <p>No published Gaia crowded-field image covers this { "ra" in scope ? "position" : "region" }.</p>;
  const found = chosen ? rows.findIndex(r => String(r.image_id) === chosen) : 0;
  const select = (i: number) => {
    const id = String(rows[i].image_id);
    const url = new URL(window.location.href); url.searchParams.set("image", id);
    window.history.replaceState(null, "", url);
    setChosen(id);
  };
  if (found < 0) return <><p>The linked observation is outside this selection.</p><button onClick={() => select(0)}>Show first observation</button></>;
  const row = rows[found];
  return <><div className="controls">
    <button disabled={found === 0} onClick={() => select(found - 1)}>Previous observation</button>
    <label>Observation <select value={found} onChange={e => select(Number(e.target.value))}>
      {rows.map((r,i) => <option value={i} key={String(r.image_id)}>{i + 1} · {gaiaTimeToDate(Number(r.image_start_time))} · {String(r.image_id)}</option>)}
    </select></label>
    <button disabled={found === rows.length - 1} onClick={() => select(found + 1)}>Next observation</button>
  </div><p className="note">Observation {found + 1} of {rows.length}, ordered by acquisition time.</p>
    <Observation key={String(row.image_id)} region={String(row.region_name)} id={String(row.image_id)} /></>;
}

export function CrowdedImages({ query, initial }: { query: string; initial: string }) {
  const parsed = useMemo(() => {
    try { return { scope: imageScope(new URLSearchParams(query)) }; }
    catch (e) { return { error: (e as Error).message }; }
  }, [query]);
  const { result, retry } = useTapResult(parsed.scope ? "preset=images&" + query : null);
  const scope = parsed.scope;
  return <Card title="Gaia crowded-field images" hint="Browse Gaia Sky Mapper observations of nine crowded regions. Zoom into a frame or select a reference star to open its DR4 measurements.">
    <form className="controls" action="/images"><label>Sky region <select name="region" defaultValue={scope && "region" in scope ? scope.region : "BAADE_S_WINDOW"}>
      {Object.entries(regions).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label><button>Browse region</button></form>
    {parsed.error && <p role="alert">{parsed.error}</p>}
    {scope && "ra" in scope && <p>Images covering RA {scope.ra.toFixed(6)}°, Dec {scope.dec.toFixed(6)}°.</p>}
    {scope && <Gate st={result} label="Gaia image observations" onRetry={retry}>{table => <Observations table={table} scope={scope} initial={initial} />}</Gate>}
  </Card>;
}
