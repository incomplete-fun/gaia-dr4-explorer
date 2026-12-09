"use client";

import { useMemo } from "react";
import type { SourceData } from "@/lib/client/useSourceData";
import { campbellFromThieleInnes, corrMatrixFromVector, fmt, jyearToGaiaTime, num, pm, rvModel, solveKepler, thieleInnesOffset, withUnit } from "@/lib/astro";
import { Card, Gate, KV, RecordTable } from "../ui";
import Plot, { palette } from "../Plot";
import { ann, hexA, hline, label, span, vline, type AnnParts } from "../annot";
import type { Row } from "@/lib/types";
import { rvOrbit } from "./Spectroscopy";
import { MassExplorer } from "../black-holes/Mass";

const NSS_TABLES = [
  "nss_two_body_orbit",
  "nss_two_body_orbit_supp",
  "nss_acceleration_astro",
  "nss_acceleration_astro_supp",
  "nss_non_linear_spectro",
  "nss_vim_fl",
  "nss_multiple_orbits",
  "nss_multiple_orbits_supp",
  "nss_resolved_pair",
  "nss_resolved_pair_supp",
  "nss_multiplicity",
  "rvs_two_body_orbit",
  "bh_two_body_orbit",
  "resolved_pair_orbit",
  "rv_combined_orbital_solutions",
  "rv_constrained_single_systems",
  "rv_constrained_multiple_systems",
  "gaia_exoplanet_candidates",
  "optical_pair",
  "vari_compact_companion",
];

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Thiele–Innes constants (mas) of an astrometric orbit: published A, B, F, G when present, otherwise
 * computed from the Campbell elements DR4 publishes (semi_major_axis, inclination, arg_periastron,
 * pos_ascending_node) with the standard relations, so the orbit can be drawn either way.
 */
function thieleInnes(o: Row): { A: number; B: number; F: number; G: number; fromCampbell: boolean } | null {
  const A = num(o.a_thiele_innes), B = num(o.b_thiele_innes), F = num(o.f_thiele_innes), G = num(o.g_thiele_innes);
  if (A != null && B != null && F != null && G != null) return { A, B, F, G, fromCampbell: false };
  const a = num(o.semi_major_axis), inc = num(o.inclination), w = num(o.arg_periastron), W = num(o.pos_ascending_node);
  if (a == null || inc == null || w == null || W == null) return null;
  const r = Math.PI / 180;
  const [cw, sw, cO, sO, ci] = [Math.cos(w * r), Math.sin(w * r), Math.cos(W * r), Math.sin(W * r), Math.cos(inc * r)];
  return {
    A: a * (cw * cO - sw * sO * ci),
    B: a * (cw * sO + sw * cO * ci),
    F: a * (-sw * cO - cw * sO * ci),
    G: a * (-sw * sO + cw * cO * ci),
    fromCampbell: true,
  };
}

/** One line of explanatory text in the top margin of a plot (keeps keys off the data). */
function topKey(text: string, o: { x?: number; xanchor?: "left" | "right" } = {}): AnnParts {
  const p = palette();
  return { annotations: [{ xref: "paper", yref: "paper", x: o.x ?? 0, y: 1, xanchor: o.xanchor ?? "left", yanchor: "bottom", yshift: 4, text, showarrow: false, align: o.xanchor ?? "left", font: { size: 10, color: p.text2 } }] };
}

/** Plotly places annotations on a log axis at log10(value) (shapes take the value): convert x. */
function onLogX(parts: AnnParts): AnnParts {
  return { shapes: parts.shapes, annotations: parts.annotations?.map((a: any) => (/^x\d*$/.test(a.xref ?? "x") && typeof a.x === "number" && a.x > 0 ? { ...a, x: Math.log10(a.x) } : a)) };
}

/** non_single_star bits (DR3 convention): 1 astrometric, 2 spectroscopic, 4 eclipsing. */
function nssBits(v: unknown): string {
  const n = num(v);
  if (n == null) return "—";
  if (n === 0) return "0 (no NSS solution)";
  const parts = [n & 1 && "astrometric", n & 2 && "spectroscopic", n & 4 && "eclipsing"].filter(Boolean);
  return parts.length ? `${n} (${parts.join(" + ")})` : String(n);
}

