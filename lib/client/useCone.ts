"use client";

import { useEffect, useState } from "react";
import { tapQuery } from "./api";
import { rowsAsObjects, type Row } from "@/lib/types";

export interface ConeState {
  state: "idle" | "loading" | "done" | "error";
  rows: Row[];
  slow?: boolean;
  error?: string;
}

/** Gaia DR4 cone search (the server-side "cone" preset, cached like every other query). */
export function useCone(ra: number | null, dec: number | null, rArcmin: number): ConeState {
  const [st, setSt] = useState<ConeState>({ state: "idle", rows: [] });
  useEffect(() => {
    if (ra == null || dec == null) return;
    const ctl = new AbortController();
    setSt({ state: "loading", rows: [] });
    tapQuery({ preset: "cone", ra: ra.toFixed(8), dec: dec.toFixed(8), r: (rArcmin / 60).toFixed(5) }, ctl.signal, () =>
      setSt((s) => (s.state === "loading" ? { ...s, slow: true } : s)),
    ).then(
      (t) => setSt({ state: "done", rows: rowsAsObjects(t) }),
      (e: Error) => !ctl.signal.aborted && setSt({ state: "error", rows: [], error: e.message }),
    );
    return () => ctl.abort();
  }, [ra, dec, rArcmin]);
  return st;
}
