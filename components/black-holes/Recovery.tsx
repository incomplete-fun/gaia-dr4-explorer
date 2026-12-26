"use client";
import { useState } from "react";
import { fmt, num } from "@/lib/astro";
import { rowsAsObjects, type Row, type DatalinkResult } from "@/lib/types";
import { epochRv } from "@/lib/products";
import { useTapResult } from "@/lib/client/useTapResult";
import { massCuts } from "@/lib/black-holes/search";
import { correctedBhConfidence, BH_ERRATA_URL } from "@/lib/black-holes/catalogue-errata";
import { injectVelocities } from "@/lib/black-holes/recovery";
import { levels } from "./Catalogue";
import { Product } from "./Product";
import { Card, Gate } from "../ui";

function Challenge({ rows }: { rows: Row[] }) {
  const [cuts, setCuts] = useState([5, 2, 5]),
    [revealed, setRevealed] = useState(false);
  const order = (id: unknown) => {
    let h = 2166136261;
    for (const c of String(id)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return h >>> 0;
  };
  const list = [...rows]
    .sort((a, b) => order(a.source_id) - order(b.source_id))
    .map((r) => {
      const cut = massCuts(r, cuts[0], cuts[1]);
      const reason =
        cut === 0
          ? "Companion mass"
          : cut === 1
            ? "Mass ratio"
            : (num(r.significance) ?? -Infinity) < cuts[2]
              ? "Orbit significance"
              : "Pass";
      return { r, reason };
    });
  return (
    <>
      <div className="controls">
        {["Mass above (M☉)", "Mass ratio above", "Minimum significance"].map((v, i) => (
          <label key={v}>
            {v}{" "}
            <input
              disabled={revealed}
              type="number"
              min="0"
              step="any"
              value={cuts[i]}
              onChange={(e) => setCuts(cuts.map((x, j) => (j === i ? Math.max(0, +e.target.value) : x)))}
            />
          </label>
        ))}
        <button onClick={() => setRevealed(!revealed)}>
          {revealed ? "Hide labels and try again" : "Reveal outcomes"}
        </button>
      </div>
      <p>
        {list.filter((x) => x.reason === "Pass").length} of {list.length} pass. Each row uses the first cut it
        misses. This benchmark uses published candidate fits, including dedicated follow-up solutions.
      </p>
      {revealed && (
        <p>
          {["1", "2", "3"]
            .map((level) => {
              const cls = list.filter((x) => String(correctedBhConfidence(x.r.source_id, x.r.confidence_level)) === level);
              return levels[level] + " " + cls.filter((x) => x.reason === "Pass").length + "/" + cls.length;
            })
            .join(" · ")}{" "}
          passed.
        </p>
      )}
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>Trial</th>
              <th>Result</th>
              {revealed && (
                <>
                  <th>Catalogue ID</th>
                  <th>Outcome</th>
                  <th>Published reason</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {list.map(({ r, reason }, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                <td>{reason}</td>
                {revealed && (
                  <>
                    <td>{String(r.gaia_black_hole_candidate_id)}</td>
                    <td>{levels[String(correctedBhConfidence(r.source_id, r.confidence_level))]}</td>
                    <td>{correctedBhConfidence(r.source_id, r.confidence_level) !== r.confidence_level ? (
                      <a href={BH_ERRATA_URL}>Large fitted eccentricity (ESA correction)</a>
                    ) : String(r.refute_reason ?? "—")}</td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
function Injection({ dl }: { dl: DatalinkResult }) {
  const [result, setResult] = useState<ReturnType<typeof injectVelocities>>(),
    rv = epochRv(dl);
  if (!rv) return <p>No measured velocity cadence available.</p>;
  return (
    <>
      <form
        className="controls"
        onChange={() => setResult(undefined)}
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          setResult(injectVelocities(rv, Number(f.get("period")), Number(f.get("mass")), Number(f.get("inc"))));
        }}
      >
        {[
          ["period", "Injected period (d)", 100, 2, 1500],
          ["mass", "Injected mass (M☉)", 5, 0.01, 100],
          ["inc", "Inclination (°)", 60, 0.1, 90],
        ].map(([k, l, v, min, max]) => (
          <label key={k}>
            {l} <input name={String(k)} type="number" step="any" required min={min} max={max} defaultValue={v} />
          </label>
        ))}
        <button>Inject and recover</button>
      </form>
      <p className="note">
        Eight seeded trials at the real visit times, with random orbital phase and Gaussian noise from each
        velocity error. Circular orbit, 1 M☉ visible star. Search 1.5–2,000 days; recovery requires a period within
        10% and a χ² improvement of 25.
      </p>
      {result === null && <p>Insufficient usable epochs for this experiment.</p>}
      {result && (
        <p>
          {result.results.filter((r) => r.recovered).length}/8 recovered at {result.n} visit times. Injected
          semi-amplitude {fmt(result.k)} km/s. Best periods (days) ·{" "}
          {result.results.map((r) => fmt(r.period, 4)).join(", ")}.
        </p>
      )}
    </>
  );
}
export function Recovery() {
  const { result, retry } = useTapResult("preset=black-holes"),
    [id, setId] = useState("6081751760764752640");
  return (
    <>
      <Card title="Blind recovery challenge">
        <Gate st={result} onRetry={retry} label="Benchmark sample">
          {(t) => <Challenge rows={rowsAsObjects(t)} />}
        </Gate>
      </Card>
      <Card title="Velocity injection and recovery">
        <label>
          Observation cadence{" "}
          <select value={id} onChange={(e) => setId(e.target.value)}>
            <option value="6081751760764752640">Gaia BH4</option>
            <option value="4254464831022874240">Gaia DR4 4254464831022874240</option>
          </select>
        </label>
        <Product key={id} id={id} type="EPOCH_PARAMETERS_RVS_SINGLE">
          {(dl) => <Injection dl={dl} />}
        </Product>
      </Card>
    </>
  );
}
