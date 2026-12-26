"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { fmt } from "@/lib/astro";
import candidates from "@/lib/black-holes/candidates.json";
import limits from "@/lib/black-holes/light-limits.json";
import { Ranking, rankById } from "./Ranking";
import { SaveTargets } from "../ObservingLists";
import { assessment, assessmentPaper, groundRVs } from "@/lib/black-holes/followup";

const docs = "https://gea.esac.esa.int/archive/documentation/GDR4/Gaia_archive/chap_datamodel/";
const bhDocs = docs + "sec_dm_performance_verification/ssec_dm_bh_two_body_orbit.html";
const massDocs = docs + "sec_dm_non--single_stars/ssec_dm_nss_masses.html";
const orbitLabels: Record<string, string> = {
  Orbital: "Astrometry",
  AstroSpectroSB1: "Astrometry + single-lined spectroscopy",
  SB1: "Single-lined spectroscopy",
};

type Candidate = {
  source_id: string;
  gaia_black_hole_candidate_id?: string;
  period: number;
  m2_lower: number | null;
};

function selectRows<T extends Candidate>(rows: T[], query: string, order: string) {
  const normalize = (s: string) => s.toLowerCase().replace(/[\s-]/g, "");
  const needle = normalize(query);
  const matches = rows.filter(
    (r) => r.source_id.includes(needle) || normalize(r.gaia_black_hole_candidate_id ?? "").includes(needle),
  );
  if (order === "mass") matches.sort((a, b) => (b.m2_lower ?? -1) - (a.m2_lower ?? -1));
  if (order === "period") matches.sort((a, b) => a.period - b.period);
  if (order === "priority")
    matches.sort(
      (a, b) =>
        (rankById.get(b.source_id)?.score ?? -1) - (rankById.get(a.source_id)?.score ?? -1) ||
        (rankById.get(b.source_id)?.lower ?? 0) - (rankById.get(a.source_id)?.lower ?? 0),
    );
  return matches;
}

function LightSummary({ id }: { id: string }) {
  const values = (limits as Record<string, { model: string; limit: number | null; peak: number }[] | null>)[id];
  const cool = values?.find((r) => r.model === "Cool star");
  return (
    <td>
      <Link prefetch={false} href={"/source/" + id + "#binary"}>
        {!cool
          ? "Spectrum unavailable or flagged"
          : cool.peak >= 5
            ? "Inspect existing line peak"
            : cool.limit === null
              ? "Above 50% tested light"
              : fmt(cool.limit * 100) + "% recovery threshold"}
      </Link>
      {id === "4156798541685865984" && (
        <p>
          <a href={assessmentPaper}>Reported companion / primary flux ratio 0.31</a>
        </p>
      )}
    </td>
  );
}
function CandidateTable<T extends Candidate>({
  id,
  title,
  description,
  rows,
  total,
  headers,
  cells,
}: {
  id: string;
  title: string;
  description: ReactNode;
  rows: T[];
  total: number;
  headers: string[];
  cells: (r: T) => ReactNode;
}) {
  return (
    <section id={id} className="card" aria-labelledby={id + "-title"}>
      <div className="card-head">
        <div>
          <h2 id={id + "-title"}>{title}</h2>
          <p className="note" role="status">
            {rows.length} of {total} sources
          </p>
        </div>
        {rows.length > 0 && <SaveTargets ids={rows.map((r) => r.source_id)} />}
      </div>
      <p className="candidate-description">{description}</p>
      {rows.length ? (
        <div className="table-wrap" role="region" aria-label={title + " table"} tabIndex={0}>
          <table className="data" aria-labelledby={id + "-title"}>
            <thead>
              <tr>
                {headers.map((h) => (
                  <th scope="col" key={h}>
                    {h}
                  </th>
                ))}
                <th scope="col">Cool-star light in RVS</th>
                <th scope="col">Follow-up checks passed</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.source_id}>
                  {cells(r)}
                  <LightSummary id={r.source_id} />
                  <td>
                    {rankById.get(r.source_id)?.score != null
                      ? rankById.get(r.source_id)!.score + " / 5"
                      : "Unranked"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>No matching sources in this sample.</p>
      )}
    </section>
  );
}

