"use client";

import { fmt } from "@/lib/astro";
import { useTapResult } from "@/lib/client/useTapResult";
import type { SourceData } from "@/lib/client/useSourceData";
import { tableStatus } from "@/lib/client/useSourceData";
import { archiveFlag, gFlagComparison, quantities, supplier, type Quantity } from "@/lib/provenance";
import { DR4_TABLE_NAMES } from "@/lib/tables";
import type { Row } from "@/lib/types";
import { Card, Gate, KV, RecordTable, RowsTable } from "../ui";

const model = "https://gea.esac.esa.int/archive/documentation/GDR4/Gaia_archive/chap_datamodel/sec_dm_main_source_catalogue/ssec_dm_gaia_source.html";
const issues = "https://gea.esac.esa.int/archive/documentation/GDR4/Catalogue_consolidation/chap_cu9cva/sec_cu9cva_coin/ssec_cu9cva_coin_issues.html";
const modules: Record<string, string> = {
  all_source_astrometry: "Single-star astrometry", all_source_photometry: "PhotPipe mean photometry",
  all_source_rvs: "RVS multi-transit analysis", crowded_field_source: "Crowded Field analysis",
  gaia_source_environment: "SEAPipe source environment analysis", rvs_two_body_orbit: "RVS binary model",
  vari_rrlyrae: "RR Lyrae variability model", vari_cepheid: "Cepheid variability model",
};
function flagLabel(flag: boolean | null) {
  return flag == null ? "Not reported" : flag ? "Flagged as unreliable" : "Unreliable flag is clear";
}

function OriginalRows({ d, table, id }: { d: SourceData; table: string; id: string }) {
  const remote = id !== d.sourceId;
  const query = useTapResult(remote ? new URLSearchParams({ preset: "table", table, id }).toString() : null);
  const state = remote ? query.result : d.tables[table];
  return <Gate st={state ?? (tableStatus(d, table) === "loading" ? { state: "loading" } : undefined)}
    label={table} absent="No supplying row available." onRetry={remote ? query.retry : () => d.loadTable(table)}>
    {data => data.rows.length ? <details className="raw"><summary>View {data.rows.length} supplying {data.rows.length === 1 ? "row" : "rows"} in {table}</summary>
      {data.rows.length === 1 ? <RecordTable table={data} /> : <RowsTable table={data} />}</details> : <p>No supplying row returned.</p>}
  </Gate>;
}

function GFlags({ d, main }: { d: SourceData; main: Row }) {
  const status = tableStatus(d, "all_source_photometry");
  const f = gFlagComparison(main, d.row("all_source_photometry"));
  return <><KV items={[
    ["gaia_source.unreliable_g_photometry", flagLabel(f.consolidated)],
    ["all_source_photometry.unreliable_g", status === "loading" ? "Loading…" : status === "error" ? "Lookup failed" : flagLabel(f.original)],
  ]} />
    {status === "error" && <button onClick={() => d.loadTable("all_source_photometry")}>Retry photometry flags</button>}
    {f.disagree && <p className="status">{f.documented
      ? "The flags disagree. For this documented pattern, ESA considers the photometry pipeline’s unreliable flag the better assessment."
      : "The flags disagree. Check the origin of the consolidated G measurement when interpreting them."}</p>}
    <a href={issues} target="_blank" rel="noreferrer">ESA notes on discrepant reliability flags</a>
  </>;
}

export default function MeasurementOrigin({ d, quantity }: { d: SourceData; quantity: Quantity }) {
  const gs = d.row("gaia_source");
  if (!gs) return <Gate st={d.tables.gaia_source} label="main catalogue" onRetry={() => d.loadTable("gaia_source")} absent="No main catalogue row available.">
    {() => <p>No main catalogue row available.</p>}</Gate>;
  const q = quantities[quantity];
  const { table, id } = supplier(gs, quantity, d.sourceId);
  const value = (key: string, unit = "") => gs[key] == null ? "Not reported" : fmt(gs[key], 7) + (unit && " " + unit);
  const pipeline = table && (modules[table] ?? (table.startsWith("nss_") ? "Non-single-star modelling" : table.startsWith("vari_") ? "Variability processing" : null));
  return <Card title={q.name + " · measurement origin"}>
    <KV items={[
      ["Catalogue field", "gaia_source." + q.field], ["Published value", value(q.field, q.unit)],
      [q.origin, table ?? "Not reported"], !!pipeline && ["Processing module", pipeline], [q.winner ?? "Supplying source ID", id ?? "Not reported"],
      ...(quantity === "g" ? [
        ["Mean G flux", value("phot_g_mean_flux", "e⁻/s")], ["Mean flux uncertainty", value("phot_g_mean_flux_error", "e⁻/s")],
        ["G observations", value("phot_g_n_obs")],
      ] : quantity === "parallax" ? [
        ["Parallax uncertainty", value("parallax_error", "mas")], ["Tentative parallax bias", value("tentative_parallax_bias", "mas")],
        ["RUWE", value("ruwe")], ["unreliable_astrometry", flagLabel(archiveFlag(gs.unreliable_astrometry))],
      ] : [
        ["Radial velocity uncertainty", value("radial_velocity_error", "km/s")], ["Transits used", value("rv_nb_transits")],
        ["Outlier probability", value("rv_single_outlier_probability")], ["Invalidity reason code", value("rv_invalid_reason")],
      ]).map(([k,v]): [string,string] => [k,v]),
    ]} />
    {quantity === "g" && <GFlags d={d} main={gs} />}
    {table && id && DR4_TABLE_NAMES.has(table) && <OriginalRows key={table + id} d={d} table={table} id={id} />}
    <p className="note"><a href={model} target="_blank" rel="noreferrer">Gaia DR4 main catalogue field definitions</a></p>
  </Card>;
}
