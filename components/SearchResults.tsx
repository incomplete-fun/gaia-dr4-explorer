"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { fmt } from "@/lib/astro";
import { tapQuery } from "@/lib/client/api";
import { truthy, type LoadState } from "@/lib/client/useSourceData";
import { CONE_RADII_ARCMIN, type Position, type SearchTarget } from "@/lib/search";
import { rowsAsObjects, type TableResult } from "@/lib/types";
import { Card, Gate } from "./ui";
import { ReleaseReport } from "./ReleaseReport";

type Target = Exclude<SearchTarget, { kind: "dr4" }>;
type Candidates = { table: TableResult; center?: Position & { epoch?: number } };

async function candidates(target: Target, radius: number, signal: AbortSignal): Promise<Candidates> {
  if (target.kind === "dr3") return { table: await tapQuery({ preset: "dr3", id: target.id }, signal) };
  let center: Position & { epoch?: number };
  if (target.kind === "name") {
    const res = await fetch(`/api/resolve?name=${encodeURIComponent(target.name)}`, { signal });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error);
    center = body;
  } else center = target.center;
  const table = await tapQuery({ preset: "cone", ra: String(center.ra), dec: String(center.dec), r: String(radius / 60) }, signal);
  return { table, center };
}

export default function SearchResults({ target }: { target: Target }) {
  const [result, setResult] = useState<LoadState<Candidates>>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [radius, setRadius] = useState(1);
  const [selected, setSelected] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setResult({ state: "loading" });
    candidates(target, radius, controller.signal).then(
      (data) => { if (!controller.signal.aborted) setResult({ state: "done", data }); },
      (error: Error) => { if (!controller.signal.aborted) setResult({ state: "error", error: error.message }); },
    );
    return () => controller.abort();
  }, [target, radius, attempt]);

  const dr3 = target.kind === "dr3";
  const title = dr3 ? `DR4 counterparts of Gaia DR3 ${target.id}` : target.kind === "name" ? `Gaia sources near ${target.name}` : "Gaia sources near this position";
  return (
    <Card title={title} hint={dr3 ? "Choose a candidate from the Gaia DR3 neighbourhood table. ΔG is the DR4 magnitude minus the DR3 magnitude." : "Choose a DR4 source by its separation from the search centre and its G magnitude."}
      right={!dr3 && <label>Radius <select value={radius} onChange={(e) => setRadius(Number(e.target.value))}>{CONE_RADII_ARCMIN.map((r) => <option key={r} value={r}>{r}′</option>)}</select></label>}>
      <Gate st={result} label="Gaia DR4 candidates" onRetry={() => setAttempt(attempt + 1)}>
        {({ table, center }) => <>
          {center && <p className="note">Search centre {center.ra.toFixed(6)}°, {center.dec.toFixed(6)}°{center.epoch && ` · CDS Sesame, epoch J${center.epoch}`}</p>}
          {table.rows.length === 0 ? <p>{dr3 ? "No DR4 counterpart is listed for this DR3 source." : "No Gaia DR4 sources in this radius."}</p> : (
            <div className="table-wrap"><table className="data">
              <thead><tr><th>Gaia DR4 source ID</th><th>Separation ({dr3 ? "mas" : "arcsec"})</th><th>{dr3 ? "ΔG" : "G"} (mag)</th>{dr3 && <th>Probable match</th>}</tr></thead>
              <tbody>{rowsAsObjects(table).map((row) => (
                <tr key={String(row.source_id)}>
                  <td><Link prefetch={false} href={`/source/${row.source_id}`}>{String(row.source_id)}</Link></td>
                  <td>{fmt(dr3 ? row.angular_distance : row.sep_arcsec)}</td><td>{fmt(dr3 ? row.magnitude_difference : row.phot_g_mean_mag)}</td>
                  {dr3 && <td>{row.probable_match == null ? "—" : truthy(row.probable_match) ? "Yes" : "No"}{" "}
                    <button className="small" onClick={() => setSelected(String(row.source_id))}>Compare releases</button></td>}
                </tr>
              ))}</tbody>
            </table></div>
          )}
          {!dr3 && table.rows.length >= 3000 && <p className="note">Showing the nearest 3,000 sources.</p>}
          {dr3 && selected && <ReleaseReport dr3={target.id} selected={selected} />}
        </>}
      </Gate>
    </Card>
  );
}
