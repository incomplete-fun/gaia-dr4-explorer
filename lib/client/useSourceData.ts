"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DatalinkResult, Row, TableResult } from "../types";
import { firstRow, rowsAsObjects } from "../types";
import { PROBE_PARTS, probeCounts, probeTables } from "../tables";
import { createLimiter, datalink, tapQuery } from "./api";

export type LoadState<T> =
  | { state: "idle" }
  | { state: "loading"; slow?: boolean }
  | { state: "done"; data: T }
  | { state: "error"; error: string };

export interface SourceData {
  sourceId: string;
  probe: LoadState<Record<string, number>>;
  tables: Record<string, LoadState<TableResult>>;
  datalink: Record<string, LoadState<DatalinkResult>>;
  /** Convenience accessors */
  row: (table: string) => Row | null;
  rows: (table: string) => Row[];
  table: (table: string) => TableResult | null;
  dl: (type: string) => DatalinkResult | null;
  loadTable: (name: string) => void;
  loadDatalink: (type: string) => void;
  /** "Reload all": fetch everything again, asking the server to bypass cached copies (see `refresh`). */
  reloadAll: () => void;
  /** "Load missing": retry only what failed (probe, tables, DataLink products, and panel-local queries via `retry`). */
  loadMissing: () => void;
  /** Bumped by reloadAll; panel-local queries include it in their effect dependencies to start over. */
  gen: number;
  /** True after reloadAll for this source: requests carry refresh=1 so the server re-fetches stale cache entries. */
  refresh: boolean;
  /** Bumped by loadMissing; panel-local queries that failed re-run when it changes (useRetryFailed). */
  retry: number;
}

/** Re-run a panel-local query when the user asks to load missing data and that query had failed. */
export function useRetryFailed(d: SourceData, failed: boolean, rerun: () => void) {
  const seen = useRef(d.retry);
  const latest = useRef({ failed, rerun });
  latest.current = { failed, rerun };
  useEffect(() => {
    if (d.retry === seen.current) return;
    seen.current = d.retry;
    if (latest.current.failed) latest.current.rerun();
  }, [d.retry]);
}

/** Whether a catalogue table is still on its way, finished, failed, or not present for this source. */
export function tableStatus(d: SourceData, name: string): "loading" | "done" | "error" | "absent" {
  const st = d.tables[name];
  if (st?.state === "done") return "done";
  if (st?.state === "error") return "error";
  if (st?.state === "loading") return "loading";
  if (d.probe.state !== "done") return "loading";
  return (d.probe.data[name] ?? 0) > 0 ? "loading" : "absent";
}

export function sourceIsAbsent({ tables, probe }: Pick<SourceData, "tables" | "probe">): boolean {
  return probe.state === "done" && Object.values(probe.data).every((n) => n === 0)
    && ["gaia_source", "all_source_flags"].every((name) => {
      const table = tables[name];
      return table?.state === "done" && table.data.rows.length === 0;
    });
}

// Fetch order after the probe: the tables most of the visualisations depend on come first.
const PRIORITY = [
  "vari_summary",
  "nss_two_body_orbit",
  "ap_xp",
  "ap_class",
  "all_source_astrometry",
  "all_source_photometry",
  "all_source_rvs",
  "xp_summary",
  "synthetic_photometry_gspc",
  "ap_rvs",
  "vari_long_period_variable",
  "vari_rrlyrae",
  "vari_cepheid",
  "vari_eclipsing_binary",
  "vari_rotation_modulation",
  "vari_classifier_result",
];

export function truthy(v: unknown): boolean {
  if (v === true) return true;
  if (typeof v === "number") return v > 0;
  if (typeof v === "string") return v === "true" || v === "t" || v === "1";
  return false;
}