export default function Binary({ d }: { d: SourceData }) {
  const gs = d.row("gaia_source");
  const fl = d.row("all_source_flags");
  const present = NSS_TABLES.filter((t) => d.table(t)?.rows.length);
  const loading = NSS_TABLES.some((t) => d.tables[t]?.state === "loading") || d.probe.state === "loading";
  const orbits = d.rows("nss_two_body_orbit");
  const astro = orbits.find((r) => num(r.period) != null && thieleInnes(r) != null);
  const rvo = rvOrbit(d);
  const masses = d.rows("nss_masses");
  const accel = d.row("nss_acceleration_astro");

  return (
    <div className="grid">
      <Card title="Multiplicity summary" hint="Indicators that the source is not a single star: published non-single-star (NSS) solutions and how badly a single-star astrometric model fits." className="span-12">
        <KV
          items={[
            ["non_single_star flag", nssBits(fl?.non_single_star)],
            ["RUWE", fmt(gs?.ruwe, 4)],
            ["astrometric excess noise", withUnit(fmt(gs?.astrometric_excess_noise, 3), "mas")],
            ["radial_velocity_origin", String(gs?.radial_velocity_origin ?? "—")],
            ["NSS / binary tables containing the source", present.length ? present.join(", ") : loading ? "loading…" : "none"],
          ]}
        />
        {!present.length && !loading && <p className="note">No non-single-star solution is published for this source in DR4.</p>}
        <p className="note">
          How to read: the non_single_star flag is a bit field (1 astrometric, 2 spectroscopic, 4 eclipsing solution; DR3 convention). RUWE ≈ 1 means the single-star astrometric model fits; values above
          about 1.4 often signal an unresolved companion (or a poorly resolved double), as does a large astrometric excess noise. radial_velocity_origin names the table the published radial velocity comes from.
        </p>
      </Card>

      {orbits.map((o, i) => (
        <Card key={i} title={`Orbital solution: ${o.solution_type}`} hint={`nss_two_body_orbit · significance ${fmt(o.significance, 3)} · gof ${fmt(o.gof, 3)}`} className="span-6">
          <OrbitKV o={o} />
        </Card>
      ))}

      {astro && (
        <Card title="Photocentre orbit on the sky" hint="Orbit of the light centre of the system around the barycentre, as seen on the sky (east to the left, north up), from the orbital elements in nss_two_body_orbit." className="span-6">
          <PhotocentreOrbit o={astro} refEpoch={num(gs?.ref_epoch) ?? 2017.5} />
        </Card>
      )}

      {rvo && (
        <Card title="Radial-velocity orbit" hint={`Model from ${rvo.source}: line-of-sight velocity over one orbital period, starting at periastron; epoch velocities are in “Spectra & RV”.`} className="span-6">
          <RvOrbitPlot rvo={rvo} />
        </Card>
      )}

      <MassExplorer d={d}/>
      {masses.length > 0 && (
        <Card title="Component masses" hint="nss_masses: median with lower/upper bounds (16th–84th percentiles) of the primary (M₁) and secondary (M₂) masses; log axis." className="span-6">
          <MassPlot rows={masses} />
        </Card>
      )}

      {accel && (
        <Card title="Acceleration solution" hint={`nss_acceleration_astro · ${accel.solution_type}: the proper motion changes over the observing window, as expected from a companion whose orbital period is much longer than the data.`} className="span-6">
          <KV
            items={[
              ["acceleration_ra", `${pm(accel.acceleration_ra, accel.acceleration_ra_error)} mas/yr²`],
              ["acceleration_dec", `${pm(accel.acceleration_dec, accel.acceleration_dec_error)} mas/yr²`],
              ["derivative_acceleration_ra", `${pm(accel.derivative_acceleration_ra, accel.derivative_acceleration_ra_error)} mas/yr³`],
              ["derivative_acceleration_dec", `${pm(accel.derivative_acceleration_dec, accel.derivative_acceleration_dec_error)} mas/yr³`],
              ["significance", fmt(accel.significance, 4)],
              ["parallax", `${pm(accel.parallax, accel.parallax_error)} mas`],
            ]}
          />
          <AccelPlot a={accel} />
        </Card>
      )}

      {orbits
        .filter((o) => Array.isArray(o.correlations) && (o.correlations as unknown[]).length > 0)
        .map((o, i) => (
          <Card key={`c${i}`} title={`Correlation matrix (${o.solution_type})`} hint="Parameters are ordered as listed under bit_index in the DR4 data model." className="span-6">
            <CorrHeat vec={o.correlations as (number | null)[]} />
          </Card>
        ))}

      {present.map((t) => (
        <Card key={t} title={t} className="span-12">
          <Gate st={d.tables[t]} label={t} children={(tab) => (tab.rows.length > 1 ? tab.rows.map((_, i) => <RecordTable key={i} table={tab} rowIndex={i} />) : <RecordTable table={tab} />)} />
        </Card>
      ))}
    </div>
  );
}

