"use client";

import { useEffect, useState } from "react";
import { tapQuery } from "./api";
import { rowsAsObjects, type Row } from "@/lib/types";
import { useRetryFailed, type SourceData } from "./useSourceData";

export interface ConeState {
  state: "idle" | "loading" | "done" | "error";
  rows: Row[];
  slow?: boolean;
  error?: string;
}

/**
 * Gaia DR4 cone search (the server-side "cone" preset, cached like every other query). Follows the
 * page's "Reload all" (d.gen, d.refresh) and "Load missing" (re-runs if it failed) buttons.
 */
export function useCone(d: SourceData, ra: number | null, dec: number | null, rArcmin: number): ConeState {
  const [st, setSt] = useState<ConeState>({ state: "idle", rows: [] });
  const [n, setN] = useState(0);
  const refresh = d.refresh;
  useRetryFailed(d, st.state === "error", () => setN((k) => k + 1));
  useEffect(() => {
    if (ra == null || dec == null) return;
    const ctl = new AbortController();
    setSt({ state: "loading", rows: [] });
    const p: Record<string, string> = { preset: "cone", ra: ra.toFixed(8), dec: dec.toFixed(8), r: (rArcmin / 60).toFixed(5) };
    if (refresh) p.refresh = "1";
    tapQuery(p, ctl.signal, () =>
      setSt((s) => (s.state === "loading" ? { ...s, slow: true } : s)),
    ).then(
      (t) => setSt({ state: "done", rows: rowsAsObjects(t) }),
      (e: Error) => !ctl.signal.aborted && setSt({ state: "error", rows: [], error: e.message }),
    );
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ra, dec, rArcmin, n, d.gen]);
  return st;
}
