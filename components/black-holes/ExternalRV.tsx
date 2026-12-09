"use client";
import { useState } from "react";
import { fmt, rvModel } from "@/lib/astro";
import {
  groundRVs,
  bh1Release,
  bh1Source,
  readGroundCSV,
  externalFit,
  assessment,
  assessmentPaper,
  rvPaper,
  type GroundRV,
} from "@/lib/black-holes/followup";
import type { Row } from "@/lib/types";
import { Card } from "../ui";
import Plot from "../Plot";
export function ExternalRV({ id, row }: { id: string; row: Row }) {
  const [extra, setExtra] = useState<GroundRV[]>([]),
    [error, setError] = useState("");
  const published = groundRVs(id).map((p) =>
    row.special_solution_flag !== true && p.use === "Used in dedicated Gaia fit"
      ? { ...p, use: "Separate catalogue fit" }
      : p,
  );
  const points = [...published, ...extra],
    fit = externalFit(points, row);
  const phase = (t: number) => (fit ? ((((t - fit.el.tPeri) / fit.el.period) % 1) + 1) % 1 : 0);
  const cycle = Array.from({ length: 201 }, (_, i) => i / 200);
  return (
    <Card title="Independent radial velocities">
      <p>
        {assessment(id) ?? "No published reassessment in this sample."}{" "}
        <a href={assessmentPaper}>Orbit assessment</a>
      </p>
      <p>
        {groundRVs(id).length} ground-based measurements in{" "}
        {id === bh1Source ? (
          <a href={bh1Release}>the Gaia BH1 precision-RV release</a>
        ) : (
          <a href={rvPaper}>Gaia verification Table 2</a>
        )}
        . Heliocentric dates are approximate on the Gaia barycentric time scale.
      </p>
      <label>
        Load additional RVs{" "}
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try {
              setExtra(readGroundCSV(await f.text()));
              setError("");
            } catch (err) {
              setError((err as Error).message);
            }
          }}
        />
      </label>
      <p className="note">
        CSV header <code>bjd_tcb,rv_kms,error_kms,instrument,use</code>. Enter held-out, in-fit or unknown in the
        use column.
      </p>
      {error && <p role="alert">{error}</p>}
      {fit && (
        <>
          <Plot
            data={[
              {
                x: cycle,
                y: cycle.map((p) => rvModel(fit.el.tPeri + p * fit.el.period, fit.el, fit.k, fit.offset)),
                mode: "lines",
                name: "Catalogue prediction",
              },
              ...[...new Set(points.map((p) => p.instrument + " · " + p.use))].map((label) => {
                const group = points.filter((p) => p.instrument + " · " + p.use === label);
                return {
                  x: group.map((p) => phase(p.time)),
                  y: group.map((p) => p.rv),
                  error_y: { type: "data", array: group.map((p) => p.error) },
                  mode: "markers",
                  name: label,
                };
              }),
            ]}
            layout={{ xaxis: { title: { text: "Orbital phase" } }, yaxis: { title: { text: "Velocity (km/s)" } } }}
          />
          <p>
            Velocity zero point {fmt(fit.offset)} km/s ({fit.fitted ? "fitted to these epochs" : "published"}).
            Sky-only fits allow the two possible nodes. Instrument offsets may contribute scatter.
          </p>
        </>
      )}
      {!!points.length && !fit && (
        <p>
          A prediction needs a usable orbit and an independent calibration for any unknown velocity zero point or
          node.
        </p>
      )}
      {!!points.length && (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                {["Instrument", "Epoch (Gaia days)", "RV ± error (km/s)", "Residual (km/s)", "Fit provenance"].map(
                  (s) => (
                    <th key={s}>{s}</th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {points.map((p, i) => (
                <tr key={i}>
                  <td>{p.instrument}</td>
                  <td>{fmt(p.time, 9)}</td>
                  <td>
                    {fmt(p.rv)} ± {fmt(p.error)}
                  </td>
                  <td>{fmt(fit?.residual[i])}</td>
                  <td>{p.use}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
