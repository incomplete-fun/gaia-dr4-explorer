"use client";
import Link from "next/link";
import { fmt } from "@/lib/astro";
import { epochRv } from "@/lib/products";
import { skyOrbit, compareVelocity } from "@/lib/black-holes/velocity";
import { rowsAsObjects, type Row, type DatalinkResult } from "@/lib/types";
import { useTapResult } from "@/lib/client/useTapResult";
import { Product } from "./Product";
import Plot from "../Plot";
import { Card, Gate } from "../ui";

export function VelocityChart({ row, dl }: { row: Row; dl: DatalinkResult }) {
  const o = skyOrbit(row),
    rv = epochRv(dl),
    fit = o && rv && compareVelocity(o, rv);
  if (!o || !fit) return <p>Comparison requires a sky orbit and four usable velocities with uncertainties.</p>;
  const x = Array.from({ length: 151 }, (_, i) => i / 150),
    times = x.map((f) => o.el.tPeri + f * o.el.period);
  return (
    <>
      <p>
        {o.joint
          ? "The published joint orbit already used velocities. This checks consistency."
          : "The sky-only orbit predicts velocity under the dark-companion assumption. Both ambiguous sky nodes were tested."}
      </p>
      <Plot
        data={[
          {
            x: fit.points.map((p) => fit.phase(p.t)),
            y: fit.points.map((p) => p.v),
            error_y: { type: "data", array: fit.points.map((p) => p.err) },
            mode: "markers",
            name: "Measured RV",
          },
          { x, y: times.map(fit.skyCurve), mode: "lines", name: "Sky prediction" },
          { x, y: times.map(fit.freeCurve), mode: "lines", name: "Free RV amplitude and phase" },
        ]}
        layout={{ xaxis: { title: { text: "Orbital phase" } }, yaxis: { title: { text: "Velocity (km/s)" } } }}
      />
      <p>
        Predicted semi-amplitude {fmt(o.k, 4)} km/s · measured {fmt(fit.amplitude, 4)} km/s · residual RMS{" "}
        {fmt(fit.rms, 4)} km/s across {fit.points.length} visits. RV maximum occurs {fmt(fit.peakOffset, 3)} cycles
        from the sky prediction. Both fits use the catalogue period and eccentricity. The predicted curve has a
        fitted velocity zero point.
      </p>
    </>
  );
}
export function VelocityExamples() {
  const { result, retry } = useTapResult("preset=black-holes");
  return (
    <Gate st={result} onRetry={retry} label="Benchmark systems">
      {(t) => (
        <div className="grid">
          {["6081751760764752640", "4254464831022874240"].map((id, i) => {
            const row = rowsAsObjects(t).find((r) => r.source_id === id);
            return (
              row && (
                <Card key={id} className="span-6" title={i ? "An orbit contradicted by velocities" : "Gaia BH4"}>
                  <Link href={"/source/" + id + "#binary"}>{id}</Link>
                  <Product id={id} type="EPOCH_PARAMETERS_RVS_SINGLE">
                    {(dl) => <VelocityChart row={row} dl={dl} />}
                  </Product>
                </Card>
              )
            );
          })}
        </div>
      )}
    </Gate>
  );
}
