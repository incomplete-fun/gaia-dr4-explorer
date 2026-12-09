"use client";
import { useState } from "react";
import type { SourceData } from "@/lib/client/useSourceData";
import { useFitWorker } from "@/lib/client/useFitWorker";
import { bh1Release, bh1Source, groundRVs, readGroundCSV, type GroundRV } from "@/lib/black-holes/followup";
import { fmt, num, jyearToGaiaTime } from "@/lib/astro";
import { epochRv } from "@/lib/products";
import type { Row } from "@/lib/types";
import { skyOrbit } from "@/lib/black-holes/velocity";
import type { testTriples } from "@/lib/black-holes/triple-search";
import { Card } from "../ui";

export function Triple({ d, row, m1, mass }: { d: SourceData; row: Row; m1: number; mass: number }) {
  const job = useFitWorker<ReturnType<typeof testTriples>>(),
    [extra, setExtra] = useState<GroundRV[]>([]),
    [error, setError] = useState("");
  const p = num(row.period),
    dt = num(row.t_periastron),
    e = num(row.eccentricity),
    sky = skyOrbit(row),
    k = num(row.semi_amplitude_primary) ?? sky?.k,
    w = num(row.arg_periastron) ?? sky?.el.omegaDeg;
  if (!p || e === null || dt === null || !k || w == null) return null;
  const rv = epochRv(d.dl("EPOCH_PARAMETERS_RVS_SINGLE")),
    ground = groundRVs(d.sourceId);
  const points = [
    ...ground,
    ...extra,
    ...(rv?.t.flatMap((t, i) =>
      !rv.outlier[i] && rv.err[i] > 0
        ? [{ time: t, rv: rv.rv[i], error: rv.err[i], instrument: "Gaia RVS", use: "Gaia" }]
        : [],
    ) ?? []),
  ];
  const gs = d.row("gaia_source"),
    ra = num(gs?.ra ?? row.ra),
    dec = num(gs?.dec ?? row.dec);
  const result = job.result;
  return (
    <Card title="Search for an inner black-hole pair">
      <p>
        A visible star measures the total hidden mass. Compare a two-body orbit with stable three-body
        configurations at the actual observation times.
      </p>
      <p>
        {points.length} usable velocities.{" "}
        {d.sourceId === bh1Source && (
          <>
            Includes 115 published ground velocities, 40 from ESPRESSO. <a href={bh1Release}>Measurement table</a>
            .{" "}
          </>
        )}{" "}
        <label>
          Add precision RVs{" "}
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={async (ev) => {
              const f = ev.target.files?.[0];
              if (f)
                try {
                  setExtra(readGroundCSV(await f.text()));
                  setError("");
                } catch (e) {
                  setError((e as Error).message);
                }
            }}
          />
        </label>
      </p>
      <p className="note">
        CSV columns <code>bjd_tcb,rv_kms,error_kms,instrument,use</code>. Compare velocities on a common
        barycentric scale.
      </p>
      <form
        className="controls"
        onSubmit={(ev) => {
          ev.preventDefault();
          const f = new FormData(ev.currentTarget);
          const sites = [
              [28.76, -17.89],
              [-24.63, -70.4],
              [19.83, -155.47],
            ],
            site = sites[Number(f.get("site"))];
          job.run(() => new Worker(new URL("../../lib/black-holes/triple.worker.ts", import.meta.url)), {
            points,
            outer: { period: p, e, tPeri: jyearToGaiaTime(2017.5) + dt, omegaDeg: w, k },
            primary: Number(f.get("m1")),
            total: Number(f.get("mass")),
            inner: Number(f.get("inner")),
            site:
              ra === null || dec === null ? null : { ra, dec, lat: site[0], lon: site[1], start: f.get("start") },
          });
        }}
      >
        <label>
          Visible mass (M☉)
          <input required type="number" step="any" min=".05" name="m1" defaultValue={m1} />
        </label>
        <label>
          Total hidden mass (M☉)
          <input
            required
            type="number"
            step="any"
            min=".1"
            name="mass"
            defaultValue={Number((mass * 1.1).toPrecision(4))}
          />
        </label>
        <label>
          Trial inner period (days)
          <input
            required
            type="number"
            step="any"
            min=".001"
            name="inner"
            defaultValue={Number(Math.max(0.001, p * 0.025).toPrecision(3))}
          />
        </label>
        <label>
          Observatory
          <select name="site">
            <option value="0">La Palma</option>
            <option value="1">Paranal</option>
            <option value="2">Maunakea</option>
          </select>
        </label>
        <label>
          First observing date
          <input type="date" required name="start" defaultValue={new Date().toISOString().slice(0, 10)} />
        </label>
        <button disabled={job.running || points.length < 10}>
          {job.running ? "Integrating orbits…" : "Test hidden pair"}
        </button>
      </form>
      {(error || job.error) && <p role="alert">{error || job.error}</p>}
      {points.length < 10 && (
        <p>At least ten usable velocities are needed. Import observations or load the epoch velocity series.</p>
      )}
      {result === null && <p>Insufficient independent epochs or an unconstrained outer fit.</p>}
      {result && (
        <>
          <p>
            {result.train} training and {result.test} held-out visits. Uploaded holdouts are reserved. Other
            well-sampled instruments reserve their latest quarter.
            {result.excluded > 0 &&
              " " +
                result.excluded +
                " held-out measurements lack a calibration epoch from the same instrument."}{" "}
            {result.converged ? "" : "Outer fit has not converged."}
          </p>
          <table className="data">
            <thead>
              <tr>
                <th>Inner period (d)</th>
                <th>Mass ratio</th>
                <th>Detectable / tested configurations</th>
              </tr>
            </thead>
            <tbody>
              {result.cells.map((c) => (
                <tr key={c.period + "-" + c.q}>
                  <td>{fmt(c.period)}</td>
                  <td>{c.q}</td>
                  <td>
                    {c.tried ? c.detectable + " / " + c.tried : "Outside stability, mass or integration limits"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!result.best && (
            <p>
              No viable inner configurations in this grid. Each integration allows up to 250,000 steps across the
              observations. Try another inner period or total mass.
            </p>
          )}
          {result.best && (
            <p>
              Best training model has inner period {fmt(result.best.inner.period)} d and mass ratio{" "}
              {result.best.inner.q}. Improvement in χ² is {fmt(result.best.training)} on training visits and{" "}
              {fmt(result.best.heldOut)} on held-out visits. Integration step check{" "}
              {fmt(result.integrationError === null ? null : 1000 * result.integrationError)} m/s.
            </p>
          )}
          {!!result.nights.length && (
            <>
              <h3>Discriminating observations</h3>
              <p>Predicted velocities use the {result.reference} calibration.</p>
              {result.nights.map((n) => (
                <p key={n.time}>
                  {new Date(n.time).toISOString().slice(0, 16)} UTC · predicted separation {fmt(n.delta * 1000)}{" "}
                  m/s · single-visit error below {fmt((n.delta * 1000) / 3)} m/s for a nominal 3σ distinction.
                </p>
              ))}
            </>
          )}
        </>
      )}
      <p className="note">
        Newtonian integrations start with a circular inner orbit, four phases, two mutual inclinations and aligned
        nodes. The Mardling–Aarseth criterion screens unstable hierarchies. Each trial allows a local outer-orbit
        refit and instrument offsets. Detectability requires a projected signal Δχ² ≥25. Dates assume the best
        training configuration and known instrument calibration. Stellar companions and activity also produce
        residuals. <a href="https://arxiv.org/abs/2312.05313">Gaia BH1 precision-RV study</a>
      </p>
    </Card>
  );
}
