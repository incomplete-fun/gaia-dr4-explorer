"use client";
let page = "";
let requests = new Set<string>();
export function rememberPlotRequest(path:string) {
  if (typeof window==="undefined") return;
  const key=window.location.pathname+window.location.search;
  if (page!==key) {page=key;requests=new Set();}
  const url=new URL(path,window.location.origin);
  url.searchParams.delete("refresh");
  if (url.searchParams.get("preset")!=="probe") requests.add(url.href);
}
export function plotRequests() {
  return page===window.location.pathname+window.location.search ? [...requests] : [];
}
