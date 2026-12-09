"use client";
import { useState } from "react";
import Link from "next/link";
import { fmt, num } from "@/lib/astro";
import { lensMagnitude, lensMass, lensOffsets } from "@/lib/black-holes/lensing";
import lenses from "@/lib/black-holes/dark-lenses.json";
import { epochAstrometry, epochPhotometry } from "@/lib/products";
import { rowsAsObjects, type Row } from "@/lib/types";
import { useTapResult } from "@/lib/client/useTapResult";
import { Card, Gate } from "../ui";
import { Product } from "./Product";
import { BinaryLens } from "./BinaryLens";
import Plot from "../Plot";

const documentation =
  "https://gea.esac.esa.int/archive/documentation/GDR4/Data_analysis/chap_cu7var/sec_cu7var_ml/ssec_cu7var_ml_qa.html#tab:cu7var_ml_compact_lens_candidates";
const byId = new Map(lenses.map((l) => [l.source, l]));
export function Lensing() {
  const [dark, setDark] = useState(true),
    [text, setText] = useState(""),
    [id, setId] = useState("4511290951726598656");
  const { result, retry } = useTapResult("preset=microlensing");
  return (
    <Card title="Microlensing explorer">
      <div className="controls">
        <label>
          <input type="checkbox" checked={dark} onChange={(e) => setDark(e.target.checked)} /> Published
          dark-remnant candidates
        </label>
        <label>
          Event, lens name or source ID <input value={text} onChange={(e) => setText(e.target.value)} />
        </label>
      </div>
      <Gate st={result} onRetry={retry} label="Microlensing events">
        {(t) => {
          const all = rowsAsObjects(t),
            filtered = all.filter((r) => {
              const key = String(r.source_id),
                l = byId.get(key);
              return (
                (!dark || l) &&
                [key, l?.event, l?.name].some((v) => v?.toLowerCase().includes(text.trim().toLowerCase()))
              );
            });
          const source = filtered.find((r) => r.source_id === id) ?? filtered[0];
          return (
            <>
              <p>{filtered.length} matching events</p>
              {source && (
                <>
                  <label>
                    Selected event{" "}
                    <select value={String(source.source_id)} onChange={(e) => setId(e.target.value)}>
                      {filtered.map((r) => {
                        const key = String(r.source_id),
                          l = byId.get(key);
                        return (
                          <option key={key} value={key}>
                            {l ? l.event + " · " + l.name + " · " : ""}
                            {key}
                          </option>
                        );
                      })}
                    </select>
                  </label>
                  <LensDetail key={String(source.source_id)} row={source} />
                </>
              )}
            </>
          );
        }}
      </Gate>
    </Card>
  );
}
function LensDetail({ row }: { row: Row }) {
  const id = String(row.source_id),
    known = byId.get(id),
    t0 = num(row.paczynski0_tmax);
  return (
    <>
      <p>
        <Link href={"/source/" + id + "#photometry"}>Open background source {id}</Link>
      </p>
      <BinaryLens event={row} />
      {known && (
        <p>
          Published posterior lens mass {known.median} (−{known.minus}, +{known.plus}) M☉, 16th–84th percentiles.{" "}
          <a href={documentation}>ESA Table 15.7</a>
        </p>
      )}
      <p>
        Catalogue point estimate θE/(8.144 πE) · {fmt(lensMass(row))} M☉. Measurement uncertainty and lens-distance
        priors can substantially shift the posterior. Source fraction of baseline G light{" "}
        {fmt(row.paczynski1_fs_g)}.
      </p>
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>Catalogue fit</th>
              <th>Peak (Gaia days)</th>
              <th>Timescale (d)</th>
              <th>Reduced χ²</th>
            </tr>
          </thead>
          <tbody>
            {["Rectilinear", "Rectilinear with blending", "Annual parallax"].map((label, i) => (
              <tr key={label}>
                <td>{label}</td>
                <td>{fmt(row["paczynski" + i + "_tmax"], 7)}</td>
                <td>{fmt(row["paczynski" + i + "_te"], 5)}</td>
                <td>{fmt(row["paczynski" + i + "_chi2_dof"])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Product id={id} type="EPOCH_PHOTOMETRY">
        {(dl) => {
          const band = epochPhotometry(dl)?.G;
          const times = band?.t.filter((_, i) => !band.rejected[i]) ?? [];
          if (!band || !times.length) return <p>No accepted G visits.</p>;
          const min = Math.min(...times),
            max = Math.max(...times),
            x = Array.from({ length: 501 }, (_, i) => min + ((max - min) * i) / 500);
          if (t0 !== null) x.push(t0);
          x.sort((a, b) => a - b);
          return (
            <Plot
              data={[
                { x: times, y: band.mag.filter((_, i) => !band.rejected[i]), mode: "markers", name: "Measured G" },
                ...([0, 1] as const).map((i) => ({
                  x,
                  y: x.map((t) => lensMagnitude(row, t, i)),
                  mode: "lines",
                  name: i ? "Blended fit" : "Unblended fit",
                })),
              ]}
              layout={{
                xaxis: { title: { text: "Gaia time (days)" } },
                yaxis: { title: { text: "G (mag)" }, autorange: "reversed" },
              }}
            />
          );
        }}
      </Product>
      <Product id={id} type="EPOCH_ASTROMETRY">
        {(dl) => {
          const p = lensOffsets(epochAstrometry(dl)?.obs ?? [], row);
          return p ? (
            <>
              <Plot
                data={[
                  {
                    x: p.t,
                    y: p.y,
                    mode: "markers",
                    marker: {
                      color: p.angle,
                      colorscale: "Viridis",
                      showscale: true,
                      colorbar: { title: { text: "Scan angle (°)" } },
                    },
                    name: "Measured along-scan offset",
                  },
                ]}
                layout={{
                  xaxis: { title: { text: "Gaia time (days)" } },
                  yaxis: { title: { text: "Along-scan displacement (mas)" } },
                }}
              />
              <p className="note">
                Accepted CCD positions relative to a five-parameter baseline fitted to{" "}
                {p.outside ? "epochs outside two event timescales" : "all usable epochs"}. Scan angle changes the
                measured projection. Crowding and baseline errors can also produce offsets.
              </p>
            </>
          ) : (
            <p>Insufficient epoch astrometry for a displacement curve.</p>
          );
        }}
      </Product>
    </>
  );
}
