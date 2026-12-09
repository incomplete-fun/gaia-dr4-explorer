"use client";
import { fmt } from "@/lib/astro";
import { epochAstrometry, epochRv } from "@/lib/products";
import type { SourceData } from "@/lib/client/useSourceData";
import type { Row } from "@/lib/types";
import { useFitWorker } from "@/lib/client/useFitWorker";
import type { jointMass } from "@/lib/black-holes/joint";
import { Card } from "../ui";
export function JointMass({ d, row, m1, sigma }: { d: SourceData; row: Row; m1: number; sigma: number }) {
  const job = useFitWorker<{ light: number; fit: ReturnType<typeof jointMass> }[]>();
  const ad = d.dl("EPOCH_ASTROMETRY"),
    rd = d.dl("EPOCH_PARAMETERS_RVS_SINGLE");
  return (
    <Card title="Joint sky and velocity mass fit">
      <p>
        Fit one orbit to the along-scan transits and radial velocities. Compare a dark companion with a specified
        fraction of system G light.
      </p>
      <form
        className="controls"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const rv = epochRv(rd);
          if (rv)
            job.run(() => new Worker(new URL("../../lib/black-holes/joint.worker.ts", import.meta.url)), {
              row,
              obs: epochAstrometry(ad)?.obs ?? [],
              rv,
              m1: Number(f.get("primary")),
              error: Number(f.get("sigma")),
              light: Number(f.get("light")),
            });
        }}
      >
        <label>
          Primary mass prior (M☉)
          <input name="primary" type="number" min=".01" step="any" required defaultValue={m1} />
        </label>
        <label>
          Prior σ (M☉)
          <input name="sigma" type="number" min=".001" step="any" required defaultValue={sigma} />
        </label>
        <label>
          Alternative G light fraction
          <input name="light" type="number" min="0" max=".49" step=".01" required defaultValue=".15" />
        </label>
        <button disabled={!ad || !rd || !epochRv(rd) || job.running}>
          {job.running ? "Fitting…" : "Fit joint orbit"}
        </button>
      </form>
      {(!ad || !rd) && (
        <button
          onClick={() => {
            if (!ad) d.loadDatalink("EPOCH_ASTROMETRY");
            if (!rd) d.loadDatalink("EPOCH_PARAMETERS_RVS_SINGLE");
          }}
        >
          Load joint-fit measurements
        </button>
      )}
      {rd && !epochRv(rd) && <p>No usable velocity series.</p>}
      {job.error && <p role="alert">{job.error}</p>}
      {job.result?.map(({ light, fit }) => (
        <p key={light}>
          {fmt(light * 100)}% light ·{" "}
          {fit ? (
            <>
              {fmt(fit.mass)} M☉ (
              {fit.lower !== null
                ? fmt(fit.lower) + "–" + fmt(fit.upper) + " M☉, local 1σ"
                : "interval unresolved"}
              ), inclination {fmt(fit.inc)}°, parallax {fmt(fit.parallax)} mas, period {fmt(fit.period)} d, reduced
              χ² {fmt(fit.chi)}. {fit.nSky} sky transits and {fit.nRV} velocities.{" "}
              {fit.converged ? "" : "Local fit did not converge."}
            </>
          ) : (
            "Insufficient epochs or unconstrained initial sky orbit."
          )}
        </p>
      ))}
      <p className="note">
        Fits period, phase, eccentricity, orientation, distance, masses, sky position, proper motion and systemic
        velocity around the catalogue orbit. The Gaussian primary-mass prior is editable. Formal local intervals
        include parameter covariance and inflate for excess scatter.
      </p>
    </Card>
  );
}