function OrbitKV({ o }: { o: Row }) {
  const ti = num(o.a_thiele_innes) != null;
  const camp = ti ? campbellFromThieleInnes(num(o.a_thiele_innes)!, num(o.b_thiele_innes)!, num(o.f_thiele_innes)!, num(o.g_thiele_innes)!) : null;
  return (
    <KV
      items={[
        ["period", `${pm(o.period, o.period_error)} d`],
        ["t_periastron", `${pm(o.t_periastron, o.t_periastron_error)} d (rel. to ref. epoch)`],
        ["eccentricity", pm(o.eccentricity, o.eccentricity_error)],
        num(o.semi_amplitude_primary) != null && ["K₁", `${pm(o.semi_amplitude_primary, o.semi_amplitude_primary_error)} km/s`],
        num(o.semi_amplitude_secondary) != null && ["K₂", `${pm(o.semi_amplitude_secondary, o.semi_amplitude_secondary_error)} km/s`],
        num(o.center_of_mass_velocity) != null && ["γ", `${pm(o.center_of_mass_velocity, o.center_of_mass_velocity_error)} km/s`],
        num(o.arg_periastron) != null && ["ω", `${pm(o.arg_periastron, o.arg_periastron_error)}°`],
        num(o.inclination) != null && ["inclination", `${pm(o.inclination, o.inclination_error)}°`],
        num(o.pos_ascending_node) != null && ["Ω (node PA)", `${pm(o.pos_ascending_node, o.pos_ascending_node_error)}°`],
        num(o.semi_major_axis) != null && ["a₀", `${pm(o.semi_major_axis, o.semi_major_axis_error)} mas`],
        ti && ["A, B, F, G", `${fmt(o.a_thiele_innes, 4)}, ${fmt(o.b_thiele_innes, 4)}, ${fmt(o.f_thiele_innes, 4)}, ${fmt(o.g_thiele_innes, 4)} mas`],
        camp && ["→ a₀, i, ω, Ω", `${camp.a0.toFixed(3)} mas, ${camp.inc.toFixed(1)}°, ${camp.omega.toFixed(1)}°, ${camp.Omega.toFixed(1)}°`],
        Array.isArray(o.mass_function) && num((o.mass_function as unknown[])[0]) != null && ["mass function", withUnit(fmt((o.mass_function as unknown[])[0], 4), "M☉")],
        num(o.parallax) != null && ["parallax (NSS)", `${pm(o.parallax, o.parallax_error)} mas`],
        ["flags", fmt(o.flags)],
      ]}
    />
  );
}

