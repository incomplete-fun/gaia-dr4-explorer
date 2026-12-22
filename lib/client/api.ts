"use client";

import type { DatalinkResult, TableResult } from "../types";
import { rememberPlotRequest } from "./plot-requests";

type Envelope<T> = { status: "done"; result: T } | { status: "pending"; job: string | null } | { status: "error"; error: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getJson<T>(url: string, signal?: AbortSignal): Promise<{ http: number; body: Envelope<T> }> {
  // A "reload" request must not be answered from the browser's HTTP cache either.
  const res = await fetch(url, { signal, cache: /[?&]refresh=1\b/.test(url) ? "no-store" : "default" });
  let body: Envelope<T>;
  try {
    body = (await res.json()) as Envelope<T>;
  } catch {
    body = { status: "error", error: `HTTP ${res.status} from ${new URL(url, location.href).pathname}` };
  }
  return { http: res.status, body };
}

/**
 * Run a TAP preset through /api/tap. The server waits a few seconds; if the job is still running it
 * hands back a job id which we keep polling. Transient upstream failures (503 overload) are retried.
 */
export async function tapQuery(params: Record<string, string>, signal?: AbortSignal, onPending?: () => void): Promise<TableResult> {
  rememberPlotRequest("/api/tap?"+new URLSearchParams(params));
  // The archive aborts jobs that exceed its execution-time cap when it is overloaded; those usually succeed on a retry.
  for (let attempt = 0; ; attempt++) {
    try {
      return await tapQueryOnce(params, signal, onPending);
    } catch (e) {
      const msg = (e as Error).message ?? "";
      if (signal?.aborted || attempt >= 2 || !/execution time|aborted|cancell?(ed|ing)|timed? ?out/i.test(msg)) throw e;
      onPending?.();
      await sleep(3000 * (attempt + 1));
    }
  }
}

async function tapQueryOnce(params: Record<string, string>, signal?: AbortSignal, onPending?: () => void): Promise<TableResult> {
  const qs = new URLSearchParams(params);
  const deadline = Date.now() + 8 * 60_000;
  let attempt = 0;
  while (Date.now() < deadline) {
    const { http, body } = await getJson<TableResult>(`/api/tap?${qs}`, signal);
    if (body.status === "done") return body.result;
    if (body.status === "pending") {
      onPending?.();
      if (body.job) return pollJob(body.job, deadline, signal);
      // A request owns the submission. Poll the same preset until ESA assigns a job ID.
      qs.set("poll", "1");
      await sleep(1000);
      continue;
    }
    if ((http === 503 || http === 502 || http === 504) && attempt < 4) {
      attempt++;
      await sleep(1500 * 2 ** attempt + Math.random() * 1000);
      continue;
    }
    throw new Error(body.error);
  }
  throw new Error("The archive did not finish the query within 8 minutes.");
}

async function pollJob(job: string, deadline: number, signal?: AbortSignal): Promise<TableResult> {
  let failures = 0;
  while (Date.now() < deadline) {
    const { http, body } = await getJson<TableResult>(`/api/tap?job=${encodeURIComponent(job)}`, signal);
    if (body.status === "done") return body.result;
    if (body.status === "error") {
      if ((http === 503 || http === 502 || http === 504) && failures++ < 5) {
        await sleep(2000 * failures);
        continue;
      }
      throw new Error(body.error);
    }
    await sleep(500);
  }
  throw new Error("The archive did not finish the query within 8 minutes.");
}

/** `refresh`: ask the server to re-fetch cached copies older than a few minutes ("Reload all"). */
export async function datalink(type: string, id: string, signal?: AbortSignal, refresh = false): Promise<DatalinkResult> {
  rememberPlotRequest("/api/datalink?"+new URLSearchParams({type,id}));
  let attempt = 0;
  for (;;) {
    const { http, body } = await getJson<DatalinkResult>(
      // Version the URL to bypass HTTP responses cached before VOTable status validation.
      `/api/datalink?v=${type === "MEAN_SPECTRUM_XP" ? 3 : 2}&type=${encodeURIComponent(type)}&id=${encodeURIComponent(id)}${refresh ? "&refresh=1" : ""}`,
      signal,
    );
    if (body.status === "done") return body.result;
    if (body.status === "error" && (http === 502 || http === 504) && attempt < 2) {
      attempt++;
      await sleep(2000 * attempt);
      continue;
    }
    throw new Error(body.status === "error" ? body.error : "Unexpected response");
  }
}

export interface Dr3Xp {
  dr3_source_id: string;
  found: boolean;
  wavelength: number[];
  flux: number[];
  flux_error: number[];
  source: string;
}

/** Gaia DR3 sampled mean XP spectrum from the GAVO mirror (see app/api/dr3xp). */
export async function dr3Xp(dr3Id: string, signal?: AbortSignal, refresh = false): Promise<Dr3Xp> {
  rememberPlotRequest("/api/dr3xp?id="+encodeURIComponent(dr3Id));
  const { body } = await getJson<Dr3Xp>(`/api/dr3xp?id=${encodeURIComponent(dr3Id)}${refresh ? "&refresh=1" : ""}`, signal);
  if (body.status === "done") return body.result;
  throw new Error(body.status === "error" ? body.error : "Unexpected response");
}

/** Simple promise pool so we never flood the (already busy) archive. */
export function createLimiter(max: number) {
  let active = 0;
  const queue: Array<() => void> = [];
  const next = () => {
    if (active >= max || !queue.length) return;
    active++;
    queue.shift()!();
  };
  return function run<T>(fn: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      queue.push(() => {
        fn()
          .then(resolve, reject)
          .finally(() => {
            active--;
            next();
          });
      });
      next();
    });
  };
}
