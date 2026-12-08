"use client";

import { useSyncExternalStore } from "react";

const changed = "gaia-analysis-view";
const current = () => window.location.hash;
const server = () => "";

function subscribe(update: () => void) {
  for (const event of [changed, "hashchange", "popstate"]) window.addEventListener(event, update);
  return () => { for (const event of [changed, "hashchange", "popstate"]) window.removeEventListener(event, update); };
}

function parts(hash: string) {
  const [tab, query] = hash.slice(1).split("?", 2);
  return { tab: tab || "overview", params: new URLSearchParams(query) };
}

/** Preserve legacy #tab links and store analysis choices alongside the tab. */
export function changeView(hash: string, key: string, value: string, fallback: string) {
  const { tab, params } = parts(hash);
  if (key !== "tab") {
    if (value === fallback) params.delete(key);
    else params.set(key, value);
  }
  const query = params.toString();
  return `#${key === "tab" ? value : tab}${query ? "?" + query : ""}`;
}

export function useAnalysisValue(key: string, fallback: string, allowed?: readonly string[] | ((v: string) => boolean)): [string, (next: string) => void] {
  const hash = useSyncExternalStore(subscribe, current, server);
  const { tab, params } = parts(hash);
  const raw = key === "tab" ? tab : params.get(key);
  const valid = raw !== null && raw.length <= 160 && (!allowed || (typeof allowed === "function" ? allowed(raw) : allowed.includes(raw)));
  return [valid ? raw : fallback, (next) => {
    const hash = changeView(current(), key, next, fallback);
    if (hash !== current()) {
      window.history.replaceState(null, "", hash);
      window.dispatchEvent(new Event(changed));
    }
  }];
}
