"use client";
import { useEffect, useState } from "react";
import { fmt, num } from "@/lib/astro";
import { datalink, tapQuery } from "@/lib/client/api";
import { useFitWorker } from "@/lib/client/useFitWorker";
import { epochAstrometry, epochPhotometry, type AstroObs } from "@/lib/products";
import { rowsAsObjects, type Row } from "@/lib/types";
import type { fitLens, FluxPoint } from "@/lib/black-holes/lens-fit";
import { importedFlux, type SurveyCurve } from "@/lib/black-holes/lens-photometry";
import Plot from "../Plot";

type Data = { sky: AstroObs[]; photo: FluxPoint[]; ra: number; dec: number; warning: string };
export function BinaryLens({ event }: { event: Row }) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Compare one lens with a binary lens</summary>
      {open && <LensInputs event={event} />}
    </details>
  );
}
function LensInputs({ event }: { event: Row }) {
  const id = String(event.source_id),
    [data, setData] = useState<Data>(),
    [issue, setIssue] = useState(""),
    [attempt, setAttempt] = useState(0);
  const [curves, setCurves] = useState<SurveyCurve[]>(),
    [oid, setOid] = useState(""),
    [busy, setBusy] = useState(false),
    [surveyIssue, setSurveyIssue] = useState("");
  const [uploaded, setUploaded] = useState<FluxPoint[]>([]),
    [uploadIssue, setUploadIssue] = useState(""),
    [revision, setRevision] = useState(0);
  useEffect(() => {
    const ctl = new AbortController();
    (async () => {
      const [phot, astro] = await Promise.allSettled([
        datalink("EPOCH_PHOTOMETRY", id, ctl.signal),
        datalink("EPOCH_ASTROMETRY", id, ctl.signal),
      ]);
      if (ctl.signal.aborted) return;
      const g = phot.status === "fulfilled" ? epochPhotometry(phot.value)?.G : null,
        sky = astro.status === "fulfilled" ? epochAstrometry(astro.value) : null;
      const photo =
        g?.t.flatMap((t, i) => {
          const error = g.fluxErr[i];
          return !g.rejected[i] && Number.isFinite(g.flux[i]) && error !== null && error > 0
            ? [{ t, flux: g.flux[i], error, band: "Gaia G" }]
            : [];
        }) ?? [];
      let ra = sky?.ra0 ?? null,
        dec = sky?.dec0 ?? null;
      if (ra === null || dec === null) {
        const table = await tapQuery({ preset: "table", table: "gaia_source", id }, ctl.signal);
        const row = rowsAsObjects(table)[0];
        ra = num(row?.ra);
        dec = num(row?.dec);
      }
      if (ra === null || dec === null) throw Error("The archive supplied no sky position for annual parallax.");
      const warning = [
        phot.status === "rejected" ? "Gaia photometry request failed." : "",
        astro.status === "rejected" ? "Gaia astrometry request failed." : "",
      ]
        .filter(Boolean)
        .join(" ");
      if (!ctl.signal.aborted) setData({ photo, sky: sky?.obs ?? [], ra, dec, warning });
    })().catch((e) => {
      if (!ctl.signal.aborted) setIssue(e.message);
    });
    return () => ctl.abort();
  }, [id, attempt]);
  async function survey() {
    if (!data) return;
    setBusy(true);
    setSurveyIssue("");
    try {
      const t = num(event.paczynski2_tmax) ?? num(event.paczynski0_tmax),
        te = num(event.paczynski2_te) ?? num(event.paczynski0_te);
      if (t === null || !te || te <= 0) throw Error("Missing event time or timescale.");
      const peak = t + 55197,
        span = Math.min(1500, 3 * te);
      const start = Math.round(peak - span),
        end = Math.max(start + 1, Math.round(peak + span));
      const query = new URLSearchParams({
        ra: String(data.ra),
        dec: String(data.dec),
        start: String(start),
        end: String(end),
      });
      const res = await fetch("/api/lens-photometry?" + query),
        body = await res.json();
      if (!res.ok) throw Error(body.error ?? "ZTF request failed.");
      setCurves(body.curves);
    } catch (e) {
      setSurveyIssue((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function retry() {
    setData(undefined);
    setIssue("");
    setAttempt((a) => a + 1);
  }
  if (issue)
    return (
      <p role="alert">
        {issue} <button onClick={retry}>Retry lens inputs</button>
      </p>
    );
  if (!data) return <p role="status">Loading Gaia event measurements…</p>;
  const chosen = curves?.find((c) => c.oid === oid);
  return (
    <>
      <p>
        {data.photo.length} accepted Gaia G measurements. The joint fit uses one sky position per usable Gaia
        transit. Each additional light curve has its own source and blend flux.
      </p>
      {data.warning && (
        <p role="alert">
          {data.warning} <button onClick={retry}>Retry lens inputs</button>
        </p>
      )}
      <button disabled={busy} onClick={survey}>
        {busy ? "Searching IRSA…" : "Find ZTF r photometry"}
      </button>
      {surveyIssue && <p role="alert">{surveyIssue}</p>}
      {curves &&
        (curves.length ? (
          <label>
            {" "}
            ZTF object within 1″{" "}
            <select value={oid} onChange={(e) => setOid(e.target.value)}>
              <option value="">Select an object</option>
              {curves.map((c) => (
                <option key={c.oid} value={c.oid}>
                  {c.oid} · {c.distance.toFixed(2)}″ · {c.points.length} epochs
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p>No quality-selected ZTF r epochs matched this event window within 1″.</p>
        ))}
      <p className="note">
        The IRSA search covers three event timescales either side of peak, up to 1,500 days each way. Check the
        object separation before combining observations. ZTF HJD is converted approximately to Gaia time.
      </p>
      <label>
        Import ground photometry{" "}
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try {
              if (f.size > 4_000_000) throw Error("File exceeds 4 MB.");
              const points = importedFlux(await f.text());
              setUploaded(points);
              setRevision((v) => v + 1);
              setUploadIssue("");
            } catch (err) {
              setUploadIssue((err as Error).message);
            }
            e.target.value = "";
          }}
        />
      </label>
      <p className="note">
        CSV header <code>bjd_tcb,flux,error,band</code>. Use a separate band label for each instrument and
        passband. At least four points per light curve and twelve overall are required.
      </p>
      {uploadIssue && <p role="alert">{uploadIssue}</p>}
      {uploaded.length > 0 && (
        <p>
          {uploaded.length} uploaded epochs.{" "}
          <button
            onClick={() => {
              setUploaded([]);
              setRevision((v) => v + 1);
            }}
          >
            Clear photometry file
          </button>
        </p>
      )}
      <LensComparison
        key={oid + "-" + revision}
        event={event}
        data={data}
        extra={[...(chosen?.points ?? []), ...uploaded]}
      />
    </>
  );
}
function LensComparison({ event, data, extra }: { event: Row; data: Data; extra: FluxPoint[] }) {
  const fit = useFitWorker<ReturnType<typeof fitLens>>(),
    r = fit.result;
  const [band, setBand] = useState("Gaia G"),
    bands = r ? [...new Set(r.curve.map((p) => p.band))] : [],
    shown = bands.includes(band) ? band : bands[0];
  const points = r?.curve.filter((p) => p.band === shown).sort((a, b) => a.t - b.t);
  return (
    <>
      <button
        disabled={fit.running || data.photo.length + extra.length < 12}
        onClick={() =>
          fit.run(() => new Worker(new URL("../../lib/black-holes/lens.worker.ts", import.meta.url)), {
            event,
            ra: data.ra,
            dec: data.dec,
            sky: data.sky,
            photo: [...data.photo, ...extra],
          })
        }
      >
        {fit.running ? "Fitting lens models…" : "Fit single and binary lenses"}
      </button>
      {fit.error && <p role="alert">{fit.error}</p>}
      {r === null && <p>These measurements did not yield a usable comparison.</p>}
      {r && (
        <>
          <p>
            {r.n} flux measurements and {r.nSky} astrometric transits. Single-lens χ² {fmt(r.one, 5)}, binary-lens
            χ² {fmt(r.two, 5)}. ΔBIC (single minus binary) <strong>{fmt(r.deltaBIC, 4)}</strong>. Positive values
            favour the binary.{" "}
            {r.converged ? "Local binary fit converged." : "The local binary fit reached its numerical limit."}
          </p>
          <p>
            Best sampled mass ratio {fmt(r.q)}, projected separation {fmt(r.separation)} Einstein radii, parallax
            amplitude {fmt(r.pi)}
            {r.theta !== null && ", angular Einstein radius " + fmt(r.theta) + " mas"}.{" "}
            {r.blend !== null &&
              "Blended light accounts for " +
                fmt(100 * r.blend) +
                "% of the fitted Gaia G baseline. Its origin is unresolved."}
          </p>
          {r.masses ? (
            <p>
              Component masses, approximate 68% ranges across competitive fits:{" "}
              {r.masses.map((m) => m.map((v) => fmt(v)).join("–")).join(" and ")} M☉. Independent lens-light
              constraints are needed to identify two black holes.
            </p>
          ) : (
            <p>
              Component masses are unconstrained. Reporting ranges requires ΔBIC above 10, converged fits, and
              measurements of both angular radius and parallax above 3σ in every competitive solution.
            </p>
          )}
          {points && (
            <>
              <label>
                Displayed light curve{" "}
                <select value={shown} onChange={(e) => setBand(e.target.value)}>
                  {bands.map((b) => (
                    <option key={b}>{b}</option>
                  ))}
                </select>
              </label>
              <Plot
                data={[
                  {
                    x: points.map((p) => p.t),
                    y: points.map((p) => p.flux),
                    mode: "markers",
                    name: "Measured flux",
                  },
                  ...(["single", "model"] as const).map((k, i) => ({
                    x: points.map((p) => p.t),
                    y: points.map((p) => p[k]),
                    mode: "markers",
                    name: i ? "Binary prediction" : "Single prediction",
                    marker: { symbol: i ? "cross" : "x" },
                  })),
                ]}
                layout={{
                  xaxis: { title: { text: "Gaia time (days)" } },
                  yaxis: { title: { text: "Flux (" + shown + ")" } },
                }}
              />
            </>
          )}
        </>
      )}
      <p className="note">
        This search tests static point lenses and point sources, with a geocentric annual-parallax approximation
        and a co-located blend. Finite-source effects, moving lenses and alternative local solutions can change the
        inferred masses. The fitted baseline blend can contain unrelated stars.{" "}
        <a href="https://academic.oup.com/mnras/article/513/4/5088/6582992">
          Astrometric binary microlensing models
        </a>
      </p>
    </>
  );
}