function PhotocentreOrbit({ o, refEpoch }: { o: Row; refEpoch: number }) {
  const p = palette();
  const el = useMemo(() => ({ period: num(o.period)!, tPeri: jyearToGaiaTime(refEpoch) + (num(o.t_periastron) ?? 0), e: num(o.eccentricity) ?? 0 }), [o, refEpoch]);
  const ti = thieleInnes(o)!;
  const { A, B, F, G } = ti;
  const at = (ph: number) => thieleInnesOffset(el.tPeri + ph * el.period, el, A, B, F, G);
  const pts = Array.from({ length: 361 }, (_, k) => at(k / 360));
  const peri = at(0);
  const apo = at(0.5);
  const next = at(0.03);
  // Mark a few phase ticks
  const ticks = [0.25, 0.5, 0.75].map((ph) => ({ ph, ...at(ph) }));
  void solveKepler;

  const camp = campbellFromThieleInnes(A, B, F, G);
  const a0 = num(o.semi_major_axis) ?? camp.a0;
  const inc = num(o.inclination) ?? camp.inc;
  const Om = num(o.pos_ascending_node) ?? camp.Omega;
  const R = 1.12 * Math.max(...pts.map((q) => Math.hypot(q.dra, q.ddec)));
  // Line of nodes: through the barycentre at position angle Ω (east of north), i.e. along (sin Ω, cos Ω) in (Δα*, Δδ).
  const nx = Math.sin((Om * Math.PI) / 180) * R;
  const ny = Math.cos((Om * Math.PI) / 180) * R;
  // Projected semi-major axis: ellipse centre (X = −e) to periastron (X = 1 − e), i.e. the vector (B, A).
  const cx = -el.e * B;
  const cy = -el.e * A;
  const proj = Math.hypot(A, B);
  // Screen directions (Δα* axis reversed, pixel y downwards) to push labels away from the crowded focus:
  // periastron label outward along the major axis, barycentre label to the side opposite the motion arrow.
  const scr = (dx: number, dy: number) => {
    const n = Math.hypot(dx, dy) || 1;
    return [-dx / n, -dy / n];
  };
  const [ux, uy] = scr(apo.dra - peri.dra, apo.ddec - peri.ddec);
  const [mx, my] = scr(next.dra - peri.dra, next.ddec - peri.ddec);
  const side = mx * -uy + my * ux > 0 ? -1 : 1; // perpendicular (−uy, ux), away from the motion
  // Apastron tick label outside the ellipse, continuing the periastron → apastron direction.
  const apoPos = Math.abs(ux) > Math.abs(uy) ? (ux > 0 ? "middle right" : "middle left") : uy > 0 ? "bottom center" : "top center";
  const line = (x0: number, y0: number, x1: number, y1: number, dash = "dot") => ({ type: "line", xref: "x", yref: "y", x0, y0, x1, y1, line: { color: p.text2, width: 1, dash }, layer: "below" });
  const marks = ann(
    { shapes: [line(-nx, -ny, nx, ny), line(peri.dra, peri.ddec, apo.dra, apo.ddec, "dash")] },
    label(nx, ny, `line of nodes (Ω = ${Om.toFixed(1)}°)`, { yanchor: ny >= 0 ? "bottom" : "top" }),
    // Projected semi-major axis drawn on the apastron half (centre → apastron), away from the focus.
    label((cx + apo.dra) / 2, (cy + apo.ddec) / 2, `a₀ = ${a0.toFixed(a0 < 1 ? 3 : 2)} mas<br>(${proj.toFixed(proj < 1 ? 3 : 2)} mas projected)`, { size: 9, arrow: true, ax: side * -uy * 46, ay: side * ux * 46 }),
    label(0, 0, "barycentre", { arrow: true, ax: side * -uy * 40, ay: side * ux * 40 }),
    label(peri.dra, peri.ddec, "periastron (φ = 0)", { arrow: true, ax: -ux * 44, ay: -uy * 44 }),
    { annotations: [{ x: next.dra, y: next.ddec, ax: peri.dra, ay: peri.ddec, xref: "x", yref: "y", axref: "x", ayref: "y", showarrow: true, arrowhead: 3, arrowsize: 1.2, arrowcolor: p.text, text: "" }] },
    topKey(`P = ${el.period.toPrecision(5)} d · e = ${el.e.toFixed(3)} · i = ${inc.toFixed(1)}° · arrow: direction of motion · dashed: line of apsides (periastron–apastron)`),
  );
  return (
    <>
      <Plot
        height={380}
        data={[
          { type: "scatter", mode: "lines", x: pts.map((q) => q.dra), y: pts.map((q) => q.ddec), line: { color: p.s[0], width: 2 }, name: "orbit", hoverinfo: "skip" },
          { type: "scatter", mode: "markers", x: [0], y: [0], marker: { size: 8, symbol: "cross", color: p.text2 }, name: "barycentre", hovertemplate: "barycentre (centre of mass)<extra></extra>" },
          { type: "scatter", mode: "markers", x: [cx], y: [cy], marker: { size: 5, symbol: "circle", color: p.text2 }, name: "ellipse centre", hovertemplate: "centre of the projected ellipse<extra></extra>" },
          { type: "scatter", mode: "markers", x: [peri.dra, apo.dra], y: [peri.ddec, apo.ddec], marker: { size: [11, 8], symbol: "circle-open", color: p.text, line: { width: 2 } }, name: "periastron / apastron", text: ["periastron (φ = 0)", "apastron (φ = 0.5)"], hovertemplate: "%{text}<br>Δα* %{x:.3f}, Δδ %{y:.3f} mas<extra></extra>" },
          { type: "scatter", mode: "markers+text", x: ticks.map((t) => t.dra), y: ticks.map((t) => t.ddec), text: ticks.map((t) => (t.ph === 0.5 && el.e > 0.02 ? "φ=0.5 (apastron)" : `φ=${t.ph}`)), textposition: ticks.map((t) => (t.ph === 0.5 ? apoPos : "top center")), textfont: { size: 10, color: p.text2 }, marker: { size: 6, color: p.s[0] }, name: "phase", hoverinfo: "text" },
        ]}
        layout={{
          showlegend: false,
          margin: { t: 30 },
          ...marks,
          xaxis: { title: { text: "Δα* [mas] · east ←" }, autorange: "reversed" },
          yaxis: { title: { text: "Δδ [mas] · north ↑" }, scaleanchor: "x", scaleratio: 1 },
        }}
      />
      <p className="note">
        How to read: the photocentre (light-weighted centre of the unresolved pair) runs once per period around this ellipse, the true orbit projected on the sky. The barycentre (+) is the focus of the true orbit; projection moves it off the focus of the drawn ellipse, but it stays on the
        line of apsides (dashed). φ marks
        the fraction of the period since periastron (closest approach, fastest motion). a₀ = {a0.toFixed(3)} mas is the semi-major axis of the photocentre orbit, which is smaller than the separation of the two
        stars; the inclination i = {inc.toFixed(1)}° foreshortens it. The line of nodes is where the orbital plane cuts the sky plane
        {/Spectro/i.test(String(o.solution_type ?? "")) ? "" : "; from astrometry alone the ascending and descending node cannot be told apart (Ω ± 180°)"}.
        {ti.fromCampbell ? " Drawn from the published Campbell elements (a₀, i, ω, Ω), converted to Thiele–Innes constants." : " Drawn from the published Thiele–Innes constants A, B, F, G."}
      </p>
    </>
  );
}

