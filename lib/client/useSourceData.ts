"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DatalinkResult, Row, TableResult } from "../types";
import { firstRow, rowsAsObjects } from "../types";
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
export function wantedProducts(flags: Row | null, gs: Row | null): string[] {
  if (!flags) {
    return ["EPOCH_PHOTOMETRY", "MEAN_SPECTRUM_XP", "MEAN_SPECTRUM_RVS", "EPOCH_PARAMETERS_RVS_SINGLE", "MCMC_GSP_PHOT"];
  }
  const out: string[] = [];
  if (truthy(flags.has_epoch_photometry)) out.push("EPOCH_PHOTOMETRY");
  if (truthy(flags.has_xp)) out.push("MEAN_SPECTRUM_XP");
  if (truthy(flags.has_rvs)) out.push("MEAN_SPECTRUM_RVS");
  if (truthy(flags.has_epoch_rv)) {
    out.push("EPOCH_PARAMETERS_RVS_SINGLE");
    if (truthy(gs?.rv_assumed_sb2) || truthy(flags.rv_assumed_sb2)) out.push("EPOCH_PARAMETERS_RVS_DOUBLE");
  }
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

  const loadTable = useCallback(
    (name: string, force = false) => {
      const key = `t:${name}`;
      if (started.current.has(key) && !force) return;
      started.current.add(key);
      const signal = abort.current?.signal;
      setTables((s) => ({ ...s, [name]: { state: "loading" } }));
      tapLimit.current(() =>
        tapQuery({ preset: "table", table: name, id: sourceId }, signal, () =>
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
      dlLimit.current(() => datalink(type, sourceId, signal)).then(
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

  // Stage 1: the main row, the routing flags and the "which tables contain this source" probe.
  useEffect(() => {
    abort.current?.abort();
    abort.current = new AbortController();
    started.current = new Set();
    setTables({});
    setDls({});
    setProbe({ state: "loading" });
    const signal = abort.current.signal;
    loadTable("gaia_source");
    loadTable("all_source_flags");
    tapQuery({ preset: "probe", id: sourceId }, signal, () => setProbe({ state: "loading", slow: true })).then(
      (res) => {
        const counts: Record<string, number> = {};
        for (const r of rowsAsObjects(res)) counts[String(r.table_name)] = Number(r.n);
        setProbe({ state: "done", data: counts });
      },
      (e: Error) => {
        if (!signal.aborted) setProbe({ state: "error", error: e.message });
      },
    );
    return () => abort.current?.abort();
  }, [sourceId, loadTable]);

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
  useEffect(() => {
    if (flagsState?.state !== "done") return;
    const flags = firstRow(flagsState.data);
    const gs = gsState?.state === "done" ? firstRow(gsState.data) : null;
    if (!flags && gsState?.state !== "done") return;
    if (!flags && !gs) return; // source is in neither table: nothing to fetch
    wantedProducts(flags, gs).forEach((t) => loadDatalink(t));
  }, [flagsState, gsState, loadDatalink]);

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
  };
}
