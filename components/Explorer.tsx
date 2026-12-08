"use client";

import { useEffect, useState } from "react";
import { useSourceData, type SourceData } from "@/lib/client/useSourceData";
import { fmt, num, sexagesimal } from "@/lib/astro";
import { Loading, ErrorLine } from "./ui";
import Overview from "./panels/Overview";
import Astrometry from "./panels/Astrometry";
import Photometry from "./panels/Photometry";
import Spectroscopy from "./panels/Spectroscopy";
import Binary from "./panels/Binary";
import AstroParams from "./panels/AstroParams";
import Tables from "./panels/Tables";
import Field from "./panels/Field";
import Kinematics from "./panels/Kinematics";

const TABS = [
  ["overview", "Overview"],
  ["astrometry", "Astrometry"],
  ["kinematics", "Kinematics & orbit"],
  ["photometry", "Photometry & variability"],
  ["spectra", "Spectra & RV"],
  ["binary", "Binarity / NSS"],
  ["ap", "Astrophysical parameters"],
  ["field", "Field & neighbours"],
  ["tables", "All tables"],
] as const;
type TabKey = (typeof TABS)[number][0];

function Header({ d }: { d: SourceData }) {
  const gs = d.row("gaia_source");
  const fl = d.row("all_source_flags");
  const ra = num(gs?.ra);
  const dec = num(gs?.dec);
  const ruwe = num(gs?.ruwe);
  const chips: Array<{ k: string; v: string; warn?: boolean }> = [];
  if (gs?.phot_variable_flag === "VARIABLE") chips.push({ k: "Variable", v: String(gs.phot_variable_best_class ?? "yes") });
  if (num(fl?.non_single_star)) chips.push({ k: "Non-single star", v: `flag ${fl?.non_single_star}` });
  if (gs?.radial_velocity_origin) chips.push({ k: "RV from", v: String(gs.radial_velocity_origin) });
  if (gs?.astrometric_params != null) chips.push({ k: "Astrometry", v: `${gs.astrometric_params}-param` });
  if (ruwe != null && ruwe > 1.4) chips.push({ k: "RUWE", v: ruwe.toFixed(2), warn: true });
  if (gs?.unreliable_astrometry === true) chips.push({ k: "Astrometry", v: "unreliable", warn: true });
  if (num(gs?.blended)) chips.push({ k: "Blended", v: String(gs?.blended), warn: true });
  if (fl?.in_qso_candidates === true) chips.push({ k: "QSO", v: "candidate" });
  if (fl?.in_galaxy_candidates === true) chips.push({ k: "Galaxy", v: "candidate" });
  const nTables = d.probe.state === "done" ? Object.values(d.probe.data).filter((n) => n > 0).length : null;
  if (nTables != null) chips.push({ k: "In", v: `${nTables} DR4 tables` });

  return (
    <div className="hero-head">
      <div>
        <h1>{(gs?.designation as string) ?? `Gaia DR4 ${d.sourceId}`}</h1>
        <div className="sub mono">
          {ra != null && dec != null ? (
            <>
              {sexagesimal(ra, true)} {sexagesimal(dec, false)} · ({ra.toFixed(6)}°, {dec.toFixed(6)}°) · l={fmt(gs?.l, 6)}° b=
              {fmt(gs?.b, 5)}° · epoch J{String(gs?.ref_epoch ?? "—")}
            </>
          ) : (
            <>source_id {d.sourceId}</>
          )}
        </div>
        <div className="chips">
          {chips.map((c, i) => (
            <span key={i} className={`chip${c.warn ? " warn" : ""}`}>
              {c.k} <b>{c.v}</b>
            </span>
          ))}
        </div>
      </div>
      <Progress d={d} />
    </div>
  );
}

function Progress({ d }: { d: SourceData }) {
  const t = Object.values(d.tables);
  const l = Object.values(d.datalink);
  const all = [...t, ...l];
  const loading = all.filter((s) => s.state === "loading").length + (d.probe.state === "loading" ? 1 : 0);
  const done = all.filter((s) => s.state === "done").length;
  const errs = all.filter((s) => s.state === "error").length;
  const partial = l.filter((s) => s.state === "done" && s.data.truncated).length;
  return (
    <div className="note progress">
      {loading > 0 ? (
        <span className="status" style={{ justifyContent: "flex-end", padding: 0 }}>
          <span className="spinner" /> fetching {loading} product{loading > 1 ? "s" : ""} · {done} loaded
        </span>
      ) : (
        <span>
          {done} products loaded{partial ? ` · ${partial} partial` : ""}{errs ? ` · ${errs} unavailable` : ""}
        </span>
      )}
      <div className="reload-buttons">
        <button
          className="small"
          onClick={d.loadMissing}
          title="Retry failed requests and partial DataLink products."
        >
          Load missing{errs + partial > 0 ? ` (${errs + partial})` : ""}
        </button>
        <button
          className="small"
          onClick={d.reloadAll}
          title="Fetch everything for this source again from the Gaia archive instead of the cache, and replace the cached copies. Copies fetched in the last 10 minutes are reused, so repeated clicks do not hammer the archive."
        >
          Reload all
        </button>
      </div>
    </div>
  );
}

export default function Explorer({ sourceId }: { sourceId: string }) {
  const d = useSourceData(sourceId);
  const [tab, setTab] = useState<TabKey>("overview");

  useEffect(() => {
    const h = window.location.hash.slice(1) as TabKey;
    if (TABS.some(([k]) => k === h)) setTab(h);
  }, []);
  const choose = (k: TabKey) => {
    setTab(k);
    history.replaceState(null, "", `#${k}`);
  };

  const gsState = d.tables["gaia_source"];
  const flState = d.tables["all_source_flags"];
  const notFound =
    gsState?.state === "done" &&
    flState?.state === "done" &&
    gsState.data.rows.length === 0 &&
    flState.data.rows.length === 0 &&
    (d.probe.state !== "done" || Object.values(d.probe.data).every((n) => n === 0));

  if (notFound) {
    return (
      <div className="card">
        <h2>Source not found in Gaia DR4</h2>
        <p className="hint">
          No DR4 table contains source_id <code>{sourceId}</code>. DR4 identifiers can differ from DR3 ones for some sources; try the{" "}
          <a href={`https://gea.esac.esa.int/archive/`} target="_blank" rel="noreferrer">
            archive
          </a>{" "}
          or a positional search.
        </p>
      </div>
    );
  }

  return (
    <>
      <Header d={d} />
      {gsState?.state === "loading" && !d.row("gaia_source") && <Loading label="Querying the Gaia archive" slow={gsState.slow} />}
      {gsState?.state === "error" && <ErrorLine error={`gaia_source: ${gsState.error}`} onRetry={() => d.loadTable("gaia_source")} />}
      <nav className="tabs" role="tablist">
        {TABS.map(([k, label]) => (
          <button key={k} role="tab" className="tab" aria-selected={tab === k} onClick={() => choose(k)}>
            {label}
          </button>
        ))}
      </nav>
      {tab === "overview" && <Overview d={d} go={(k) => choose(k as TabKey)} />}
      {tab === "astrometry" && <Astrometry d={d} />}
      {tab === "kinematics" && <Kinematics d={d} />}
      {tab === "photometry" && <Photometry d={d} />}
      {tab === "spectra" && <Spectroscopy d={d} />}
      {tab === "binary" && <Binary d={d} />}
      {tab === "ap" && <AstroParams d={d} />}
      {tab === "field" && <Field d={d} />}
      {tab === "tables" && <Tables d={d} />}
    </>
  );
}
