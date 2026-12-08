"use client";

import type { SourceData } from "@/lib/client/useSourceData";
import { truthy } from "@/lib/client/useSourceData";
import { fmt, num, pm as pmFmt } from "@/lib/astro";
import { Card, Tile } from "../ui";
import Aladin, { skyStars } from "../Aladin";
import { useCone } from "@/lib/client/useCone";
import { useMemo } from "react";
import { useAnalysisValue } from "@/lib/client/analysisView";
import { quantities, type Quantity } from "@/lib/provenance";
import MeasurementOrigin from "./MeasurementOrigin";
import { CMD, GalacticMap } from "../charts";

const PRODUCTS: Array<{ key: string; label: string; tab: string; flag?: string }> = [
  { key: "EPOCH_PHOTOMETRY", label: "Epoch photometry (G, BP, RP light curves)", tab: "photometry", flag: "has_epoch_photometry" },
  { key: "MEAN_SPECTRUM_XP", label: "Mean BP/RP spectrum (coefficients)", tab: "spectra", flag: "has_xp" },
  { key: "EPOCH_SPECTRUM_XP", label: "Epoch BP/RP spectra", tab: "spectra", flag: "has_epoch_xp" },
  { key: "MEAN_SPECTRUM_RVS", label: "Mean RVS spectrum", tab: "spectra", flag: "has_rvs" },
  { key: "EPOCH_SPECTRUM_RVS", label: "Epoch RVS spectra", tab: "spectra", flag: "has_epoch_rvs" },
  { key: "EPOCH_PARAMETERS_RVS_SINGLE", label: "Epoch radial velocities", tab: "spectra", flag: "has_epoch_rv" },
  { key: "EPOCH_ASTROMETRY", label: "Epoch astrometry (per-CCD AL positions)", tab: "astrometry", flag: "has_epoch_astrometry" },
  { key: "MCMC_GSP_PHOT", label: "GSP-Phot MCMC samples", tab: "ap", flag: "has_mcmc_gspphot" },
];

