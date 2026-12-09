"use client";
import { useState } from "react";
import { fmt } from "@/lib/astro";
import { epochAstrometry } from "@/lib/products";
import { skyOrbit } from "@/lib/black-holes/velocity";
import { stressOrbit } from "@/lib/black-holes/stress";
import type { DatalinkResult, Row } from "@/lib/types";
import Plot from "../Plot";
export function Stress({ row, dl, m1 }: { row: Row; dl: DatalinkResult; m1: number }) {
  const [mode, setMode] = useState<"visit" | "season">("visit"),
    [result, setResult] = useState<ReturnType<typeof stressOrbit>>(),
    [mass, setMass] = useState(String(m1));
  const orbit = skyOrbit(row);
  if (!orbit) return null;
  return (
    <>
      <form
        className="controls"
        onSubmit={(e) => {
          e.preventDefault();
          setResult(stressOrbit(epochAstrometry(dl)?.obs ?? [], orbit.el, Number(mass), mode));
        }}
      >
        <label>
          Omit one{" "}
          <select
            value={mode}
            onChange={(e) => {
              setMode(e.target.value as typeof mode);
              setResult(undefined);
            }}
          >
            <option value="visit">Transit</option>
            <option value="season">Half-year season</option>
          </select>
        </label>
        <label>
          Assumed visible-star mass (M☉){" "}
          <input
            required
            type="number"
            min="0.01"
            step="any"
            value={mass}
            onChange={(e) => {
              setMass(e.target.value);
              setResult(undefined);
            }}
          />
        </label>
        <button>Run orbit stress test</button>
      </form>
      <p className="note">
        Search ±15% around the catalogue period, then refine each local minimum. At every period, refit position,
        proper motion, parallax and four sky-orbit coefficients. Eccentricity and periastron epoch stay fixed. Mass
        assumes a dark companion. A minimum on the boundary calls for a wider search.
      </p>
      {result === null && <p>Insufficient usable transits or a singular fit.</p>}
      {result && (
        <>
          <p>
            All visits give {fmt(result.full.period, 6)} days and {fmt(result.full.mass)} M☉.{" "}
            {result.omissions.length} omission fits.
          </p>
          <Plot
            data={[
              {
                x: result.omissions.map((r) => r.period),
                y: result.omissions.map((r) => r.mass),
                text: result.omissions.map((r) => r.id),
                mode: "markers",
                name: "Omission fits",
              },
              { x: [result.full.period], y: [result.full.mass], mode: "markers", name: "All visits" },
            ]}
            layout={{
              xaxis: { title: { text: "Refitted period (days)" } },
              yaxis: { title: { text: "Companion mass (M☉)" } },
            }}
          />
          <Plot
            data={[{ x: result.theta, y: result.residuals, mode: "markers", name: "All visits" }]}
            layout={{
              xaxis: { title: { text: "Scan angle (°)" } },
              yaxis: { title: { text: "Along-scan residual (mas)" } },
            }}
          />
        </>
      )}
    </>
  );
}
