"use client";
import { useEffect, useState, type ReactNode } from "react";
import { datalink } from "@/lib/client/api";
import type { LoadState } from "@/lib/client/useSourceData";
import type { DatalinkResult } from "@/lib/types";
import { Gate } from "../ui";

export function Product({
  id,
  type,
  children,
}: {
  id: string;
  type: string;
  children: (data: DatalinkResult) => ReactNode;
}) {
  const [attempt, setAttempt] = useState(0),
    [result, setResult] = useState<LoadState<DatalinkResult>>({ state: "loading" });
  useEffect(() => {
    const ctl = new AbortController();
    setResult({ state: "loading" });
    datalink(type, id, ctl.signal).then(
      (data) => {
        if (!ctl.signal.aborted) setResult({ state: "done", data });
      },
      (e) => {
        if (!ctl.signal.aborted) setResult({ state: "error", error: e.message });
      },
    );
    return () => ctl.abort();
  }, [id, type, attempt]);
  return (
    <Gate st={result} label={type} onRetry={() => setAttempt((n) => n + 1)}>
      {children}
    </Gate>
  );
}
