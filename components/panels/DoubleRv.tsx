"use client";

import { useMemo } from "react";
import { gaiaTimeToJyear, rvModel } from "@/lib/astro";
import { useAnalysisValue } from "@/lib/client/analysisView";
import type { SourceData } from "@/lib/client/useSourceData";
import { doubleEpochRv } from "@/lib/products";
import Plot, { palette } from "../Plot";
import { Card, ErrorLine, Loading, ProductNotice, Toggle } from "../ui";
import type { RvOrbit } from "./Spectroscopy";

const product = "EPOCH_PARAMETERS_RVS_DOUBLE";

export default function DoubleRv({ d, orbit }: { d: SourceData; orbit: RvOrbit | null }) {
  const st = d.datalink[product];
  const dl = d.dl(product);
  const points = useMemo(() => doubleEpochRv(dl), [dl]);
  const retry = () => d.loadDatalink(product);
  const [view, setView] = useAnalysisValue("doubleRvView", orbit ? "phase" : "time", orbit ? ["phase", "time"] : ["time"]);
  const [hide, setHide] = useAnalysisValue("doubleRvHideFlagged", "0", ["0", "1"]);
  const phase = view === "phase" && orbit;
  const x = (t: number) => phase ? (((t - phase.el.tPeri) / phase.el.period) % 1 + 1) % 1 : gaiaTimeToJyear(t);
  const paletteColors = palette();
  const traces: Record<string, unknown>[] = [];
  const residuals = !!orbit && points.some((p) => p.ordered && (hide !== "1" || !p.flagged));
  const times = points.map((p) => p.time);
  const start = phase || !times.length ? orbit?.el.tPeri ?? 0 : Math.min(...times);
  const end = phase || !times.length ? start + (orbit?.el.period ?? 0) : Math.max(...times);
  for (const component of ["primary", "secondary"] as const) {
    const color = component === "primary" ? paletteColors.s[0] : paletteColors.s[2];
    const amplitude = component === "primary" ? orbit?.K : orbit?.K2;
    const model = orbit && amplitude != null
      ? (t: number) => rvModel(t, orbit.el, component === "primary" ? amplitude : -amplitude, orbit.gamma)
      : null;
    if (model) {
      const grid = Array.from({ length: 501 }, (_, i) => start + (end - start) * i / 500);
      traces.push({ type: "scatter", mode: "lines", name: `${component} orbit`, line: { color },
        x: phase ? grid.map((_, i) => i / 500) : grid.map(x), y: grid.map(model) });
    }
    for (const groupType of ["assigned", "unassigned"] as const) {
      const ordered = groupType === "assigned";
      for (const flagged of [false, true]) {
        if (flagged && hide === "1") continue;
        const group = points.filter((p) => p.component === component && p.flagged === flagged && p.ordered === ordered);
        if (!group.length) continue;
        const marker = { color, size: 8, symbol: flagged ? "x" : !ordered ? "circle-open" : component === "primary" ? "circle" : "diamond", opacity: flagged ? 0.55 : 1 };
        const trace = { type: "scatter", mode: "markers", marker, name: `${component}${ordered ? "" : " (unassigned)"}${flagged ? " (flagged)" : ""}`, legendgroup: `${component}-${groupType}-${flagged}` };
        traces.push({ ...trace, x: group.map((p) => x(p.time)), y: group.map((p) => p.rv),
          error_y: { type: "data", array: group.map((p) => p.error) } });
        if (model && ordered) traces.push({ ...trace, showlegend: false, yaxis: "y2",
          x: group.map((p) => x(p.time)), y: group.map((p) => p.rv - model(p.time)),
          error_y: { type: "data", array: group.map((p) => p.error) } });
      }
    }
  }
  return <Card title="Double-lined radial velocities" hint="Primary and secondary velocities measured in individual RVS transits. Bars show the published uncertainties. Crosses mark measurements flagged by Gaia.">
    {st?.state === "loading" && <Loading label="Loading double-lined transits" />}
    {st?.state === "error" && <ErrorLine error={st.error} onRetry={retry} />}
    {dl && <ProductNotice data={dl} onRetry={retry} />}
    {(!st || st.state === "idle") && <button onClick={retry}>Load double-lined transits</button>}
    {st?.state === "done" && !points.length && <p>No component velocities were returned for this source.</p>}
    {traces.length > 0 && <>
      <div className="controls">
        {orbit && <Toggle options={[["phase", "Orbital phase"], ["time", "Time series"]]} value={view} onChange={setView} />}
        {points.some((p) => p.flagged) && <label><input type="checkbox" checked={hide === "1"} onChange={(e) => setHide(e.target.checked ? "1" : "0")} /> Hide flagged components</label>}
      </div>
      <Plot data={traces} height={residuals ? 480 : 350} layout={{
        xaxis: { title: { text: phase ? "Orbital phase from periastron" : "Epoch (Julian year)" }, anchor: residuals ? "y2" : "y" },
        yaxis: { title: { text: "Radial velocity (km/s)" }, domain: residuals ? [0.36, 1] : [0, 1] },
        ...(residuals ? { yaxis2: { title: { text: "O − C (km/s)" }, domain: [0, 0.27], zeroline: true, anchor: "x" } } : {}),
      }} />
    </>}
    {!traces.length && points.length > 0 && <p>All component measurements are flagged. <button onClick={() => setHide("0")}>Show flagged components</button></p>}
    {orbit && <p className="note">Keplerian curves from {orbit.source}.{residuals && " Residuals use the NSS component assignment and show measured minus model velocity."}</p>}
    {points.some((p) => !p.ordered) && <p className="note">Some transits have no NSS component assignment. Their labels can switch between epochs. Residuals use only assigned components.</p>}
  </Card>;
}