export function CandidateBrowser() {
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState("catalogue");
  return (
    <div className="candidate-browser">
      <nav className="controls" aria-label="Candidate samples">
        <a href="#published">Gaia candidates ({candidates.published.length})</a>
        <a href="#leads">Single-lined leads ({candidates.leads.length})</a>
        <a href="#sky">Sky-orbit leads ({candidates.sky.length})</a>
        <Link href="/black-holes?view=search">Search another sky region</Link>
      </nav>
      <details className="card">
        <summary>Search for two black holes</summary>
        <p>
          Open a candidate’s binary tab and run <strong>Search for an inner black-hole pair</strong> to test which
          inner orbits the velocity measurements could reveal.{" "}
          <Link prefetch={false} href="/source/4373465352415301632#binary">
            Open Gaia BH1 as a benchmark
          </Link>
        </p>
        <Link href="/black-holes?view=lensing">Search microlensing events for dark pairs</Link>
      </details>
      <Ranking />
      <div className="controls">
        <label>
          Candidate or source ID{" "}
          <input
            type="text"
            value={query}
            placeholder="e.g. Gaia-BHOI-037"
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <label>
          Sort by{" "}
          <select value={order} onChange={(e) => setOrder(e.target.value)}>
            <option value="catalogue">Catalogue order</option>
            <option value="priority">Follow-up priority</option>
            <option value="mass">Highest lower mass first</option>
            <option value="period">Shortest period first</option>
          </select>
        </label>
        {query && (
          <button className="small" onClick={() => setQuery("")}>
            Clear search
          </button>
        )}
      </div>
      <CandidateTable
        id="published"
        title="Gaia catalogue candidates"
        rows={selectRows(candidates.published, query, order)}
        total={candidates.published.length}
        description={
          <>
            Gaia assigns these binaries confidence level 2, meaning the companion could be a black hole and its
            nature is still uncertain. The mass range gives the published 16th and 84th percentiles when available.{" "}
            <a href={bhDocs}>Gaia catalogue definitions</a> · <a href="https://www.cosmos.esa.int/web/gaia/dr4-known-issues">ESA confidence-level correction</a>
          </>
        }
        headers={[
          "Candidate",
          "Orbit fit",
          "Period (days)",
          "Companion mass (M☉)",
          "Mass range (M☉)",
          "Gaia notes",
          "Velocity evidence",
        ]}
        cells={(r) => (
          <>
            <td>
              <Link prefetch={false} href={"/source/" + r.source_id + "#binary"}>
                {r.gaia_black_hole_candidate_id}
              </Link>
              <br />
              {r.source_id}
            </td>
            <td>{orbitLabels[r.solution_type] ?? r.solution_type}</td>
            <td>{fmt(r.period, 5)}</td>
            <td>{fmt(r.m2)}</td>
            <td>
              {r.m2_lower == null
                ? "—"
                : r.m2_upper == null
                  ? fmt(r.m2_lower) + " (16th only)"
                  : fmt(r.m2_lower) + "–" + fmt(r.m2_upper)}
            </td>
            <td>{r.notes ?? "—"}</td>
            <td>
              <a href={assessmentPaper}>{assessment(r.source_id)}</a>
              <br />
              {groundRVs(r.source_id).length} verification epochs
            </td>
          </>
        )}
      />
      <CandidateTable
        id="leads"
        title="Unlisted single-lined binaries"
        rows={selectRows(candidates.leads, query, order)}
        total={candidates.leads.length}
        description={
          <>
            These follow-up targets come from the main DR4 binary tables and are absent from Gaia’s black-hole
            catalogue. Assuming an edge-on orbit, the 16th-percentile companion mass exceeds both 5 M☉ and twice
            the primary mass. The all-sky screen requires orbit significance ≥10, at least 20 usable radial
            velocities and no mass or orbit warnings. A luminous companion or an incorrect orbit can also explain
            the signal. <a href={massDocs}>Gaia binary mass definitions</a>
          </>
        }
        headers={[
          "Gaia DR4 source",
          "Period (days)",
          "Primary mass (M☉)",
          "Lower companion mass (M☉)",
          "Orbit significance",
          "Usable velocities",
          "Velocity evidence",
        ]}
        cells={(r) => (
          <>
            <td>
              <Link prefetch={false} href={"/source/" + r.source_id + "#binary"}>
                {r.source_id}
              </Link>
            </td>
            <td>{fmt(r.period, 5)}</td>
            <td>{fmt(r.m1)}</td>
            <td>{fmt(r.m2_lower)}</td>
            <td>{fmt(r.significance)}</td>
            <td>
              <Link prefetch={false} href={"/source/" + r.source_id + "#spectra"}>
                {r.rv_n_good_obs_primary} velocities
              </Link>
            </td>
            <td>{groundRVs(r.source_id).length} verification epochs in Table 2</td>
          </>
        )}
      />
      <CandidateTable
        id="sky"
        title="Unlisted astrometric and combined orbits"
        rows={selectRows(candidates.sky, query, order)}
        total={candidates.sky.length}
        description="Main DR4 sky orbits with a matching mass solution, positive primary mass, lower companion mass above 5 M☉ and twice the primary mass, and significance of at least 5. Warnings are retained for review. Open a source to test aliases, scan angles and nearby stars."
        headers={[
          "Source",
          "Orbit",
          "Period ± error (days)",
          "Lower mass (M☉)",
          "Significance",
          "Mass / orbit flags",
        ]}
        cells={(r) => (
          <>
            <td>
              <Link href={"/source/" + r.source_id + "#binary"}>{r.source_id}</Link>
            </td>
            <td>{orbitLabels[r.solution_type]}</td>
            <td>
              {fmt(r.period)} ± {fmt(r.period_error)}
            </td>
            <td>{fmt(r.m2_lower)}</td>
            <td>{fmt(r.significance)}</td>
            <td>
              {r.flag || "clear"} / {r.flags}
            </td>
          </>
        )}
      />
    </div>
  );
}
