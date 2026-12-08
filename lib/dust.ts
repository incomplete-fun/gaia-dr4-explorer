import { median,num } from "./astro";
import { validPosition } from "./search";
import type { Row } from "./types";
export const DUST_LIMIT=1000;
export function dustQuery(sp:URLSearchParams) {
  const ra=num(sp.get("ra")), dec=num(sp.get("dec")), r=num(sp.get("radius"));
  if (ra==null || dec==null || !validPosition(ra,dec) || r==null || r<0.001 || r>2) throw new Error("Enter valid coordinates and a radius between 0.001° and 2°.");
  return `SELECT TOP ${DUST_LIMIT+1} g.source_id, a.distance_gspphot, a.distance_gspphot_lower, a.distance_gspphot_upper,
    a.ag_gspphot, a.ag_gspphot_lower, a.ag_gspphot_upper FROM gaiadr4.gaia_source AS g
    JOIN gaiadr4.ap_xp AS a ON g.source_id = a.source_id
    WHERE 1=CONTAINS(POINT(g.ra,g.dec),CIRCLE(${ra},${dec},${r})) AND a.distance_gspphot>0 AND a.ag_gspphot IS NOT NULL
    ORDER BY g.random_index`;
}

export function dustBins(rows:Row[],width:number) {
  const bins = new Map<number,number[]>();
  for (const row of rows) {
    const distance=num(row.distance_gspphot), extinction=num(row.ag_gspphot);
    if (distance==null || distance<=0 || extinction==null) continue;
    const index=Math.floor(distance/width);
    const values=bins.get(index) ?? [];
    values.push(extinction); bins.set(index,values);
  }
  return [...bins].sort(([a],[b])=>a-b).map(([index,v])=>({center:(index+0.5)*width,median:median(v),count:v.length}));
}
