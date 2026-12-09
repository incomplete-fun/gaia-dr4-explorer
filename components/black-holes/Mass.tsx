"use client";
import { useState } from "react";
import { fmt, num } from "@/lib/astro";
import { companionMass, massFunctions } from "@/lib/black-holes/mass";
import { matchingOrbit } from "@/lib/black-holes/search";
import type { SourceData } from "@/lib/client/useSourceData";
import type { Row } from "@/lib/types";
import { Card } from "../ui";
import Plot from "../Plot";
import { StellarLight } from "./StellarLight";
import { ExternalRV } from "./ExternalRV";
import { LightLimit } from "./LightLimit";
import { JointMass } from "./JointMass";
import { Triple } from "./Triple";
import { OrbitAudit } from "./OrbitAudit";
import { VelocityChart } from "./Velocities";
import { Gate } from "../ui";
import { skyOrbit } from "@/lib/black-holes/velocity";
import { Stress } from "./Stress";
import { Planner } from "./Planner";

export function MassExplorer({ d }: { d: SourceData }) {
  const options = ["bh_two_body_orbit", "nss_two_body_orbit", "nss_two_body_orbit_supp"]
    .flatMap((table) =>
      d.rows(table).map((r, i) => ({ r, key: table + i, label: table + " · " + r.solution_type })),
    )
    .filter(({ r }) => {
      const f = massFunctions(r);
      return f.rv || f.astro;
    });
  const [key, setKey] = useState("");
  const chosen = options.find((o) => o.key === key) ?? options[0];
  if (!chosen) return null;
  const massRow = [...d.rows("nss_masses"), ...d.rows("nss_masses_supp")].find((m) => matchingOrbit(m, chosen.r));
  const prior = num(chosen.r.m1) ?? num(massRow?.m1);
  const { rv, astro } = massFunctions(chosen.r);
  const companion =
    num(chosen.r.m2) ??
    num(massRow?.m2) ??
    num(chosen.r.m2_lower) ??
    num(massRow?.m2_lower) ??
    companionMass(rv ?? astro ?? 0, prior ?? 1, 90);
  return (
    <>
      <Card title="Companion-mass explorer">
        <label>
          Mass model orbit{" "}
          <select value={chosen.key} onChange={(e) => setKey(e.target.value)}>
            {options.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <MassControls key={chosen.key + ":" + prior} row={chosen.r} prior={prior} />
      </Card>
      <ExternalRV key={chosen.key + d.sourceId} id={d.sourceId} row={chosen.r} />
      <JointMass
        key={chosen.key + ":" + prior}
        d={d}
        row={chosen.r}
        m1={prior ?? 1}
        sigma={Math.max(
          0.01,
          ((num(chosen.r.m1_upper ?? massRow?.m1_upper) ?? (prior ?? 1) * 1.2) -
            (num(chosen.r.m1_lower ?? massRow?.m1_lower) ?? (prior ?? 1) * 0.8)) /
            2,
        )}
      />
      {skyOrbit(chosen.r) && <OrbitAudit d={d} el={skyOrbit(chosen.r)!.el} />}
      {companion !== null && (
        <Triple
          key={chosen.key + ":" + prior + ":" + companion}
          d={d}
          row={chosen.r}
          m1={prior ?? 1}
          mass={companion}
        />
      )}
      <Planner
        key={chosen.key}
        row={chosen.r}
        other={options.filter((o) => o.key !== chosen.key).map((o) => o.r)}
        ra={num(chosen.r.ra) ?? num(d.row("gaia_source")?.ra)}
        dec={num(chosen.r.dec) ?? num(d.row("gaia_source")?.dec)}
      />
      {skyOrbit(chosen.r) && (
        <Card title="Orbit stress test">
          {!d.datalink.EPOCH_ASTROMETRY && (
            <button onClick={() => d.loadDatalink("EPOCH_ASTROMETRY")}>Load epoch astrometry</button>
          )}
          <Gate
            st={d.datalink.EPOCH_ASTROMETRY}
            label="Epoch astrometry"
            onRetry={() => d.loadDatalink("EPOCH_ASTROMETRY")}
          >
            {(dl) => <Stress key={chosen.key} row={chosen.r} dl={dl} m1={prior ?? 1} />}
          </Gate>
        </Card>
      )}
      {skyOrbit(chosen.r) && (
        <Card title="Sky orbit against measured velocities">
          <Gate
            st={d.datalink.EPOCH_PARAMETERS_RVS_SINGLE}
            label="Epoch velocities"
            absent="Epoch velocities unavailable."
            onRetry={() => d.loadDatalink("EPOCH_PARAMETERS_RVS_SINGLE")}
          >
            {(dl) => <VelocityChart row={chosen.r} dl={dl} />}
          </Gate>
        </Card>
      )}
      <Card title="Spectral companion-light limits">
        <Gate
          st={d.datalink.MEAN_SPECTRUM_RVS}
          label="Mean RVS spectrum"
          absent="No mean RVS spectrum listed."
          onRetry={() => d.loadDatalink("MEAN_SPECTRUM_RVS")}
        >
          {(dl) => <LightLimit dl={dl} />}
        </Gate>
      </Card>
      {companion !== null && <StellarLight key={chosen.key} d={d} mass={companion} />}
    </>
  );
}
function MassControls({ row, prior }: { row: Row; prior: number | null }) {
  const { rv, astro, sky } = massFunctions(row);
  const [primary, setPrimary] = useState(String(prior ?? 1)),
    [inc, setInc] = useState(sky?.inc ?? 60),
    [light, setLight] = useState(0);
  const m1 = num(primary) ?? 0,
    calc = (i: number) => (rv ? companionMass(rv, m1, i) : null);
  const x = Array.from({ length: 179 }, (_, i) => i + 1),
    skyMass = astro ? companionMass(astro, m1, 90, light) : null;
  const incError = num(row.inclination_error);
  const low = Math.max(0.001, (sky?.inc ?? 90) - (incError ?? 0)),
    high = Math.min(179.999, (sky?.inc ?? 90) + (incError ?? 0));
  const bracketing = [calc(low), calc(high), ...(low <= 90 && high >= 90 ? [calc(90)] : [])].filter(
    (m): m is number => m != null,
  );
  return (
    <>
      <div className="controls">
        <label>
          Visible-star mass (M☉){" "}
          <input
            type="number"
            min="0.01"
            step="any"
            value={primary}
            onChange={(e) => setPrimary(e.target.value)}
          />
        </label>
        {rv && (
          <label>
            Inclination (°){" "}
            <input
              type="range"
              min="0.1"
              max="179.9"
              step="0.1"
              value={inc}
              onChange={(e) => setInc(+e.target.value)}
            />{" "}
            {fmt(inc)}
          </label>
        )}
        {astro && (
          <label>
            Companion fraction of G light{" "}
            <input
              type="range"
              min="0"
              max="0.9"
              step="0.01"
              value={light}
              onChange={(e) => setLight(+e.target.value)}
            />{" "}
            {fmt(light)}
          </label>
        )}
      </div>
      {prior === null && <p className="note">The initial visible-star mass of 1 M☉ is an editable assumption.</p>}
      {rv && (
        <p>
          Velocity-only minimum {fmt(calc(90))} M☉ at 90°. At the selected inclination the mass is {fmt(calc(inc))}{" "}
          M☉.
        </p>
      )}
      {astro && (
        <p>
          The photocentre orbit implies {fmt(skyMass)} M☉ at this light fraction. The calculation assumes the
          companion carries a larger fraction of the mass than of the light.
        </p>
      )}
      {sky && (
        <p>
          Sky-orbit inclination {fmt(sky.inc)}°{incError !== null && " ± " + fmt(incError) + "°"}.
          {rv && " At that inclination the velocities imply " + fmt(calc(sky.inc)) + " M☉."}
          {incError !== null &&
            bracketing.length > 0 &&
            " Varying inclination by its quoted error gives " +
              fmt(Math.min(...bracketing)) +
              "–" +
              fmt(Math.max(...bracketing)) +
              " M☉ with other inputs fixed."}
        </p>
      )}
      {rv && m1 > 0 && (
        <Plot
          data={[
            { x, y: x.map(calc), mode: "lines", name: "RV mass" },
            { x: [inc], y: [calc(inc)], mode: "markers", name: "Selected inclination" },
          ]}
          layout={{
            xaxis: { title: { text: "Inclination (°)" } },
            yaxis: { type: "log", title: { text: "Companion mass (M☉)" } },
          }}
        />
      )}
    </>
  );
}
