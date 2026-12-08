"use client";

import { useEffect, useMemo, useState } from "react";
import { datalink } from "@/lib/client/api";
import type { LoadState, SourceData } from "@/lib/client/useSourceData";
import { calibrateXp, readCalibration, type CalibratedSpectrum } from "@/lib/xp-calibration";
import { xpMean } from "@/lib/products";
import type { DatalinkResult } from "@/lib/types";
import Plot, { palette } from "./Plot";
import { SpectralTwins } from "./SpectralTwins";
import { num } from "@/lib/astro";
import { Card, ErrorLine, Gate, Loading } from "./ui";

type Model = ReturnType<typeof readCalibration>;
let pending: Promise<Model> | undefined;
function loadModel() {
  return pending ??= fetch("/calibration/dr4-basic-v1.bin").then(async res => {
    if (!res.ok) throw new Error("Could not load the DR4 calibration.");
    return readCalibration(await res.arrayBuffer());
  }).catch(e => { pending = undefined; throw e; });
}

function Spectra({ products, field }: { products: { id: string; dl: DatalinkResult }[]; field?: {ra:number;dec:number;colour:number} }) {
  const [model, setModel] = useState<LoadState<Model>>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setModel({ state: "loading" });
    loadModel().then(data => active && setModel({ state: "done", data }), e => active && setModel({ state: "error", error: e.message }));
    return () => { active = false; };
  }, [attempt]);
  const results = useMemo(() => model.state === "done" ? products.map(({ id, dl }) => {
    const raw = xpMean(dl);
    if (!raw) return { id, message: "No mean BP/RP spectrum was published." };
    try { return { id, spectrum: calibrateXp(raw.meta, model.data) }; }
    catch (e) { return { id, message: (e as Error).message }; }
  }) : [], [model, products]);
  if (model.state === "error") return <ErrorLine error={model.error} onRetry={() => setAttempt(a => a + 1)} />;
  if (model.state !== "done") return <Loading label="Loading DR4 calibration" />;
  const colors = palette().s;
  const traces = results.flatMap(({ id, spectrum }, index) => {
    if (!spectrum) return [];
    const { wavelength: x, flux, error }: CalibratedSpectrum = spectrum;
    const color = colors[index];
    const bound = (sign: number) => error.map((e, i) => e == null ? null : flux[i] + sign * e);
    const base = { type: "scatter", mode: "lines", x, legendgroup: id };
    return [
      { ...base, y: bound(-1), line: { width: 0 }, showlegend: false, hoverinfo: "skip" },
      { ...base, y: bound(1), line: { width: 0 }, fill: "tonexty", fillcolor: color + "30", showlegend: false, hoverinfo: "skip" },
      { ...base, y: flux, name: id, line: { color, width: 1.5 }, hovertemplate: "%{x} nm · %{y:.4e} W m⁻² nm⁻¹<extra>%{fullData.name}</extra>" },
    ];
  });
  return <>{results.map(r => r.message ? <p key={r.id} className="empty">{r.id} · {r.message}</p>
    : r.spectrum?.error.some(e => e == null) && <p key={r.id} className="note">{r.id} · Shading is available only where the archive supplies usable coefficient covariance.</p>)}
    {!!traces.length && <><Plot data={traces} height={380} layout={{ xaxis: { title: { text: "Wavelength [nm]" } },
      yaxis: { title: { text: "Spectral flux density [W m⁻² nm⁻¹]" }, exponentformat: "power" }, showlegend: products.length > 1 }} />
      <p className="note">Shading shows the pointwise ±1σ statistical uncertainty. Neighbouring wavelengths are correlated. GaiaXPy 3.0.0 DR4 basic calibration, with the published input correction and all coefficients.</p></>}
    {field && results[0]?.spectrum && <SpectralTwins {...field} id={results[0].id} source={results[0].spectrum} model={model.data} />}
  </>;
}

export function CalibratedXpCard({ d }: { d: SourceData }) {
  const row=d.row("gaia_source");
  const ra=num(row?.ra), dec=num(row?.dec), colour=num(row?.bp_rp);
  const dl=d.dl("MEAN_SPECTRUM_XP");
  const products=useMemo(()=>dl ? [{id:d.sourceId,dl}] : [],[d.sourceId,dl]);
  return <Card title="Calibrated DR4 BP/RP spectrum" className="span-12">
    <Gate st={d.datalink.MEAN_SPECTRUM_XP} label="mean BP/RP spectrum" absent="No mean BP/RP spectrum is available." onRetry={() => d.loadDatalink("MEAN_SPECTRUM_XP")}>
      {() => <Spectra products={products} field={ra!=null && dec!=null && colour!=null ? {ra,dec,colour} : undefined} />}
    </Gate>
  </Card>;
}

function OverlayPair({ ids }: { ids: string[] }) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<LoadState<DatalinkResult>[]>([]);
  const [first, second] = ids;
  useEffect(() => {
    const ctl = new AbortController();
    setLoaded([]);
    [first, second].forEach((id, i) => {
      const update = (value: LoadState<DatalinkResult>) => {
        if (!ctl.signal.aborted) setLoaded(old => { const next = old.slice(); next[i] = value; return next; });
      };
      datalink("MEAN_SPECTRUM_XP", id, ctl.signal).then(data => update({ state: "done", data }), e => update({ state: "error", error: e.message }));
    });
    return () => ctl.abort();
  }, [first, second, attempt]);
  const products = useMemo(() => loaded.flatMap((st, i) => st.state === "done" ? [{ id: [first, second][i], dl: st.data }] : []), [loaded, first, second]);
  return <>{ids.map((id, i) => {
    const st = loaded[i];
    if (!st) return <Loading key={id} label={`Loading spectrum for ${id}`} />;
    return st.state === "error" && <ErrorLine key={id} error={id + " · " + st.error} onRetry={() => setAttempt(a => a + 1)} />;
  })}{!!products.length && <Spectra products={products} />}</>;
}

export function XpOverlay({ ids }: { ids: string[] }) {
  const [pair, setPair] = useState(ids.slice(0, 2));
  const [show, setShow] = useState(false);
  return <Card title="Compare calibrated DR4 BP/RP spectra">
    <div className="controls">{pair.map((id, i) => <label key={i}>Source {i + 1} <select value={id} onChange={e => setPair(pair.map((v, j) => i === j ? e.target.value : v))}>
      {ids.map(option => <option key={option} disabled={option === pair[1 - i]}>{option}</option>)}</select></label>)}
      {!show && <button onClick={() => setShow(true)}>Overlay spectra</button>}</div>
    {show && <OverlayPair key={pair.join(",")} ids={pair} />}
  </Card>;
}
