"use client";

import { useMemo, useState } from "react";
import type { LoadState } from "@/lib/client/useSourceData";
import type { Column, TableResult } from "@/lib/types";
import { fmt } from "@/lib/astro";

export function Card({
  title,
  hint,
  className = "span-12",
  right,
  children,
}: {
  title: string;
  hint?: React.ReactNode;
  className?: string;
  right?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className={`card ${className}`}>
      <div className="card-head">
        <div>
          <h2>{title}</h2>
          {hint && <p className="hint">{hint}</p>}
        </div>
        {right && <div className="controls">{right}</div>}
      </div>
      {children}
    </section>
  );
}

export function Loading({ label = "Loading", slow }: { label?: string; slow?: boolean }) {
  return (
    <div className="status">
      <span className="spinner" />
      {label}
      {slow ? " — the archive queued the query; still working…" : "…"}
    </div>
  );
}

export function ErrorLine({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <div className="status error">
      <span>✕ {error}</span>
      {onRetry && (
        <button className="small" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

/** Render children only when the load state is done; otherwise show progress / error / absence. */
export function Gate<T>({
  st,
  label,
  onRetry,
  absent,
  children,
}: {
  st: LoadState<T> | undefined;
  label: string;
  onRetry?: () => void;
  absent?: React.ReactNode;
  children: (data: T) => React.ReactNode;
}) {
  if (!st || st.state === "idle") return absent ? <div className="empty">{absent}</div> : null;
  if (st.state === "loading") return <Loading label={`Loading ${label}`} slow={st.slow} />;
  if (st.state === "error") return <ErrorLine error={`${label}: ${st.error}`} onRetry={onRetry} />;
  return (
    <>
      <ProductNotice data={st.data} onRetry={onRetry} />
      {children(st.data)}
    </>
  );
}

export function ProductNotice({ data, onRetry }: { data: unknown; onRetry?: () => void }) {
  const dl = data as { truncated?: boolean; source?: string; coverage?: string; tables?: Array<{ file?: string; rows: unknown[] }> } | null;
  if (dl?.truncated) {
    return <ErrorLine error="Gaia DataLink truncated this product. Only the returned rows are available." onRetry={onRetry} />;
  }
  if (!dl || dl.source !== "cdn") return null;
  const file = dl.tables?.find((t) => t.file)?.file;
  const empty = !dl.tables?.some((t) => t.rows.length);
  if (empty) {
    return (
      <p className="note">
        {dl.coverage
          ? `DataLink could not supply this product. ESA's bulk-download sample (${dl.coverage}) has no rows for this source. Retry later for the full product.`
          : "DataLink could not supply this product. ESA's bulk-download repository has no rows for this source."}
      </p>
    );
  }
  return (
    <p className="note">
      Read from ESA&apos;s Gaia DR4 bulk-download files
      {file ? (
        <>
          {" "}
          (
          <a href={file} target="_blank" rel="noreferrer">
            {file.split("/").pop()}
          </a>
          , byte-range access)
        </>
      ) : null}{" "}
      {(data as {type?:string}).type === "RESIDUAL_IMAGE" ? "using the published image array." : "because DataLink could not supply this product."}
    </p>
  );
}

export function Tile({ k, v, unit, e, title, inspect, expanded }: {
  k: string; v: React.ReactNode; unit?: string; e?: React.ReactNode; title?: string; inspect?: () => void; expanded?: boolean;
}) {
  const body = <>
    <span className="k">{k}{inspect && " ⓘ"}</span>
    <span className="v">{v}{unit && <small>{unit}</small>}</span>
    {e && <span className="e">{e}</span>}
  </>;
  return inspect ? <button type="button" className="tile" onClick={inspect} aria-label={`Inspect ${k} measurement`}
    aria-expanded={expanded} aria-controls="measurement-origin" title={`Inspect ${k} origin and uncertainty`}>{body}</button>
    : <div className="tile" title={title}>{body}</div>;
}

export function KV({ items }: { items: Array<[React.ReactNode, React.ReactNode] | null | false | undefined> }) {
  return (
    <dl className="kv">
      {items.filter(Boolean).map((it, i) => {
        const [k, v] = it as [React.ReactNode, React.ReactNode];
        return (
          <div key={i} style={{ display: "contents" }}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        );
      })}
    </dl>
  );
}

function cellText(v: unknown, c?: Column): string {
  if (v == null) return "—";
  if (Array.isArray(v)) {
    const s = v.map((x) => (x == null ? "null" : typeof x === "number" ? fmt(x, 6) : String(x))).join(", ");
    return `[${s.length > 160 ? s.slice(0, 160) + "…" : s}]`;
  }
  if (typeof v === "number") return c?.datatype === "double" ? String(v) : fmt(v, 7);
  return String(v);
}

/** Transposed single-row table: one line per column with unit + description. */
export function RecordTable({ table, rowIndex = 0, filter = "" }: { table: TableResult; rowIndex?: number; filter?: string }) {
  const row = table.rows[rowIndex] ?? [];
  const f = filter.trim().toLowerCase();
  return (
    <div className="table-wrap">
      <table className="data">
        <thead>
          <tr>
            <th>Column</th>
            <th style={{ textAlign: "right" }}>Value</th>
            <th>Unit</th>
            <th>Description</th>
          </tr>
        </thead>
        <tbody>
          {table.columns.map((c, i) => {
            if (f && !(c.name.toLowerCase().includes(f) || (c.description ?? "").toLowerCase().includes(f))) return null;
            return (
              <tr key={c.name}>
                <td className="mono">{c.name}</td>
                <td className="num">{cellText(row[i], c)}</td>
                <td className="unit">{c.unit ?? ""}</td>
                <td className="desc">{c.description ?? ""}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Multi-row table with the column list across the top. */
export function RowsTable({ table, max = 500 }: { table: TableResult; max?: number }) {
  return (
    <div className="table-wrap">
      <table className="data">
        <thead>
          <tr>
            {table.columns.map((c) => (
              <th key={c.name} title={`${c.description ?? ""}${c.unit ? ` [${c.unit}]` : ""}`}>
                {c.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.slice(0, max).map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j} className={typeof v === "number" || Array.isArray(v) ? "num" : ""}>
                  {cellText(v, table.columns[j])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {table.rows.length > max && <div className="note">Showing first {max} of {table.rows.length} rows — download for all.</div>}
    </div>
  );
}

export function toCsv(t: TableResult): string {
  const esc = (v: unknown) => {
    if (v == null) return "";
    const s = Array.isArray(v) ? `[${v.map((x) => (x == null ? "" : String(x))).join(" ")}]` : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [t.columns.map((c) => c.name).join(","), ...t.rows.map((r) => r.map(esc).join(","))].join("\n");
}

export function download(name: string, text: string, mime = "text/csv") {
  const blob = new Blob([text], { type: mime });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function DownloadButtons({ table, base }: { table: TableResult; base: string }) {
  return (
    <span style={{ display: "inline-flex", gap: 6 }}>
      <button className="small" onClick={() => download(`${base}.csv`, toCsv(table))}>
        CSV
      </button>
      <button className="small" onClick={() => download(`${base}.json`, JSON.stringify(table), "application/json")}>
        JSON
      </button>
    </span>
  );
}

export function Toggle({ options, value, onChange }: { options: Array<[string, string]>; value: string; onChange: (v: string) => void }) {
  return (
    <span style={{ display: "inline-flex", border: "1px solid var(--border)", borderRadius: 7, overflow: "hidden" }}>
      {options.map(([v, label]) => (
        <button
          key={v}
          className="small"
          style={{
            border: "none",
            borderRadius: 0,
            background: v === value ? "var(--accent)" : "transparent",
            color: v === value ? "#fff" : "var(--text-secondary)",
          }}
          onClick={() => onChange(v)}
        >
          {label}
        </button>
      ))}
    </span>
  );
}

export function useFilter() {
  const [q, setQ] = useState("");
  const input = useMemo(
    () => <input className="filter-input" placeholder="Filter columns by name or description…" value={q} onChange={(e) => setQ(e.target.value)} />,
    [q],
  );
  return [q, input] as const;
}
