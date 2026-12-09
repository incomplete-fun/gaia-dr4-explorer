"use client";
import { useEffect, useRef, useState } from "react";
export function useFitWorker<T>() {
  const active = useRef<Worker | null>(null),
    [running, setRunning] = useState(false),
    [result, setResult] = useState<T>(),
    [error, setError] = useState("");
  useEffect(
    () => () => {
      active.current?.terminate();
    },
    [],
  );
  function run(factory: () => Worker, payload: unknown) {
    active.current?.terminate();
    setResult(undefined);
    setError("");
    setRunning(true);
    try {
      const worker = factory();
      active.current = worker;
      const finish = () => {
        worker.terminate();
        active.current = null;
        setRunning(false);
      };
      worker.onmessage = (e) => {
        if (active.current !== worker) return;
        if (e.data.error) setError(e.data.error);
        else setResult(e.data.value);
        finish();
      };
      worker.onerror = (e) => {
        if (active.current === worker) {
          setError(e.message || "The fit failed.");
          finish();
        }
      };
      worker.postMessage(payload);
    } catch (e) {
      active.current?.terminate();
      active.current = null;
      setError((e as Error).message);
      setRunning(false);
    }
  }
  return { run, running, result, error };
}
