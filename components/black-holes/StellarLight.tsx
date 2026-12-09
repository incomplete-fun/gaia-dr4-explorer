"use client";
import { useEffect, useState } from "react";
import { fmt, num } from "@/lib/astro";
import { continuum, dwarfLight } from "@/lib/black-holes/stellar-light";
import { xpMean } from "@/lib/products";
import { calibrateXp, type CalibratedSpectrum } from "@/lib/xp-calibration";
import type { SourceData } from "@/lib/client/useSourceData";
import { loadModel } from "../CalibratedXp";
import Plot from "../Plot";
import { Card, Gate } from "../ui";

export function StellarLight({ d, mass }: { d: SourceData; mass: number }) {
  const bh = d.row("bh_two_body_orbit"),
    g = d.row("gaia_source"),
    ap = d.row("ap_xp");
  const plx = num(bh?.parallax) ?? num(g?.parallax),
    mag = num(bh?.phot_g_mean_mag) ?? num(g?.phot_g_mean_mag);
  const ag = num(bh?.ag) ?? num(ap?.ag_gspphot) ?? num(g?.ag);
  const [override, setOverride] = useState<string | null>(null),
    [attenuation, setAttenuation] = useState<string | null>(null);
  const m = num(override ?? mass),
    ext = num(attenuation ?? ag ?? 0);
  const dl = d.dl("MEAN_SPECTRUM_XP"),
    [xp, setXp] = useState<CalibratedSpectrum | null>(null),
    [err, setErr] = useState("");
  useEffect(() => {
    let active = true;
    setXp(null);
    setErr("");
    const raw = xpMean(dl);
    if (raw)
      loadModel()
        .then((model) => calibrateXp(raw.meta, model))
        .then(
          (s) => {
            if (active) setXp(s);
          },
          (e) => {
            if (active) setErr(e.message);
          },
        );
    return () => {
      active = false;
    };
  }, [dl]);
  const pc = plx && plx > 0 ? 1000 / plx : null,
    mg = pc && mag !== null && ext !== null ? mag - 5 * Math.log10(pc / 10) - ext : null;
  const bpRp = num(g?.bp_rp),
    excess = num(ap?.ebpminrp_gspphot);
  const colour = num(bh?.bp_rp_dereddened) ?? (bpRp !== null && excess !== null ? bpRp - excess : null);
  const models = [1, 2].map((n) => ({
    n,
    star: m && m > 0 ? dwarfLight(m / n) : null,
    label: n === 1 ? "One main-sequence star" : "Equal-mass pair",
  }));
  return (
    <Card title="Could ordinary stars supply the companion mass?">
      <div className="controls">
        <label>
          Total companion mass (M☉){" "}
          <input
            type="number"
            step="any"
            min="0"
            value={override ?? mass}
            onChange={(e) => setOverride(e.target.value)}
          />
        </label>
        <label>
          G extinction (mag){" "}
          <input
            type="number"
            step="any"
            min="0"
            value={attenuation ?? ag ?? 0}
            onChange={(e) => setAttenuation(e.target.value)}
          />
        </label>
      </div>
      <p>
        System absolute G {fmt(mg)} mag · catalogue dereddened BP−RP {fmt(colour)} mag.{" "}
        {ag === null && "Initial extinction assumed zero."}
      </p>
      {models.map(({ n, star, label }) => (
        <p key={n}>
          <strong>{label}</strong>{" "}
          {star ? (
            <>
              predicts absolute G {fmt(star.g - 2.5 * Math.log10(n))} and BP−RP {fmt(star.colour)} mag.
              {mg !== null &&
                (star.g - 2.5 * Math.log10(n) < mg
                  ? " This companion alone exceeds the system’s observed light under these assumptions."
                  : " The system’s total G light permits this alternative.")}
            </>
          ) : (
            "falls outside the template mass range."
          )}
        </p>
      ))}
      {xp && pc && ext !== null && (
        <Plot
          data={[
            { x: xp.wavelength, y: xp.flux, mode: "lines", name: "Measured system XP" },
            ...models.flatMap(({ n, star, label }) =>
              star
                ? [
                    {
                      x: xp.wavelength,
                      y: xp.wavelength.map((w) => n * continuum(w, star.temp, star.radius, pc, ext)),
                      mode: "lines",
                      name: label,
                    },
                  ]
                : [],
            ),
          ]}
          layout={{
            xaxis: { title: { text: "Wavelength (nm)" } },
            yaxis: { title: { text: "Flux (W m⁻² nm⁻¹)" } },
          }}
        />
      )}
      {!dl && (
        <Gate
          st={d.datalink.MEAN_SPECTRUM_XP}
          label="XP"
          onRetry={() => d.loadDatalink("MEAN_SPECTRUM_XP")}
          absent="XP continuum unavailable."
        >
          {() => null}
        </Gate>
      )}
      {err && <p role="alert">{err}</p>}
      <p className="note">
        Models show the companion light alone. Broad-band colours and blackbody continua are approximate,
        especially for hot dwarfs. Distance uses inverse parallax. The continuum uses A(λ) = A(G) (λ/640 nm)⁻¹·³.{" "}
        <a href="https://www.pas.rochester.edu/~emamajek/EEM_dwarf_UBVIJHK_colors_Teff.txt">
          Pecaut &amp; Mamajek dwarf sequence
        </a>
      </p>
    </Card>
  );
}