/** DataLink products to request, derived from the all_source_flags row (or everything if unknown). */
export function wantedProducts(flags: Row | null, gs: Row | null, rvs: Row | null = null): string[] {
  const double = truthy(gs?.rv_assumed_sb2) || truthy(flags?.rv_assumed_sb2) || truthy(rvs?.rv_assumed_sb2)
    || Number(gs?.fraction_double_lined) > 0 || Number(rvs?.fraction_double_lined) > 0;
  const doubleProducts = double ? ["EPOCH_PARAMETERS_RVS_DOUBLE"] : [];
  if (!flags) {
    return ["EPOCH_PHOTOMETRY", "MEAN_SPECTRUM_XP", "MEAN_SPECTRUM_RVS", "EPOCH_PARAMETERS_RVS_SINGLE", "MCMC_GSP_PHOT", ...doubleProducts];
  }
  const out: string[] = [];
  if (truthy(flags.has_epoch_photometry)) out.push("EPOCH_PHOTOMETRY");
  if (truthy(flags.has_xp)) out.push("MEAN_SPECTRUM_XP");
  if (truthy(flags.has_rvs)) out.push("MEAN_SPECTRUM_RVS");
  if (truthy(flags.has_epoch_rv)) out.push("EPOCH_PARAMETERS_RVS_SINGLE");
  out.push(...doubleProducts);
  if (truthy(flags.has_mcmc_gspphot)) out.push("MCMC_GSP_PHOT");
  if (truthy(flags.has_epoch_xp)) out.push("EPOCH_SPECTRUM_XP");
  if (truthy(flags.has_epoch_rvs)) out.push("EPOCH_SPECTRUM_RVS");
  if (truthy(flags.has_epoch_astrometry)) out.push("EPOCH_ASTROMETRY");
  if (flags.phot_variable_flag === "VARIABLE") out.push("EPOCH_FLAGS_VARI");
  if (truthy(flags.non_single_star)) out.push("EPOCH_FLAGS_NSS");
  return out;
}

