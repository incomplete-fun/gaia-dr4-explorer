"use client";
import { useMemo } from "react";
import Link from "next/link";
import { fmt, num, type OrbitElements } from "@/lib/astro";
import { epochAstrometry } from "@/lib/products";
import type { SourceData } from "@/lib/client/useSourceData";
import { useCone } from "@/lib/client/useCone";
import { auditOrbit } from "@/lib/black-holes/orbit-audit";
import { Card, Gate } from "../ui";
export function OrbitAudit({ d, el }: { d: SourceData; el: OrbitElements }) {
  const gs = d.row("gaia_source"),
    cone = useCone(d, num(gs?.ra), num(gs?.dec), 0.25);
  const near = cone.rows.filter((r) => String(r.source_id) !== d.sourceId);
  const dl = d.dl("EPOCH_ASTROMETRY");
  const audit = useMemo(
    () => (dl ? auditOrbit(epochAstrometry(dl)?.obs ?? [], el) : null),
    [dl, el.period, el.e, el.tPeri],
  );
  return (
    <Card title="Sky-orbit reliability">
      <p>
        {cone.state === "done"
          ? near.length +
            " catalogued neighbours within 15 arcsec" +
            (near.length ? ", closest at " + fmt(near[0].sep_arcsec) + " arcsec." : ".")
          : (cone.error ?? "Checking nearby sources…")}{" "}
        <Link href={"/source/" + d.sourceId + "#field"}>Inspect sky field</Link>
      </p>
      {!d.datalink.EPOCH_ASTROMETRY && (
        <button onClick={() => d.loadDatalink("EPOCH_ASTROMETRY")}>Load sky visits for reliability checks</button>
      )}
      <Gate st={d.datalink.EPOCH_ASTROMETRY} label="Sky visits" onRetry={() => d.loadDatalink("EPOCH_ASTROMETRY")}>
        {() =>
          audit ? (
            <>
              <p>
                {audit.n} transits span {fmt(audit.coverage.cycles)} cycles. Largest gap{" "}
                {fmt(100 * audit.coverage.gap)}% of a cycle.
              </p>
              <p>
                Adding second and third scan-angle harmonics improves χ² by {fmt(audit.scanDelta)} with four extra
                coefficients.
              </p>
              <table className="data">
                <thead>
                  <tr>
                    <th>Trial period (days)</th>
                    <th>Δχ² relative to published period</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.trials.map((t, i) => (
                    <tr key={i}>
                      <td>{fmt(t.period)}</td>
                      <td>{fmt(t.chi - audit.trials[0].chi)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="note">
                Tests half, double and annual alias periods, holding eccentricity and periastron time fixed. Each
                transit uses the typical single-CCD error to allow for correlations.
              </p>
            </>
          ) : (
            <p>Insufficient independent transits or singular orbit fit.</p>
          )
        }
      </Gate>
    </Card>
  );
}
