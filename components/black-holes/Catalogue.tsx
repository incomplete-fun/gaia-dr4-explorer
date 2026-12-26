"use client";
import Link from "next/link";
import { Fragment, useState } from "react";
import { fmt } from "@/lib/astro";
import { useTapResult } from "@/lib/client/useTapResult";
import { rowsAsObjects } from "@/lib/types";
import { correctedBhConfidence, BH_ERRATA_URL } from "@/lib/black-holes/catalogue-errata";
import { Card, Gate, RecordTable } from "../ui";

export const levels: Record<string, string> = {
  "1": "High confidence",
  "2": "Uncertain",
  "3": "Refuted or unreliable",
};
const normalize = (s: unknown) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/[\s-]/g, "");

export function BlackHoleCatalogue() {
  const { result, retry } = useTapResult("preset=black-holes");
  const [search, setSearch] = useState(""),
    [level, setLevel] = useState(""),
    [open, setOpen] = useState<number | null>(null);
  return (
    <Card
      title="Published systems"
      hint="Explore the Gaia DR4 black-hole catalogue, including dedicated orbit solutions and published reasons for rejection."
    >
      <div className="controls">
        <label>
          Name, candidate ID or source ID{" "}
          <input value={search} placeholder="Gaia BH4" onChange={(e) => setSearch(e.target.value)} />
        </label>
        <label>
          Confidence{" "}
          <select value={level} onChange={(e) => setLevel(e.target.value)}>
            <option value="">All levels</option>
            {Object.entries(levels).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </div>
      <Gate st={result} label="Black-hole catalogue" onRetry={retry}>
        {(table) => {
          const rows = rowsAsObjects(table)
            .map((row, index) => ({ row, index }))
            .filter(
              ({ row }) =>
                (!level || String(correctedBhConfidence(row.source_id, row.confidence_level)) === level) &&
                [row.gaia_black_hole_name, row.gaia_black_hole_candidate_id, row.source_id].some((v) =>
                  normalize(v).includes(normalize(search)),
                ),
            );
          return (
            <>
              <p>
                {rows.length} catalogue {rows.length === 1 ? "entry" : "entries"}
              </p>
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      {["System", "Confidence", "Period (d)", "Companion (M☉)", "Orbit", "Evidence"].map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(({ row: r, index }) => (
                      <Fragment key={index}>
                        <tr>
                          <td>
                            <Link prefetch={false} href={"/source/" + r.source_id + "#binary"}>
                              {String(r.gaia_black_hole_name || r.gaia_black_hole_candidate_id)}
                            </Link>
                            <br />
                            {String(r.source_id)}
                          </td>
                          <td>
                            {levels[String(correctedBhConfidence(r.source_id, r.confidence_level))] ?? String(r.confidence_level)}
                            {correctedBhConfidence(r.source_id, r.confidence_level) !== r.confidence_level && (
                              <p>Large fitted eccentricity · <a href={BH_ERRATA_URL}>ESA correction (22 Dec 2026)</a></p>
                            )}
                            {r.refute_reason ? <p>{String(r.refute_reason)}</p> : null}
                          </td>
                          <td>{fmt(r.period, 6)}</td>
                          <td>{fmt(r.m2)}</td>
                          <td>
                            {String(r.solution_type)}
                            {r.special_solution_flag === true && " · dedicated fit"}
                          </td>
                          <td>
                            <button
                              aria-expanded={open === index}
                              onClick={() => setOpen(open === index ? null : index)}
                            >
                              {open === index ? "Close orbit" : "Inspect orbit"}
                            </button>
                          </td>
                        </tr>
                        {open === index && (
                          <tr>
                            <td colSpan={6}>
                              <h3>Published orbit and uncertainties · {String(r.gaia_black_hole_candidate_id)}</h3>
                              <p className="note">The record below contains the original archive values.</p>
                              <RecordTable table={table} rowIndex={index} />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          );
        }}
      </Gate>
    </Card>
  );
}
