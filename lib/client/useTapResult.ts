"use client";

import { useEffect, useState } from "react";
import type { TableResult } from "../types";
import type { LoadState } from "./useSourceData";
import { skySampleQuery } from "./sky-samples";

export function useTapResult(query: string | null) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<LoadState<TableResult>>({ state: "idle" });
  useEffect(() => {
    if (query === null) return;
    const controller = new AbortController();
    setResult({ state: "loading" });
    skySampleQuery(Object.fromEntries(new URLSearchParams(query)), controller.signal).then(
      (data) => { if (!controller.signal.aborted) setResult({ state: "done", data }); },
      (error: Error) => { if (!controller.signal.aborted) setResult({ state: "error", error: error.message }); },
    );
    return () => controller.abort();
  }, [query, attempt]);
  return { result, retry: () => setAttempt((n) => n + 1) };
}