type RvO = NonNullable<ReturnType<typeof rvOrbit>>;

function RvOrbitPlot({ rvo }: { rvo: RvO }) {
  const p = palette();
  const { el, K, gamma } = rvo;
  const xs = Array.from({ length: 400 }, (_, k) => k / 399);
  const curve = xs.map((x) => rvModel(el.tPeri + x * el.period, el, K, gamma));
  const tr: Record<string, unknown>[] = [{ type: "scatter", mode: "lines", x: xs, y: curve, line: { color: p.s[0], width: 2 }, name: "primary", hovertemplate: "phase %{x:.3f}<br>%{y:.2f} km/s<extra>primary</extra>" }];
  if (rvo.K2) {
    const el2 = { ...el, omegaDeg: (el.omegaDeg ?? 0) + 180 };
    tr.push({ type: "scatter", mode: "lines", x: xs, y: xs.map((x) => rvModel(el.tPeri + x * el.period, el2, rvo.K2!, gamma)), line: { color: p.s[2], width: 2 }, name: "secondary", hovertemplate: "phase %{x:.3f}<br>%{y:.2f} km/s<extra>secondary</extra>" });
  }
  const e = el.e;
  const w = el.omegaDeg ?? 0;
  const ecw = e * Math.cos((w * Math.PI) / 180);
  const Ka = Math.abs(K);
  // Extremes of the Keplerian curve: γ + K (e cos ω ± 1), so max − min = 2K but the midpoint is offset from γ.
  const hi = gamma + Ka * (1 + ecw);
  const lo = gamma + Ka * (ecw - 1);
  const mid = (hi + lo) / 2;
  const iFar = curve.reduce((b, v, i) => (Math.abs(v - gamma) > Math.abs(curve[b] - gamma) ? i : b), 0);
  const curveAbove = curve[iFar] > gamma;
  const yAt = (x: number) => curve[Math.round(x * 399)];
  const circular = e === 0;
  const phaseLine = (x: number, text: string, xanchor: "left" | "center" | "right") => vline(x, text, { at: yAt(x) > mid ? "bottom" : "top", xanchor });
  const marks = ann(
    { shapes: hline(gamma).shapes },
    { annotations: [{ xref: "x", yref: "y", x: xs[iFar], y: gamma, xanchor: xs[iFar] < 0.2 ? "left" : xs[iFar] > 0.8 ? "right" : "center", yanchor: curveAbove ? "top" : "bottom", text: `γ = ${gamma.toFixed(2)} km/s (systemic velocity)`, showarrow: false, font: { size: 10, color: p.text2 }, bgcolor: hexA(p.surface, 0.75), borderpad: 2 }] },
    span(1.015, lo, hi, `2K₁ =<br>${(2 * Ka).toFixed(Ka < 10 ? 2 : 1)}<br>km/s`, { xref: "paper", tick: 0.006 }),
    circular ? phaseLine(0, "φ = 0: t_periastron (reference time)", "left") : phaseLine(0, "periastron (φ = 0)", "left"),
    !circular && phaseLine(0.5, "apastron", "center"),
    topKey(
      `${circular ? "circular orbit (e = 0, ω undefined)" : `e = ${e.toFixed(3)} · ω = ${w.toFixed(1)}°`} · K₁ = ${Ka.toFixed(2)} km/s${rvo.K2 ? ` · K₂ = ${Math.abs(rvo.K2).toFixed(2)} km/s` : ""} · P = ${el.period.toPrecision(5)} d`,
      rvo.K2 ? { x: 1, xanchor: "right" } : {},
    ),
  );
  return (
    <>
      <Plot
        height={330}
        data={tr}
        layout={{
          showlegend: !!rvo.K2,
          margin: { t: 30, r: 74 },
          ...marks,
          xaxis: { title: { text: `orbital phase from periastron (P = ${el.period.toPrecision(6)} d)` }, range: [0, 1] },
          yaxis: { title: { text: "RV [km/s] · + = receding" } },
        }}
      />
      <p className="note">
        How to read: the curve is the published Keplerian model of the star&apos;s line-of-sight velocity over one period. It swings around the systemic velocity γ (the velocity of the barycentre) with
        semi-amplitude K₁, so max − min = 2K₁.{" "}
        {circular
          ? "For a circular orbit the curve is a sinusoid and phase 0 is the published reference time."
          : `An eccentric orbit gives a skewed curve that changes fastest near periastron, and the midpoint of the swing is offset from γ by K₁·e·cos ω = ${(Ka * ecw).toFixed(2)} km/s.`}
      </p>
    </>
  );
}