export function useSourceData(sourceId: string): SourceData {
  const [probe, setProbe] = useState<LoadState<Record<string, number>>>({ state: "idle" });
  const [tables, setTables] = useState<Record<string, LoadState<TableResult>>>({});
  const [dls, setDls] = useState<Record<string, LoadState<DatalinkResult>>>({});
  const tapLimit = useRef(createLimiter(4));
  const dlLimit = useRef(createLimiter(3));
  const abort = useRef<AbortController | null>(null);
  const started = useRef<Set<string>>(new Set());
  const [gen, setGen] = useState(0);
  const [retry, setRetry] = useState(0);
  // The source a "Reload all" was requested for; requests for it carry refresh=1 until another source is opened.
  const refreshFor = useRef<string | null>(null);
  const fresh = () => refreshFor.current === sourceId;

  const loadTable = useCallback(
    (name: string, force = false) => {
      const key = `t:${name}`;
      if (started.current.has(key) && !force) return;
      started.current.add(key);
      const signal = abort.current?.signal;
      setTables((s) => ({ ...s, [name]: { state: "loading" } }));
      tapLimit.current(() =>
        tapQuery({ preset: "table", table: name, id: sourceId, ...(fresh() ? { refresh: "1" } : {}) }, signal, () =>
          setTables((s) => ({ ...s, [name]: { state: "loading", slow: true } })),
        ),
      ).then(
        (data) => setTables((s) => ({ ...s, [name]: { state: "done", data } })),
        (e: Error) => {
          if (signal?.aborted) return;
          started.current.delete(key);
          setTables((s) => ({ ...s, [name]: { state: "error", error: e.message } }));
        },
      );
    },
    [sourceId],
  );

  const loadDatalink = useCallback(
    (type: string, force = false) => {
      const key = `d:${type}`;
      if (started.current.has(key) && !force) return;
      started.current.add(key);
      const signal = abort.current?.signal;
      setDls((s) => ({ ...s, [type]: { state: "loading" } }));
      dlLimit.current(() => datalink(type, sourceId, signal, fresh())).then(
        (data) => setDls((s) => ({ ...s, [type]: { state: "done", data } })),
        (e: Error) => {
          if (signal?.aborted) return;
          started.current.delete(key);
          setDls((s) => ({ ...s, [type]: { state: "error", error: e.message } }));
        },
      );
    },
    [sourceId],
  );

  const runProbe = useCallback(() => {
    const signal = abort.current?.signal;
    setProbe({ state: "loading" });
    const refresh: Record<string, string> = refreshFor.current === sourceId ? { refresh: "1" } : {};
    let settled = false;
    Promise.all(Array.from({ length: PROBE_PARTS }, async (_, part) => {
      const res = await tapQuery({ preset: "probe", id: sourceId, part: String(part), ...refresh }, signal, () => {
        if (!signal?.aborted && !settled) setProbe({ state: "loading", slow: true });
      });
      return probeCounts(res, probeTables(part));
    })).finally(() => { settled = true; }).then((parts) => {
      if (!signal?.aborted) setProbe({ state: "done", data: Object.assign({}, ...parts) });
    }).catch((e: Error) => {
      if (!signal?.aborted) setProbe({ state: "error", error: e.message });
    });
  }, [sourceId]);

  // Stage 1: the main row, the routing flags and the "which tables contain this source" probe.
  // Re-runs from scratch on "Reload all" (gen).
  useEffect(() => {
    abort.current?.abort();
    abort.current = new AbortController();
    started.current = new Set();
    setTables({});
    setDls({});
    loadTable("gaia_source");
    loadTable("all_source_flags");
    if (window.location.hash.split("?")[0] === "#binary") {
      loadTable("bh_two_body_orbit");
      loadTable("nss_two_body_orbit");
    }
    runProbe();
    return () => abort.current?.abort();
  }, [sourceId, loadTable, runProbe, gen]);

  // Stage 2: every table the probe found, in priority order.
  useEffect(() => {
    if (probe.state !== "done") return;
    const present = Object.entries(probe.data)
      .filter(([, n]) => n > 0)
      .map(([t]) => t);
    present.sort((a, b) => {
      const ia = PRIORITY.indexOf(a);
      const ib = PRIORITY.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    present.forEach((t) => loadTable(t));
  }, [probe, loadTable]);

  // Stage 2b: DataLink products, once the flags tell us what exists.
  const flagsState = tables["all_source_flags"];
  const gsState = tables["gaia_source"];
  const rvsState = tables["all_source_rvs"];
  useEffect(() => {
    if (flagsState?.state !== "done") return;
    const flags = firstRow(flagsState.data);
    const gs = gsState?.state === "done" ? firstRow(gsState.data) : null;
    if (!flags && gsState?.state !== "done") return;
    if (!flags && !gs) return; // source is in neither table: nothing to fetch
    const rvs = rvsState?.state === "done" ? firstRow(rvsState.data) : null;
    wantedProducts(flags, gs, rvs).forEach((t) => loadDatalink(t));
  }, [flagsState, gsState, rvsState, loadDatalink]);

  const get = (name: string) => {
    const s = tables[name];
    return s?.state === "done" ? s.data : null;
  };

  return {
    sourceId,
    probe,
    tables,
    datalink: dls,
    row: (t) => firstRow(get(t)),
    rows: (t) => rowsAsObjects(get(t)),
    table: get,
    dl: (t) => {
      const s = dls[t];
      return s?.state === "done" ? s.data : null;
    },
    loadTable: (n) => loadTable(n, true),
    loadDatalink: (t) => loadDatalink(t, true),
    reloadAll: () => {
      refreshFor.current = sourceId;
      setGen((g) => g + 1);
    },
    loadMissing: () => {
      if (probe.state === "error") runProbe();
      for (const [n, st] of Object.entries(tables)) if (st.state === "error") loadTable(n, true);
      for (const [t, st] of Object.entries(dls)) {
        if (st.state === "error" || (st.state === "done" && st.data.truncated)) loadDatalink(t, true);
      }
      setRetry((r) => r + 1);
    },
    gen,
    refresh: refreshFor.current === sourceId,
    retry,
  };
}