export default function Overview({ d, go }: { d: SourceData; go: (tab: string) => void }) {
  const [selected, setSelected] = useAnalysisValue("measurement", "", Object.keys(quantities));
  const inspect = (key: Quantity) => ({ inspect: () => setSelected(selected === key ? "" : key), expanded: selected === key });
  const gs = d.row("gaia_source");
  const fl = d.row("all_source_flags");
  const ra = num(gs?.ra);
  const dec = num(gs?.dec);
  const plx = num(gs?.parallax);
  const bias = num(gs?.tentative_parallax_bias);
  const plxc = plx != null ? plx - (bias ?? 0) : null;
  const eplx = num(gs?.parallax_error);
  const dist = plxc && plxc > 0 && eplx && plxc / eplx > 5 ? 1000 / plxc : null;
  const pmTot = num(gs?.pmra) != null && num(gs?.pmdec) != null ? Math.hypot(num(gs?.pmra)!, num(gs?.pmdec)!) : null;
  // Neighbours for the sky view: a 3′ cone covers the 4′-wide field including its corners.
  const cone = useCone(d, ra, dec, 3);
  const stars = useMemo(() => (cone.state === "done" ? skyStars(cone.rows, d.sourceId, gs) : undefined), [cone, d.sourceId, gs]);

  return (
    <div className="grid">
      <div className="span-12">
        <div className="tiles">
          <Tile {...inspect("g")} k="G" v={fmt(gs?.phot_g_mean_mag, 5)} unit="mag" e={gs?.phot_g_mean_flux_over_error ? `flux S/N ${fmt(gs.phot_g_mean_flux_over_error, 4)}` : undefined} />
          <Tile k="BP − RP" v={fmt(gs?.bp_rp, 4)} unit="mag" e={gs ? `BP ${fmt(gs.phot_bp_mean_mag, 4)} · RP ${fmt(gs.phot_rp_mean_mag, 4)}` : undefined} />
          <Tile {...inspect("parallax")} k="Parallax" v={fmt(plx, 4)} unit="mas" e={eplx ? `± ${fmt(eplx, 2)} · ϖ/σ ${fmt(gs?.parallax_over_error, 3)}` : undefined} />
          <Tile
            k="Distance"
            v={dist ? (dist > 2000 ? (dist / 1000).toFixed(2) : dist.toFixed(1)) : num(gs?.distance_gspphot) ? fmt(gs?.distance_gspphot, 4) : "—"}
            unit={dist ? (dist > 2000 ? "kpc" : "pc") : num(gs?.distance_gspphot) ? "pc" : ""}
            e={dist ? "1/ϖ, bias-corrected" : num(gs?.distance_gspphot) ? "GSP-Phot (ϖ too noisy)" : undefined}
          />
          <Tile k="Proper motion" v={fmt(gs?.pm, 4)} unit="mas/yr" e={gs ? `μα* ${fmt(gs.pmra, 4)} · μδ ${fmt(gs.pmdec, 4)}` : undefined} />
          <Tile {...inspect("rv")} k="Radial velocity" v={fmt(gs?.radial_velocity, 4)} unit="km/s" e={gs?.radial_velocity_error != null ? `± ${fmt(gs.radial_velocity_error, 2)} · ${gs.rv_nb_transits ?? "?"} transits` : undefined} />
          <Tile k="Teff" v={fmt(gs?.teff, 4)} unit="K" e={gs?.ap_origin ? `logg ${fmt(gs.logg, 3)} · [M/H] ${fmt(gs.mh, 3)} (${gs.ap_origin})` : undefined} />
          <Tile k="Extinction A_G" v={fmt(gs?.ag, 3)} unit="mag" e={gs?.ebpminrp != null ? `E(BP−RP) ${fmt(gs.ebpminrp, 3)}` : undefined} />
          <Tile k="RUWE" v={fmt(gs?.ruwe, 4)} e={num(gs?.ruwe) != null ? (num(gs?.ruwe)! > 1.4 ? "> 1.4: poor single-star fit" : "consistent with single star") : undefined} />
          <Tile k="Variability" v={String(gs?.phot_variable_best_class ?? (gs?.phot_variable_flag === "VARIABLE" ? "variable" : "—"))} e={gs?.phot_variable_score != null ? `score ${fmt(gs.phot_variable_score, 3)}` : undefined} />
        </div>
        <div id="measurement-origin">{selected && <MeasurementOrigin d={d} quantity={selected as Quantity} />}</div>
      </div>

      <Card
        title="Sky view"
        hint={
          "Interactive HiPS image centred on the source (4′ field, 5″ ring on the DR4 position at J" +
          String(gs?.ref_epoch ?? "2017.5") +
          "), with the Gaia DR4 stars within 3′ marked: hover for their values, click one to select it and open it." +
          (pmTot != null && pmTot > 100
            ? ` This star moves ${fmt(pmTot / 1000, 3)}″/yr, so in older surveys (e.g. DSS, 1950s–1990s) it appears offset from the ring.`
            : "")
        }
        className="span-7"
      >
        {ra != null && dec != null ? <Aladin ra={ra} dec={dec} label={String(gs?.designation ?? d.sourceId)} neighbours={stars} radiusArcmin={3} /> : <div className="empty">Waiting for coordinates…</div>}
        {cone.state === "loading" && <div className="note">{cone.slow ? "Gaia archive is busy; still looking up neighbouring stars…" : "Looking up neighbouring Gaia DR4 stars…"}</div>}
        {cone.state === "error" && <div className="note">Neighbouring stars could not be loaded ({cone.error}); the image still works.</div>}
      </Card>

      <Card
        title="Colour–magnitude diagram"
        hint="Source (star; vertical bar = M_G range for parallax ± 1σ) over ~42 000 random DR4 stars with ϖ/σϖ > 10. The diamond, if shown, is the position corrected for extinction."
        className="span-5"
      >
        <CMD gs={gs} height={400} />
        <p className="note">
          How to read: colour (x) tracks temperature, absolute magnitude (y, brighter upwards) tracks luminosity. Most stars sit on the main sequence; evolved giants lie above it and white
          dwarfs below. Grey labels name the main populations (approximate positions) and the dotted band follows the main sequence; dust shifts stars along the small extinction arrow.
        </p>
      </Card>

      <Card
        title="Position in the Galaxy"
        hint="Density of a random DR4 sample in Galactic coordinates (brighter = more stars per 3° cell, log scale), centred on the Galactic centre with longitude increasing to the left."
        className="span-7"
      >
        {num(gs?.l) != null && num(gs?.b) != null ? <GalacticMap l={num(gs?.l)!} b={num(gs?.b)!} /> : <div className="empty">Waiting for coordinates…</div>}
        <p className="note">
          How to read: the bright horizontal band is the Milky Way disc (b ≈ 0°), thickest towards the bulge at the centre; the two blobs below the plane on the right are the Large and Small
          Magellanic Clouds. Darker lanes along the plane are mostly dust extinction, not a lack of stars. Sources at high |b| look out of the disc into the halo.
        </p>
      </Card>

      <Card title="Data products" hint="What DR4 provides for this source. Click to jump to a view." className="span-5">
        <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 6 }}>
          {PRODUCTS.map((p) => {
            const st = d.datalink[p.key];
            const has = fl ? truthy(fl[p.flag ?? ""]) : null;
            let status = has === false ? "not available" : "—";
            let cls = "";
            if (st?.state === "loading") status = "loading…";
            if (st?.state === "done") {
              const n = st.data.tables.reduce((s, t) => s + t.rows.length, 0);
              status = `${n} row${n === 1 ? "" : "s"}${st.data.truncated ? " (partial)" : ""}`;
              cls = st.data.truncated ? "err" : "ok";
            }
            if (st?.state === "error") {
              status = "archive unavailable";
              cls = "err";
            }
            return (
              <li key={p.key} style={{ display: "flex", justifyContent: "space-between", gap: 8, opacity: has === false ? 0.5 : 1 }}>
                <a href="#" onClick={(e) => (e.preventDefault(), go(p.tab))}>
                  {p.label}
                </a>
                <span className={`load-item ${cls}`}>{status}</span>
              </li>
            );
          })}
          <li style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
            <a href="#" onClick={(e) => (e.preventDefault(), go("tables"))}>
              Catalogue tables containing this source
            </a>
            <span className="load-item">
              {d.probe.state === "done" ? Object.values(d.probe.data).filter((n) => n > 0).length : d.probe.state === "error" ? "error" : "…"}
            </span>
          </li>
        </ul>
        <h2 style={{ marginTop: 16 }}>External resources</h2>
        <div className="load-list" style={{ marginTop: 6 }}>
          {ra != null && dec != null && (
            <>
              <a className="load-item" target="_blank" rel="noreferrer" href={`https://simbad.cds.unistra.fr/simbad/sim-coo?Coord=${ra}+${dec}&CooFrame=ICRS&Radius=5&Radius.unit=arcsec`}>
                SIMBAD
              </a>
              <a className="load-item" target="_blank" rel="noreferrer" href={`https://vizier.cds.unistra.fr/viz-bin/VizieR-4?-c=${ra}+${dec}&-c.rs=5&-out.add=_r`}>
                VizieR
              </a>
              <a className="load-item" target="_blank" rel="noreferrer" href={`https://aladin.cds.unistra.fr/AladinLite/?target=${ra}%20${dec}&fov=0.05`}>
                Aladin
              </a>
            </>
          )}
          <a className="load-item" target="_blank" rel="noreferrer" href="https://gea.esac.esa.int/archive/">
            ESA Gaia Archive
          </a>
          <a className="load-item" target="_blank" rel="noreferrer" href="https://gea.esac.esa.int/archive/documentation/GDR4/">
            DR4 documentation
          </a>
        </div>
        {plx != null && bias != null && (
          <p className="note" style={{ marginTop: 12 }}>
            Parallax bias correction (gaia_source.tentative_parallax_bias): {pmFmt(plx, eplx)} − ({fmt(bias, 3)}) = <b>{fmt(plxc, 4)} mas</b>.
          </p>
        )}
      </Card>
    </div>
  );
}
