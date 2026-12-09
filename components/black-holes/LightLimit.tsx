"use client";
import { useMemo } from "react";
import { spectralLimits } from "@/lib/black-holes/spectral-limit";
import type { DatalinkResult } from "@/lib/types";
import { fmt } from "@/lib/astro";
export function LightLimit({ dl }: { dl: DatalinkResult }) {
  const limits = useMemo(() => spectralLimits(dl), [dl]);
  if (!limits) return <p>A usable, unflagged mean RVS spectrum with pixel errors is required.</p>;
  return (
    <>
      <p>
        Faintest injected RVS continuum fraction recovered at ≥5σ at nine of ten tested velocity separations
        (±60–220 km/s).
      </p>
      <table className="data">
        <thead>
          <tr>
            <th>Injected absorption pattern</th>
            <th>Recovery threshold</th>
            <th>Strongest observed response</th>
          </tr>
        </thead>
        <tbody>
          {limits.map((r) => (
            <tr key={r.model}>
              <td>{r.model}</td>
              <td>
                {r.peak >= 5
                  ? "Inspect existing peak"
                  : r.limit === null
                    ? "Above tested range"
                    : fmt(100 * r.limit) + "%"}
              </td>
              <td>
                {fmt(r.peak)}σ at {r.velocity} km/s
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="note">
        Models use Gaussian calcium or hydrogen lines, with a 90 km/s split for the stellar pair. The fit removes
        the primary line profiles and continuum, and scales pixel errors by residual scatter. Thresholds apply to
        these templates in the coadded spectrum. Orbital smearing and a featureless or hydrogen-free companion can
        hide more light.
      </p>
    </>
  );
}