function MassPlot({ rows }: { rows: Row[] }) {
  const p = palette();
  const items: Array<{ name: string; v: number; lo: number | null; hi: number | null; lowerOnly?: boolean }> = [];
  rows.forEach((r, i) => {
    const sfx = rows.length > 1 ? ` (#${i + 1})` : "";
    if (num(r.m1) != null) items.push({ name: `M₁${sfx}`, v: num(r.m1)!, lo: num(r.m1_lower), hi: num(r.m1_upper) });
    if (num(r.m2) != null) items.push({ name: `M₂${sfx}`, v: num(r.m2)!, lo: num(r.m2_lower), hi: num(r.m2_upper) });
    else if (num(r.m2_lower) != null) items.push({ name: `M₂${sfx}`, v: num(r.m2_lower)!, lo: null, hi: null, lowerOnly: true });
  });
  if (!items.length) return <div className="empty">No masses.</div>;
  const full = items.filter((x) => !x.lowerOnly);
  const lower = items.filter((x) => x.lowerOnly);
  const hasM2 = items.some((x) => x.name.startsWith("M₂"));
  const NS_MAX = 3; // M☉, roughly the maximum neutron-star mass
  const vals = items.flatMap((x) => [x.v, x.lo, x.hi].filter((v): v is number => v != null && v > 0));
  let xmin = Math.min(...vals);
  let xmax = Math.max(...vals) * (lower.length ? 2.2 : 1);
  if (hasM2) {
    xmin = Math.min(xmin, NS_MAX);
    xmax = Math.max(xmax, NS_MAX);
  }
  const range = [Math.log10(xmin) - 0.12, Math.log10(xmax) + 0.12];
  const fmtM = (v: number) => (v >= 10 ? v.toFixed(1) : v.toPrecision(3));
  const marks = hasM2
    ? ann(
        onLogX(vline(NS_MAX, undefined, {})),
        { shapes: [{ type: "rect", xref: "x", yref: "paper", x0: NS_MAX, x1: 10 ** range[1], y0: 0, y1: 1, fillcolor: hexA(p.text2, 0.05), line: { width: 0 }, layer: "below" }] },
        { annotations: [{ xref: "x", yref: "paper", x: Math.log10(NS_MAX), y: 1, xanchor: "left", yanchor: "bottom", yshift: 2, text: "≈3 M☉: maximum neutron-star mass →", showarrow: false, font: { size: 10, color: p.text2 } }] },
      )
    : ann();
  const combos = rows.map((r) => String(r.combination_method ?? ""));
  const spectroOnly = combos.some((c) => /SB[12]/i.test(c) && !/ASTRO|ORBITAL|ECL/i.test(c));
  return (
    <>
      <Plot
        height={Math.max(200, items.length * 60 + 70)}
        data={[
          {
            type: "scatter",
            mode: "markers+text",
            y: full.map((x) => x.name),
            x: full.map((x) => x.v),
            error_x: { type: "data", symmetric: false, array: full.map((x) => (x.hi != null ? x.hi - x.v : 0)), arrayminus: full.map((x) => (x.lo != null ? x.v - x.lo : 0)), color: p.s[0], thickness: 2, width: 6 },
            marker: { size: 11, color: p.s[0], line: { color: p.surface, width: 2 } },
            text: full.map((x) => `${fmtM(x.v)} M☉`),
            textposition: "bottom center",
            cliponaxis: false,
            textfont: { size: 10, color: p.text2 },
            hovertemplate: "%{y}: %{x:.3f} M☉<extra></extra>",
          },
          ...lower.map((x) => ({
            type: "scatter",
            mode: "lines+markers+text",
            y: [x.name, x.name],
            x: [x.v, x.v * 1.9],
            line: { color: p.s[0], width: 2, dash: "dot" },
            marker: { size: [14, 11], symbol: ["line-ns-open", "triangle-right"], color: p.s[0], line: { color: p.s[0], width: 2 } },
            text: [`≥ ${fmtM(x.v)} M☉ (only a lower bound is published)`, ""],
            textposition: "top right",
            textfont: { size: 10, color: p.text2 },
            hovertemplate: `${x.name} ≥ ${x.v.toFixed(3)} M☉ (m2_lower; m2 not published)<extra></extra>`,
          })),
        ]}
        layout={{
          showlegend: false,
          xaxis: { title: { text: "mass [M☉] (log)" }, type: "log", range },
          yaxis: { categoryorder: "array", categoryarray: [...new Set(items.map((x) => x.name))].reverse() },
          margin: { l: 70, r: 20, t: hasM2 ? 26 : 10, b: 44 },
          ...marks,
        }}
      />
      <div className="note">
        {rows.map((r, i) => (
          <span key={i}>
            combination: {String(r.combination_method ?? "—")}, m1 reference: {String(r.m1_ref ?? "—")}
            {num(r.fluxratio) != null ? `, flux ratio ${fmt(r.fluxratio, 3)}` : ""}.{" "}
          </span>
        ))}
      </div>
      <p className="note">
        How to read: dots are median masses with 16th–84th percentile bars.{" "}
        {lower.length
          ? "Only m2_lower is published for M₂ (bar and arrow): a spectroscopic orbit alone does not give the inclination, so the mass function f(M) = (M₂ sin i)³ / (M₁ + M₂)² together with M₁ bounds M₂ only from below. "
          : spectroOnly
            ? "With a spectroscopic orbit only, the inclination is unknown and M₂ depends on the assumptions in the combination method. "
            : hasM2
              ? "The orbit solution constrains the inclination, so M₂ is an actual mass estimate rather than a minimum. "
              : ""}
        {hasM2
          ? `Shaded: above ≈3 M☉, roughly the maximum mass of a neutron star. A companion in this range that contributes little or no light cannot be a normal star or a neutron star, which makes it a black-hole candidate; a luminous companion of that mass is simply a massive star${rows.some((r) => num(r.fluxratio) != null) ? ", so compare with the flux ratio above" : ""}.`
          : ""}
      </p>
    </>
  );
}

