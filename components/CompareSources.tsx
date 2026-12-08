"use client";

import { XpOverlay } from "./CalibratedXp";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { pm } from "@/lib/astro";
import { comparisonIds, MAX_COMPARE } from "@/lib/compare";
import { tapQuery } from "@/lib/client/api";
import type { LoadState } from "@/lib/client/useSourceData";
import { rowsAsObjects, type Row } from "@/lib/types";
import { Card, Gate } from "./ui";

const measurements = [
  ["Parallax (mas)", "parallax"], ["Proper motion in RA, μα* (mas/yr)", "pmra"],
  ["Proper motion in Dec, μδ (mas/yr)", "pmdec"], ["Radial velocity (km/s)", "radial_velocity"],
  ["Mean G (mag)", "phot_g_mean_mag"], ["Mean G flux (e⁻/s)", "phot_g_mean_flux"], ["BP−RP (mag)", "bp_rp"],
];

export function ComparisonTable({ ids, rows }: { ids: string[]; rows: Row[] }) {
  const sources = new Map(rows.map((r) => [String(r.source_id), r]));
  return <div className="table-wrap"><table className="data">
    <thead><tr><th>Measurement</th>{ids.map((id) => <th key={id}><Link href={`/source/${id}`}>{id}</Link>
      {!sources.has(id) && <div>No main catalogue row</div>}</th>)}</tr></thead>
    <tbody>{measurements.map(([label, col]) => <tr key={col}><th scope="row">{label}</th>
      {ids.map((id) => <td className="num" key={id}>{pm(sources.get(id)?.[col], sources.get(id)?.[col + "_error"])}</td>)}
    </tr>)}</tbody>
  </table></div>;
}

export default function CompareSources({ input }: { input: string }) {
  const router = useRouter();
  const [draft, setDraft] = useState(input.replaceAll(",", "\n"));
  const [error, setError] = useState("");
  const selection = useMemo(() => {
    try { return { ids: input ? comparisonIds(input) : [] }; }
    catch (e) { return { ids: [], error: (e as Error).message }; }
  }, [input]);
  const [result, setResult] = useState<LoadState<Row[]>>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!selection.ids.length) return;
    const ctl = new AbortController();
    setResult({ state: "loading" });
    tapQuery({ preset: "compare", ids: selection.ids.join(",") }, ctl.signal).then(
      (data) => { if (!ctl.signal.aborted) setResult({ state: "done", data: rowsAsObjects(data) }); },
      (e: Error) => { if (!ctl.signal.aborted) setResult({ state: "error", error: e.message }); },
    );
    return () => ctl.abort();
  }, [selection, attempt]);

  return <><Card title="Compare Gaia DR4 sources" hint={`Enter up to ${MAX_COMPARE} source IDs, separated by spaces, commas or new lines.`}>
    <form className="controls compare-form" onSubmit={(e) => {
      e.preventDefault();
      try {
        const ids = comparisonIds(draft);
        setError("");
        router.push(`/compare?ids=${ids.join(",")}`);
      } catch (err) { setError((err as Error).message); }
    }}>
      <textarea aria-label="DR4 source IDs" rows={3} value={draft} onChange={(e) => setDraft(e.target.value)} />
      <button className="primary">Compare</button>
    </form>
    {(error || selection.error) && <p role="alert" className="status error">{error || selection.error}</p>}
    {selection.ids.length > 0 && <Gate st={result} label="Source measurements" onRetry={() => setAttempt(attempt + 1)}>
      {(rows) => <ComparisonTable rows={rows} ids={selection.ids} />}
    </Gate>}
  </Card>{selection.ids.length >= 2 && <XpOverlay ids={selection.ids} />}</>;
}
