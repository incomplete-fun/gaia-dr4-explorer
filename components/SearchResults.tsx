"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { fmt } from "@/lib/astro";
import { tapQuery } from "@/lib/client/api";
import { truthy, type LoadState } from "@/lib/client/useSourceData";
import { rowsAsObjects, type TableResult } from "@/lib/types";
import { Card, Gate } from "./ui";

export default function SearchResults({ dr3 }: { dr3: string }) {
  const [result, setResult] = useState<LoadState<TableResult>>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setResult({ state: "loading" });
    tapQuery({ preset: "dr3", id: dr3 }, controller.signal).then(
      (data) => { if (!controller.signal.aborted) setResult({ state: "done", data }); },
      (error: Error) => { if (!controller.signal.aborted) setResult({ state: "error", error: error.message }); },
    );
    return () => controller.abort();
  }, [dr3, attempt]);

  return (
    <Card title={`DR4 counterparts of Gaia DR3 ${dr3}`} hint="Choose a candidate from the Gaia DR3 neighbourhood table. ΔG is the DR4 magnitude minus the DR3 magnitude.">
      <Gate st={result} label="DR4 counterparts" onRetry={() => setAttempt(attempt + 1)}>
        {(data) => data.rows.length === 0 ? <p>No DR4 counterpart is listed for this DR3 source.</p> : (
          <div className="table-wrap"><table className="data">
            <thead><tr><th>Gaia DR4 source ID</th><th>Separation (mas)</th><th>ΔG (mag)</th><th>Probable match</th></tr></thead>
            <tbody>{rowsAsObjects(data).map((row) => (
              <tr key={String(row.source_id)}>
                <td><Link href={`/source/${row.source_id}`}>{String(row.source_id)}</Link></td>
                <td>{fmt(row.angular_distance)}</td><td>{fmt(row.magnitude_difference)}</td>
                <td>{row.probable_match == null ? "—" : truthy(row.probable_match) ? "Yes" : "No"}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </Gate>
    </Card>
  );
}
