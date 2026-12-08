"use client";

import { useAnalysisValue } from "@/lib/client/analysisView";
import type { SourceData } from "@/lib/client/useSourceData";
import type { TableResult } from "@/lib/types";
import { DR4_TABLES } from "@/lib/tables";
import { Card, DownloadButtons, ErrorLine, Loading, ProductNotice, RecordTable, RowsTable, download } from "../ui";

/** The full export becomes available when the probe and all expected table loads have finished. */
export function catalogueExport(d: SourceData): Record<string, TableResult> | null {
  if (d.probe.state !== "done") return null;
  const tables: Record<string, TableResult> = {};
  for (const [name, count] of Object.entries(d.probe.data)) {
    if (count === 0) continue;
    const table = d.table(name);
    if (!table) return null;
    tables[name] = table;
  }
  return Object.keys(tables).length ? tables : null;
}

export default function Tables({ d }: { d: SourceData }) {
  const [q, setQ] = useAnalysisValue("tableFilter", "");
  const counts = d.probe.state === "done" ? d.probe.data : null;
  const present = DR4_TABLES.filter((t) => (counts ? (counts[t.name] ?? 0) > 0 : d.tables[t.name]?.state === "done" && (d.table(t.name)?.rows.length ?? 0) > 0));
  const dlTypes = Object.keys(d.datalink);
  const all = catalogueExport(d);

  return (
    <div className="grid">
      <Card
        title="Catalogue tables containing this source"
        hint={
          counts
            ? `${present.length} of ${DR4_TABLES.length} DR4 tables with a source_id column contain this source (one UNION ALL COUNT probe).`
            : d.probe.state === "error" ? "The catalogue table search failed." : "Probing every DR4 table…"
        }
        className="span-12"
        right={
          <>
            <input className="filter-input" placeholder="Filter columns by name or description…" value={q} onChange={(e) => setQ(e.target.value)} />
            <button
              className="small"
              disabled={!all}
              title={all ? undefined : "Available when the catalogue search and every matching table have loaded."}
              onClick={() => {
                if (all) download(`gaia_dr4_${d.sourceId}_tables.json`, JSON.stringify(all), "application/json");
              }}
            >
              Download all (JSON)
            </button>
          </>
        }
      >
        {d.probe.state === "loading" && <Loading label="Probing all DR4 tables" slow={d.probe.slow} />}
        {present.map((t) => {
          const st = d.tables[t.name];
          const tab = d.table(t.name);
          return (
            <details key={t.name} className="raw" open={!!q && !!tab}>
              <summary>
                <span className="mono">{t.name}</span>
                <span className="meta">
                  {t.category} · {counts?.[t.name] ?? tab?.rows.length ?? "?"} row(s) · {t.ncols} columns — {t.description}
                </span>
              </summary>
              {st?.state === "loading" && <Loading label={`Loading ${t.name}`} slow={st.slow} />}
              {st?.state === "error" && <ErrorLine error={st.error} onRetry={() => d.loadTable(t.name)} />}
              {!st && (
                <button className="small" onClick={() => d.loadTable(t.name)}>
                  Load
                </button>
              )}
              {tab && (
                <>
                  <div className="controls" style={{ margin: "4px 0 8px" }}>
                    <DownloadButtons table={tab} base={`gaia_dr4_${d.sourceId}_${t.name}`} />
                  </div>
                  {tab.rows.length === 1 ? <RecordTable table={tab} filter={q} /> : <RowsTable table={tab} />}
                </>
              )}
            </details>
          );
        })}
      </Card>

      <Card title="DataLink products" hint="Epoch and spectral products from the Gaia data server (DATAMODEL_GAIA layout)." className="span-12">
        {!dlTypes.length && <div className="empty">No DataLink products requested yet.</div>}
        {dlTypes.map((type) => {
          const st = d.datalink[type];
          return (
            <details key={type} className="raw">
              <summary>
                <span className="mono">{type}</span>
                <span className="meta">
                  {st.state === "done" ? `${st.data.tables.length} file(s), ${st.data.tables.reduce((s, t) => s + t.rows.length, 0)} rows${st.data.truncated ? " (partial)" : ""}` : st.state}
                </span>
              </summary>
              {st.state === "loading" && <Loading label={`Loading ${type}`} />}
              {st.state === "error" && <ErrorLine error={st.error} onRetry={() => d.loadDatalink(type)} />}
              {st.state === "done" && st.data.truncated && <ProductNotice data={st.data} onRetry={() => d.loadDatalink(type)} />}
              {st.state === "done" &&
                st.data.tables.map((t, i) => (
                  <div key={i} style={{ marginBottom: 12 }}>
                    <div className="controls" style={{ margin: "4px 0 8px" }}>
                      <span className="mono">{t.file}</span>
                      <DownloadButtons table={t} base={`gaia_dr4_${d.sourceId}_${type.toLowerCase()}_${i}`} />
                    </div>
                    <RowsTable table={t} max={200} />
                  </div>
                ))}
            </details>
          );
        })}
      </Card>

      <Card title="Not present" hint="DR4 tables that do not contain this source." className="span-12">
        <p className="note">{counts ? DR4_TABLES.filter((t) => !(counts[t.name] > 0)).map((t) => t.name).join(", ") : "—"}</p>
      </Card>
    </div>
  );
}