function AccelPlot({ a }: { a: Row }) {
  const p = palette();
  const ax = num(a.acceleration_ra);
  const ay = num(a.acceleration_dec);
  if (ax == null || ay == null) return null;
  const ex = num(a.acceleration_ra_error) ?? 0;
  const ey = num(a.acceleration_dec_error) ?? 0;
  const mag = Math.hypot(ax, ay);
  const pa = (((Math.atan2(ax, ay) * 180) / Math.PI) % 360 + 360) % 360;
  const sig = mag > 0 ? Math.hypot(ax * ex, ay * ey) / mag : 0;
  const R = 1.3 * Math.max(Math.abs(ax) + ex, Math.abs(ay) + ey, 1e-6);
  const marks = ann(
    vline(0),
    hline(0),
    { annotations: [{ xref: "x", yref: "y", axref: "x", ayref: "y", ax: 0, ay: 0, x: ax, y: ay, text: "", showarrow: true, arrowhead: 2, arrowsize: 1.2, arrowwidth: 2, arrowcolor: p.s[0] }] },
    topKey(`|a| = ${mag.toPrecision(3)} mas/yr² at position angle ${pa.toFixed(0)}° (east of north)${sig > 0 ? ` · ≈ ${(mag / sig).toFixed(1)}σ (correlations ignored)` : ""}`),
  );
  return (
    <>
      <Plot
        height={300}
        data={[
          {
            type: "scatter",
            mode: "markers",
            x: [ax],
            y: [ay],
            error_x: { type: "data", array: [ex], color: p.text2, thickness: 1, width: 4 },
            error_y: { type: "data", array: [ey], color: p.text2, thickness: 1, width: 4 },
            marker: { size: 5, color: p.s[0] },
            hovertemplate: "a_α* %{x:.4f}, a_δ %{y:.4f} mas/yr²<extra>acceleration (1σ bars)</extra>",
          },
        ]}
        layout={{
          showlegend: false,
          margin: { t: 30 },
          xaxis: { title: { text: "acceleration in α* [mas/yr²] · east ←" }, range: [R, -R], zeroline: false },
          yaxis: { title: { text: "acceleration in δ [mas/yr²] · north ↑" }, range: [-R, R], scaleanchor: "x", scaleratio: 1, zeroline: false },
          ...marks,
        }}
      />
      <p className="note">
        How to read: the arrow is the photocentre&apos;s acceleration on the sky (how fast its proper motion changes), from the origin, with 1σ error bars at the tip. It is fitted when the orbital period is
        much longer than the ~5.5-year DR4 baseline, so only the curvature of the path is seen. The photocentre accelerates towards the projected position of the companion when the companion&apos;s share of the
        mass exceeds its share of the light (e.g. a dark companion), and away from it otherwise. The derivative of the acceleration (mas/yr³, table above) is not drawn because it has different units.
      </p>
    </>
  );
}

function CorrHeat({ vec }: { vec: (number | null)[] }) {
  const p = palette();
  const n = Math.round((1 + Math.sqrt(1 + 8 * vec.length)) / 2);
  const M = corrMatrixFromVector(vec, n);
  const lab = M.map((_, i) => `p${i + 1}`);
  return (
    <Plot
      height={340}
      data={[
        {
          type: "heatmap",
          x: lab,
          y: lab,
          z: M,
          zmin: -1,
          zmax: 1,
          colorscale: [
            [0, "#1757ac"],
            [0.5, p.grid],
            [1, "#dc3c3d"],
          ],
          hovertemplate: "%{y} × %{x}: %{z:.3f}<extra></extra>",
          colorbar: { thickness: 10 },
        },
      ]}
      layout={{ yaxis: { autorange: "reversed" }, margin: { l: 40, r: 10, t: 10, b: 40 } }}
    />
  );
}
