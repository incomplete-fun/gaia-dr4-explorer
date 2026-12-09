"use client";
import { useState } from "react";
import results from "@/lib/black-holes/rank-results.json";
import { benchmark } from "@/lib/black-holes/ranking";
export const rankById = new Map(results.ranked.map((r) => [r.id, r]));
export function Ranking() {
  const [budget, setBudget] = useState(10);
  const byScore = benchmark(results.ranked, budget, "score"),
    byMass = benchmark(results.ranked, budget, "lower");
  return (
    <details className="card">
      <summary>Follow-up ranking and blind recovery results</summary>
      <p>
        Each standard DR4 orbit earns one point for each of five checks: lower companion mass above 5 M☉, above
        twice the primary mass, significance ≥10, period error ≤10%, and clear mass and orbit flags. Missing mass
        solutions remain unranked. Sources with several compatible orbits use the one with the most checks passed,
        breaking ties by lower companion mass. Both rankings use that orbit.
      </p>
      <label>
        Follow-up budget{" "}
        <select value={budget} onChange={(e) => setBudget(Number(e.target.value))}>
          {[5, 10, 20, 30].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>{" "}
        sources
      </label>
      <p>
        Standard NSS measurements determine the order before revealing the Gaia confidence labels.{" "}
        {byScore.scorable} of {byScore.total} high-confidence or refuted systems have scoreable inputs. Uncertain
        objects have no evaluation label.
      </p>
      <table className="data">
        <thead>
          <tr>
            <th>Ranking</th>
            <th>High-confidence recovered</th>
            <th>Refuted promoted</th>
          </tr>
        </thead>
        <tbody>
          {[
            ["Five checks", byScore],
            ["Lower mass alone", byMass],
          ].map(
            ([label, r]) =>
              typeof r === "object" && (
                <tr key={String(label)}>
                  <td>{String(label)}</td>
                  <td>{r.solid}</td>
                  <td>{r.refuted}</td>
                </tr>
              ),
          )}
        </tbody>
      </table>
      <p>
        Synthetic circular companions at the seven single-lined leads’ real visit times, with measured errors,
        random phase and isotropic inclination. The search estimates the period, velocity amplitude and their
        errors before applying the same checks. Each simulated primary is 1 M☉ and has clear flags.
      </p>
      <table className="data">
        <thead>
          <tr>
            {["Period (d)", "Injected mass (M☉)", "Trials", "Period within 10%", "All five checks"].map((s) => (
              <th key={s}>{s}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {results.injections.map((r) => (
            <tr key={r.period + "-" + r.mass}>
              <td>{r.period}</td>
              <td>{r.mass}</td>
              <td>{r.trials}</td>
              <td>{r.recovered}</td>
              <td>{r.promoted}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="note">
        The published benchmark is preselected. A population-wide black-hole probability would require a
        representative labelled sample.
      </p>
    </details>
  );
}
