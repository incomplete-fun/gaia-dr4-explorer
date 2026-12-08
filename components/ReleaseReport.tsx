"use client";
import { useTapResult } from "@/lib/client/useTapResult";
import { fmt, num } from "@/lib/astro";
import { epochPosition, skyOffset } from "@/lib/release-report";
import { rowsAsObjects, type Row } from "@/lib/types";
import Plot from "./Plot";
import { Gate } from "./ui";

function measurement(row: Row, prefix: string, key: string) {
  const value = num(row[prefix + key]);
  const snr = num(row[prefix + "phot_g_mean_flux_over_error"]);
  const error = key === "phot_g_mean_mag" ? (snr && snr > 0 ? 2.5 / Math.LN10 / snr : null) : num(row[prefix + key + "_error"]);
  return { value, error };
}

export function ReleaseReport({ dr3, selected }: { dr3: string; selected: string }) {
  const { result, retry } = useTapResult("preset=release-report&id=" + dr3);
  return <section><h3>DR3 to DR4 change report</h3><Gate st={result} onRetry={retry} label="Comparing releases">{table => {
    const rows = rowsAsObjects(table);
    const row = rows.find(r => String(r.source_id) === selected);
    if (!row) return <p>Measurements unavailable for this match.</p>;
    const origin = epochPosition(row, "a_");
    const points = rows.flatMap(r => {
      const pos = epochPosition(r, "b_");
      return pos && origin ? [{ ...skyOffset(pos, origin), id: String(r.source_id) }] : [];
    });
    return <><p>Gaia DR3 {dr3} → Gaia DR4 {selected}</p>
      <div className="table-wrap"><table className="data"><thead><tr>{["Measurement", "DR3 ± σ", "DR4 ± σ", "DR4 − DR3"].map(s => <th key={s}>{s}</th>)}</tr></thead>
      <tbody>{[["parallax", "Parallax (mas)"], ["pmra", "East motion (mas/yr)"], ["pmdec", "North motion (mas/yr)"], ["phot_g_mean_mag", "G (mag)"]].map(([key, label]) => {
        const a = measurement(row, "a_", key), b = measurement(row, "b_", key);
        return <tr key={key}><th>{label}</th>{[a,b].map((m,i) => <td key={i}>{fmt(m.value, 7)} ± {fmt(m.error, 4)}</td>)}
          <td>{a.value != null && b.value != null ? fmt(b.value - a.value, 5) : "—"}</td></tr>;
      })}</tbody></table></div>
      {points.length ? <Plot data={[{ mode:"markers", x:[0], y:[0], marker:{symbol:"cross",size:15}, name:"DR3 at J2017.5" },
        { mode:"markers", x:points.map(p=>p.east), y:points.map(p=>p.north), text:points.map(p=>p.id), name:"DR4 candidates",
          marker:{symbol:"circle-open",size:points.map(p=>p.id === selected ? 17 : 9)}, hovertemplate:"%{text}<extra></extra>" }]}
        layout={{ xaxis:{title:{text:"East offset (arcsec)"},autorange:"reversed"}, yaxis:{title:{text:"North offset (arcsec)"},scaleanchor:"x"} }} />
        : <p>Insufficient astrometry for a common-epoch sky overlay.</p>}
      <p className="note">Positions use linear proper motion to J2017.5. G uncertainties use the published flux signal-to-noise ratio. The two releases share observations.</p>
    </>;
  }}</Gate></section>;
}
