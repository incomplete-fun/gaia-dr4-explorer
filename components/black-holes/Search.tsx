"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { cellFor, massValue } from "@/lib/black-holes/search";
import { searchBinaries } from "@/lib/client/black-hole-search";
import { fmt } from "@/lib/astro";
import { Card, ErrorLine, Loading } from "../ui";
export function BinarySearch() {
  const [query, setQuery] = useState<number[] | null>(null),
    [result, setResult] = useState<Awaited<ReturnType<typeof searchBinaries>> | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!query) return;
    const ctl = new AbortController();
    setResult(null);
    setError("");
    searchBinaries(query[0], query[1], query[2], query[3], ctl.signal).then(
      (r) => {
        if (!ctl.signal.aborted) setResult(r);
      },
      (e) => {
        if (!ctl.signal.aborted) setError(e.message);
      },
    );
    return () => ctl.abort();
  }, [query]);
  return (
    <Card
      title="Find new candidates"
      hint="Search the main and supplementary binary mass catalogues within a level-4 HEALPix cell (13.4 square degrees). Counts refer to published mass solutions."
    >
      <form
        className="controls"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          setQuery(["cell", "mass", "ratio", "sig"].map((k) => Number(f.get(k))));
        }}
      >
        {[
          ["cell", "Nested sky cell", cellFor("1967933059893033472")],
          ["mass", "Companion mass above (M☉)", 5],
          ["ratio", "Companion / primary above", 2],
          ["sig", "Minimum orbit significance", 5],
        ].map(([k, label, v]) => (
          <label key={k}>
            {label}{" "}
            <input
              type="number"
              name={String(k)}
              required
              min="0"
              max={k === "cell" ? 3071 : undefined}
              step={k === "cell" ? "1" : "any"}
              defaultValue={v}
            />
          </label>
        ))}
        <button>Search binaries</button>
      </form>
      {error ? (
        <ErrorLine error={error} onRetry={() => setQuery(query && [...query])} />
      ) : (
        query && !result && <Loading label="Searching binary solutions" />
      )}
      {result && (
        <>
          <p>
            {result.sample} mass solutions → {result.massive} above mass cut → {result.pairs} above mass-ratio cut
            → {new Set(result.selected.map((r) => r.source_id)).size} sources with a matching two-body orbit
            passing significance.
          </p>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  {["Source", "Mass used (M☉)", "Orbit", "Significance", "Published candidate"].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.selected.map((r, i) => (
                  <tr key={i}>
                    <td>
                      <Link href={"/source/" + r.source_id + "#binary"}>{String(r.source_id)}</Link>
                    </td>
                    <td>
                      {r.m2 == null ? "Lower bound " : ""}
                      {fmt(massValue(r))}
                    </td>
                    <td>{String(r.solution_type)}</td>
                    <td>{fmt(r.significance)}</td>
                    <td>{r.published ?? "Unlisted"}</td>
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
