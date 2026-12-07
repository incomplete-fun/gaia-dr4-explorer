"use client";

import { useEffect, useState } from "react";

// Static background samples drawn from gaiadr4.gaia_source (random_index subsets), shipped in /public/bg.
const cache: Record<string, Promise<unknown>> = {};

export function useBackground<T>(name: "hrd" | "kiel" | "sky" | "kin" | "quality" | "flame" | "vari"): T | null {
  const [data, setData] = useState<T | null>(null);
  useEffect(() => {
    cache[name] ??= fetch(`/bg/${name}.json`).then((r) => r.json());
    let alive = true;
    cache[name].then((d) => alive && setData(d as T));
    return () => {
      alive = false;
    };
  }, [name]);
  return data;
}

export type HrdBg = { bp_rp: (number | null)[]; mg: (number | null)[] };
export type KielBg = { teff: number[]; logg: (number | null)[]; mh: (number | null)[] };
export type SkyBg = { bin: number; n: number; cells: [number, number, number][] };
export type KinBg = { n: number; U: number[]; V: number[]; vR: number[]; vphi: number[]; vz: number[] };
export type QualityBg = { n: number; g: number[]; ruwe: number[]; parallax_error: (number | null)[] };
export type FlameBg = { n: number; teff: number[]; loglum: number[] };
export type VariBg = {
  rrl: { logp: number[]; amp: number[]; cls: string[] };
  cep: { logp: number[]; amp: number[]; cls: string[] };
  lpv: { logp: number[]; amp: number[] };
};
