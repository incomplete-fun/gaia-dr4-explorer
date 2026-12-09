"use client";
import { useState } from "react";
import { fmt, jyearToGaiaTime, num } from "@/lib/astro";
import { planNights, type Prediction } from "@/lib/black-holes/planner";
import { skyOrbit } from "@/lib/black-holes/velocity";
import type { Row } from "@/lib/types";
import { Card } from "../ui";

const sites = [
  ["La Palma", 28.76, -17.89],
  ["Paranal", -24.63, -70.4],
  ["Maunakea", 19.83, -155.47],
] as const;
function model(row: Row): Prediction | null {
  const sky = skyOrbit(row),
    period = num(row.period),
    e = num(row.eccentricity),
    dt = num(row.t_periastron);
  const k = num(row.semi_amplitude_primary) ?? sky?.k,
    omegaDeg = num(row.arg_periastron) ?? sky?.el.omegaDeg;
  if (!k || !period || period <= 0 || e === null || e >= 1 || e < 0 || dt === null || omegaDeg == null)
    return null;
  return {
    period,
    e,
    k,
    omegaDeg,
    tPeri: jyearToGaiaTime(2017.5) + dt,
    gamma: num(row.center_of_mass_velocity) ?? 0,
  };
}
export function Planner({
  row,
  other,
  ra,
  dec,
}: {
  row: Row;
  other: Row[];
  ra: number | null;
  dec: number | null;
}) {
  const a = model(row);
  if (!a || ra === null || dec === null) return null;
  const alt = other
    .map(model)
    .find((b) => b && (b.period !== a.period || b.k !== a.k || b.omegaDeg !== a.omegaDeg));
  const err = num(row.period_error);
  const b =
    alt ??
    (skyOrbit(row)?.joint === false
      ? { ...a, omegaDeg: (a.omegaDeg ?? 0) + 180 }
      : { ...a, period: a.period + (err ?? 0) });
  return (
    <PlanForm
      a={a}
      b={b}
      ra={ra}
      dec={dec}
      label={
        alt
          ? "Another catalogue solution"
          : skyOrbit(row)?.joint === false
            ? "Opposite sky node"
            : err
              ? "Period shifted by its quoted uncertainty"
              : "Edit a second hypothesis"
      }
    />
  );
}
function PlanForm({
  a,
  b,
  ra,
  dec,
  label,
}: {
  a: Prediction;
  b: Prediction;
  ra: number;
  dec: number;
  label: string;
}) {
  const [site, setSite] = useState("0"),
    [result, setResult] = useState<ReturnType<typeof planNights> | null>(null);
  return (
    <Card
      title="Next-observation planner"
      hint="Compare two velocity predictions on nights when the target is observable."
    >
      <form
        onChange={() => setResult(null)}
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget),
            n = (key: string) => Number(data.get(key));
          const orbit = (prefix: string) => ({
            period: n(prefix + "period"),
            k: n(prefix + "k"),
            e: n(prefix + "e"),
            omegaDeg: n(prefix + "omegaDeg"),
            gamma: n(prefix + "gamma"),
            tPeri: n(prefix + "tPeri"),
          });
          setResult(
            planNights(orbit("A"), orbit("B"), ra, dec, n("lat"), n("lon"), String(data.get("date")), n("days")),
          );
        }}
      >
        {(
          [
            ["A", a, "Selected catalogue solution"],
            ["B", b, label],
          ] as const
        ).map(([key, p, name]) => (
          <fieldset className="controls" key={key}>
            <legend>
              {key} · {name}
            </legend>
            {(
              [
                ["period", "Period (d)"],
                ["k", "Semi-amplitude (km/s)"],
                ["gamma", "System velocity (km/s)"],
                ["e", "Eccentricity"],
                ["omegaDeg", "Periastron argument (°)"],
                ["tPeri", "Periastron (Gaia days)"],
              ] as const
            ).map(([k, l]) => (
              <label key={k}>
                {l}{" "}
                <input
                  required
                  name={key + k}
                  type="number"
                  step="any"
                  min={k === "e" || k === "k" ? 0 : k === "period" ? 0.000001 : undefined}
                  max={k === "e" ? 0.999999 : undefined}
                  defaultValue={p[k] ?? 0}
                />
              </label>
            ))}
          </fieldset>
        ))}
        <div className="controls">
          <label>
            Observatory{" "}
            <select value={site} onChange={(e) => setSite(e.target.value)}>
              {sites.map(([name], i) => (
                <option key={name} value={i}>
                  {name}
                </option>
              ))}
              <option value="custom">Custom</option>
            </select>
          </label>
          <label>
            Latitude (°){" "}
            <input
              key={"lat" + site}
              required
              name="lat"
              type="number"
              step="any"
              min="-90"
              max="90"
              defaultValue={sites[+site]?.[1]}
            />
          </label>
          <label>
            East longitude (°){" "}
            <input
              key={"lon" + site}
              required
              name="lon"
              type="number"
              step="any"
              min="-180"
              max="180"
              defaultValue={sites[+site]?.[2]}
            />
          </label>
          <label>
            Start UTC{" "}
            <input required type="date" name="date" defaultValue={new Date().toISOString().slice(0, 10)} />
          </label>
          <label>
            Days <input required name="days" type="number" min="1" max="366" defaultValue="90" />
          </label>
          <button>Rank visible nights</button>
        </div>
      </form>
      <p className="note">
        Sampled every 30 minutes with altitude ≥30° and the Sun below −18°. Sky-only models start at zero systemic
        velocity when unmeasured. Precision assumes fixed ephemerides and measures 3σ separation for a single
        barycentric velocity.
      </p>
      {result && (
        <>
          <p>{result.length} observable nights. Top ten by model separation.</p>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  {["UTC", "Altitude", "RV A", "RV B", "Separation (km/s)", "Required σ or better (km/s)"].map(
                    (h) => (
                      <th key={h}>{h}</th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {result.slice(0, 10).map((r) => (
                  <tr key={r.time}>
                    <td>{new Date(r.time).toISOString().slice(0, 16)}</td>
                    <td>{fmt(r.alt)}°</td>
                    <td>{fmt(r.v1, 5)}</td>
                    <td>{fmt(r.v2, 5)}</td>
                    <td>{fmt(r.delta, 4)}</td>
                    <td>{r.delta > 0 ? fmt(r.delta / 3, 4) : "Identical predictions"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Card>
  );
}
