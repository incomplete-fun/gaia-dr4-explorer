"use client";

import { useMemo } from "react";
import { useAnalysisValue } from "@/lib/client/analysisView";
import type { SourceData } from "@/lib/client/useSourceData";
import { useBackground, type KinBg } from "@/lib/client/background";
import { fmt, num, quantile } from "@/lib/astro";
import { KMS, MODEL, gauss, integrate, mulberry32, toGalactocentric, toLsr, vcirc, type Orbit } from "@/lib/galpot";
import { Card, KV, Tile } from "../ui";
import Plot, { palette } from "../Plot";
import { ann, arrow, band, corner, hline, label, region, vline, type AnnParts } from "../annot";
import type { Row } from "@/lib/types";

/** Inputs for the kinematic model, or the reason they are unavailable. */
function inputs(gs: Row | null, rvOverride: number | null) {
  if (!gs) return { error: "Waiting for gaia_source…" } as const;
  const ra = num(gs.ra);
  const dec = num(gs.dec);
  const plx = num(gs.parallax);
  const bias = num(gs.tentative_parallax_bias) ?? 0;
  const eplx = num(gs.parallax_error);
  const pmra = num(gs.pmra);
  const pmdec = num(gs.pmdec);
  const rvCat = num(gs.radial_velocity);
  const rv = rvCat ?? rvOverride;
  if (ra == null || dec == null || pmra == null || pmdec == null) return { error: "This source has no proper motion (2-parameter solution), so its space motion is unknown." } as const;
  if (plx == null || eplx == null) return { error: "No parallax is available." } as const;
  const plxc = plx - bias;
  if (plxc <= 0 || plxc / eplx < 5) return { error: `The parallax is not precise enough for a distance (ϖ/σ = ${fmt(plxc / eplx, 2)}; at least 5 is needed).` } as const;
  if (rv == null) return { needRv: true } as const;
  return {
    ra,
    dec,
    plx: plxc,
    eplx,
    pmra,
    pmdec,
    epmra: num(gs.pmra_error) ?? 0,
    epmdec: num(gs.pmdec_error) ?? 0,
    rv,
    erv: rvCat != null ? (num(gs.radial_velocity_error) ?? 0) : 0,
    rvAssumed: rvCat == null,
  } as const;
}

export default function Kinematics({ d }: { d: SourceData }) {
  const gs = d.row("gaia_source");
  const [rvText, setRvText] = useAnalysisValue("rv", "", (v) => /^[+\d.eE-]{0,24}$/.test(v));
  const rvOverride = rvText.trim() !== "" && Number.isFinite(Number(rvText)) ? Number(rvText) : null;
  const inp = inputs(gs, rvOverride);

  const rvInput = (
    <label>
      assume RV [km/s]
      <input type="text" value={rvText} placeholder="e.g. 0" onChange={(e) => setRvText(e.target.value)} style={{ width: 80 }} />
    </label>
  );

  if ("error" in inp) {
    return (
      <div className="grid">
        <Card title="Galactic kinematics" className="span-12">
          <div className="empty">{inp.error}</div>
        </Card>
      </div>
    );
  }
  if ("needRv" in inp) {
    return (
      <div className="grid">
        <Card title="Galactic kinematics" hint="Space velocities and orbits need a radial velocity; DR4 has none for this source." className="span-12" right={rvInput}>
          <div className="empty">Enter an assumed radial velocity to explore the kinematics anyway; every result will be labelled as assumed.</div>
        </Card>
      </div>
    );
  }
  return <KinematicsBody inp={inp} rvInput={inp.rvAssumed ? rvInput : null} sourceId={d.sourceId} />;
}

type Inp = Exclude<ReturnType<typeof inputs>, { error: string } | { needRv: true }>;

function KinematicsBody({ inp, rvInput, sourceId }: { inp: Inp; rvInput: React.ReactNode; sourceId: string }) {
  const bg = useBackground<KinBg>("kin");
  const p = palette();

  const model = useMemo(() => {
    const ph = toGalactocentric(inp.ra, inp.dec, 1 / inp.plx, inp.pmra, inp.pmdec, inp.rv);
    const orbit = integrate(ph, 2, 0.5, 4);
    const lsr = toLsr(ph.U, ph.V, ph.W);
    // Monte Carlo over the astrometric and RV uncertainties (correlations ignored).
    const rng = mulberry32(Number(BigInt(sourceId) % 2147483647n));
    const mc: Array<Pick<Orbit, "rperi" | "rapo" | "zmax" | "ecc" | "Lz">> = [];
    for (let i = 0; i < 60; i++) {
      const plx = inp.plx + inp.eplx * gauss(rng);
      if (plx <= 0) continue;
      const q = toGalactocentric(inp.ra, inp.dec, 1 / plx, inp.pmra + inp.epmra * gauss(rng), inp.pmdec + inp.epmdec * gauss(rng), inp.rv + inp.erv * gauss(rng));
      const o = integrate(q, 2, 1, 1000);
      mc.push({ rperi: o.rperi, rapo: o.rapo, zmax: o.zmax, ecc: o.ecc, Lz: o.Lz });
    }
    const R = Math.hypot(ph.x, ph.y);
    const phi = Math.atan2(ph.y, -ph.x); // azimuth from the Sun's direction
    // cylindrical velocities: vR outward, vphi in the rotation direction
    const vR = ((ph.x * ph.vx + ph.y * ph.vy) / R) / 1.0227121650537077;
    const vphi = ((-ph.x * ph.vy + ph.y * ph.vx) / R) / 1.0227121650537077;
    return { ph, orbit, lsr, mc, R, phi, vR, vphi };
  }, [inp, sourceId]);

  const { ph, orbit, lsr, mc } = model;
  // Toomre components in the Galactocentric cylindrical frame, relative to circular rotation at V0.
  // (Heliocentric/LSR velocities would mislabel distant disc stars through differential rotation.)
  const vz = ph.vz / KMS;
  const tX = model.vphi - MODEL.V0;
  const tY = Math.hypot(model.vR, vz);
  const vtot = Math.hypot(tX, tY);
  const pop = vtot < 70 ? "thin disc-like" : vtot < 180 ? "thick disc-like" : "halo-like";
  const ci = (k: keyof (typeof mc)[number], digits = 3) => {
    const v = mc.map((m) => m[k]).sort((a, b) => a - b);
    if (v.length < 10) return "";
    return ` [${fmt(quantile(v, 0.16), digits)}, ${fmt(quantile(v, 0.84), digits)}]`;
  };
  const assumed = inp.rvAssumed ? " (assumed RV)" : "";

  return (
    <div className="grid">
      <Card
        title="Galactic kinematics"
        hint={`Model: ${MODEL.label}. Distance = 1/ϖ (bias-corrected); RV ${inp.rvAssumed ? `assumed = ${inp.rv} km/s` : "from DR4"}. Orbits are integrated for 2 Gyr.`}
        className="span-12"
        right={rvInput}
      >
        <div className="tiles">
          <Tile k={`U, V, W (LSR)${assumed}`} v={`${fmt(lsr.U, 3)}, ${fmt(lsr.V, 3)}, ${fmt(lsr.W, 3)}`} unit="km/s" e="U → GC, V → rotation, W → NGP" />
          <Tile k="Velocity vs circular rotation" v={fmt(vtot, 3)} unit="km/s" e={`${pop} (Toomre)`} />
          <Tile k="Galactocentric R, z" v={`${fmt(model.R, 4)}, ${fmt(ph.z, 3)}`} unit="kpc" e={`φ = ${fmt((model.phi * 180) / Math.PI, 3)}° from the Sun`} />
          <Tile k="v_R, v_φ" v={`${fmt(model.vR, 3)}, ${fmt(model.vphi, 3)}`} unit="km/s" e={`v_c(R) = ${fmt(vcirc(model.R), 3)} km/s`} />
          <Tile k="Eccentricity" v={fmt(orbit.ecc, 3)} e={`68%${ci("ecc", 2)}`} />
          <Tile k="z_max" v={fmt(orbit.zmax, 3)} unit="kpc" e={`68%${ci("zmax")}`} />
          <Tile k="L_z" v={fmt(orbit.Lz, 4)} unit="kpc km/s" e={orbit.Lz < 0 ? "retrograde" : "prograde"} />
        </div>
      </Card>

      <Card title="Toomre diagram" hint={`Galactocentric velocities relative to circular rotation (V0 = ${MODEL.V0} km/s): azimuthal lag vs the combined radial–vertical component. Dashed circles at 70 and 180 km/s roughly separate thin disc, thick disc and halo. The distance from the origin is the star's speed relative to a circular disc orbit; the dotted line at v_φ − V0 = −${MODEL.V0} km/s is zero rotation, and stars left of it orbit the Galaxy backwards (retrograde).`} className="span-6">
        <Toomre bg={bg} x={tX} y={tY} p={p} />
        <p className="note">How to read: disc stars crowd near the origin because they move almost on circular orbits; older, hotter populations spread outward. The boundaries are kinematic rules of thumb, not a chemical classification.</p>
      </Card>
      <Card title="U–V velocity plane" hint="Heliocentric U (positive towards the Galactic centre) vs V (positive in the direction of rotation), over a random DR4 sample with RVs. The Sun sits at (0, 0); the local standard of rest at (−11.1, −12.2) km/s. Labelled circles mark well-known moving groups (approximate centres), clumps of stars sharing a velocity because of dissolved clusters or resonances with the bar and spiral arms." className="span-6">
        <UVPlane bg={bg} U={ph.U} V={ph.V} p={p} />
        <p className="note">How to read: shading is the density of sample stars (darker in light theme / brighter in dark theme = more stars). Disc stars cluster within a few tens of km/s of the Sun; halo stars, with little or no net rotation, scatter widely around V ≈ −230 km/s.</p>
      </Card>

      <Card title="Orbit seen from above" hint="Galactocentric x–y plane, 2 Gyr forward integration. GC at the origin; the Sun at x = −8 kpc. The disc rotates clockwise in this view (arrow on the solar circle). Dotted circles are the pericentre and apocentre distances (3-D radii, so a tilted orbit can project inside the inner circle)." className="span-6">
        <OrbitXY orbit={orbit} p={p} />
        <p className="note">How to read: a nearly circular disc orbit traces a thin ring; an eccentric orbit fills a rosette between r_peri and r_apo. The small arrow at the star shows its current direction of motion: with the rotation arrow it is prograde, against it retrograde.</p>
      </Card>
      <Card title="Meridional plane" hint="Cylindrical radius R vs height z along the same orbit. Horizontal dotted lines: ± z_max, the largest height reached; arcs: r_peri and r_apo, the closest and farthest 3-D distances from the GC (arcs of constant r = √(R² + z²)). The shaded band is the thin disc's typical half-thickness (scale height ≈ 0.3 kpc)." className="span-6">
        <OrbitRz orbit={orbit} p={p} />
        <p className="note">How to read: disc orbits fill a box hugging z = 0; thick-disc orbits reach about 1 kpc; halo orbits fill a wide, often tilted region and plunge through the plane at all radii.</p>
      </Card>

      <Card title="Orbital parameters" hint={`Best-fit orbit; brackets give the 16–84% range from ${mc.length} Monte-Carlo orbits drawn from the parallax, proper-motion and RV uncertainties (correlations ignored).`} className="span-6">
        <KV
          items={[
            ["pericentre r_peri", `${fmt(orbit.rperi, 3)} kpc${ci("rperi")}`],
            ["apocentre r_apo", `${fmt(orbit.rapo, 3)} kpc${ci("rapo")}`],
            ["eccentricity", `${fmt(orbit.ecc, 3)}${ci("ecc", 2)}`],
            ["z_max", `${fmt(orbit.zmax, 3)} kpc${ci("zmax")}`],
            ["L_z (prograde > 0)", `${fmt(orbit.Lz, 4)} kpc km/s${ci("Lz", 4)}`],
            ["energy E", `${fmt(orbit.E, 4)} km²/s²`],
            ["integration", `leapfrog, 0.5 Myr steps, relative energy drift ${orbit.dE.toExponential(1)}`],
          ]}
        />
        <div className="note">Distances from 1/ϖ are biased when ϖ/σ is modest; treat the orbit as indicative. The potential is a smooth, static, axisymmetric model with no bar or spiral arms.</div>
      </Card>
      <Card title="Orbital radius and height over time" hint="Spherical radius r(t) and height z(t) along the orbit, forward in time from today (t = 0). Dotted lines mark r_peri and r_apo (top) and ± z_max (bottom): the orbit oscillates between them, radially and vertically at different frequencies." className="span-6">
        <OrbitTime orbit={orbit} p={p} />
      </Card>
    </div>
  );
}

type Pal = ReturnType<typeof palette>;

function circle(r: number, upper = true) {
  const n = 120;
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = (upper ? Math.PI : 2 * Math.PI) * (i / n);
    xs.push(r * Math.cos(a));
    ys.push(r * Math.sin(a));
  }
  return { xs, ys };
}

function Toomre({ bg, x, y, p }: { bg: KinBg | null; x: number; y: number; p: Pal }) {
  const data = useMemo(() => {
    if (!bg) return null;
    return { x: bg.vphi.map((v) => v - MODEL.V0), y: bg.vR.map((v, i) => Math.hypot(v, bg.vz[i])) };
  }, [bg]);
  const rmax = Math.max(250, Math.hypot(x, y) * 1.15);
  const traces: Record<string, unknown>[] = [];
  if (data) traces.push({ type: "scattergl", mode: "markers", x: data.x, y: data.y, marker: { size: 2, color: p.muted, opacity: 0.5 }, name: `DR4 sample (${data.x.length.toLocaleString()} stars with RV)`, hoverinfo: "skip" });
  for (const r of [70, 180]) {
    const c = circle(r);
    traces.push({ type: "scatter", mode: "lines", x: c.xs, y: c.ys, line: { color: p.text2, width: 1, dash: "dash" }, showlegend: false, hoverinfo: "skip" });
  }
  traces.push({ type: "scatter", mode: "markers", x: [x], y: [y], marker: { size: 16, symbol: "star", color: p.s[1], line: { color: p.surface, width: 2 } }, name: "This source", hovertemplate: "v_φ − V0 %{x:.1f}, √(v_R²+v_z²) %{y:.1f} km/s<extra></extra>" });
  // Population labels inside each annulus, along the bottom of the prograde side (few stars have both small
  // v_R and v_z there); the inner labels are dropped when the axes are zoomed out too far to separate them.
  const roomy = rmax <= 400;
  const V0 = MODEL.V0;
  return (
    <Plot
      height={380}
      data={traces}
      layout={{
        ...ann(
          {
            annotations: [
              roomy && { x: 0, y: 70, text: "70 km/s", showarrow: false, yshift: 8, font: { size: 10, color: p.text2 } },
              { x: 0, y: 180, text: "180 km/s", showarrow: false, yshift: 8, font: { size: 10, color: p.text2 } },
            ].filter(Boolean) as Record<string, unknown>[],
          },
          roomy && label(35, 0, "thin disc", { size: 9, yanchor: "bottom" }),
          label(125, 0, "thick disc", { size: 9, yanchor: "bottom" }),
          label(215 * Math.cos(0.9), 215 * Math.sin(0.9), "halo", { size: 9 }),
          vline(-V0, "v_φ = 0: ← retrograde | prograde →", { at: "top", xanchor: "left" }),
        ),
        xaxis: { title: { text: "v_φ − V0 [km/s] (lag behind circular rotation)" }, range: [-rmax, rmax * 0.6] },
        yaxis: { title: { text: "√(v_R² + v_z²) [km/s]" }, range: [0, rmax], scaleanchor: "x", scaleratio: 1 },
        legend: { y: -0.2, yanchor: "top" },
      }}
    />
  );
}

// Approximate heliocentric (U, V) centres of well-known moving groups [km/s], U positive towards the GC.
const MOVING_GROUPS: Array<{ name: string; U: number; V: number; ax: number; ay: number }> = [
  { name: "Hyades", U: -30, V: -20, ax: -45, ay: -22 },
  { name: "Pleiades", U: -12, V: -22, ax: 45, ay: 24 },
  { name: "Sirius", U: 9, V: 3, ax: 40, ay: -26 },
  { name: "Hercules", U: -35, V: -50, ax: -45, ay: 22 },
];

function UVPlane({ bg, U, V, p }: { bg: KinBg | null; U: number; V: number; p: Pal }) {
  const span = Math.max(120, Math.abs(U) * 1.2, Math.abs(V) * 1.2);
  const showGroups = span <= 200;
  const vNoRot = -(MODEL.V0 + MODEL.sunPec.V); // heliocentric V of a star with v_φ = 0 near the Sun
  const parts: Array<AnnParts | false> = [
    // The Sun is the origin of heliocentric velocities.
    { shapes: [{ type: "line", xref: "x", yref: "paper", x0: 0, x1: 0, y0: 0, y1: 1, line: { color: p.grid, width: 1 } }, { type: "line", xref: "paper", yref: "y", x0: 0, x1: 1, y0: 0, y1: 0, line: { color: p.grid, width: 1 } }] },
    corner("heliocentric · Sun at (0, 0)<br>U > 0 → GC · V > 0 → rotation", "top-left", { size: 9 }),
    span > -vNoRot && hline(vNoRot, "v_φ ≈ 0 (no rotation, halo-like)", { at: "right", yanchor: "top" }),
    !showGroups && corner("moving groups (within ~50 km/s of the Sun)<br>are not marked at this scale", "bottom-right", { size: 9 }),
  ];
  if (showGroups)
    for (const g of MOVING_GROUPS) {
      // Flip the label to the other side if it would land on the source's star (≈ 2·span/300 km/s per pixel).
      const kpp = (2 * span) / 300;
      const onStar = Math.hypot(g.U + g.ax * kpp - U, g.V - g.ay * kpp - V) < 18 * kpp;
      const ax = onStar ? -g.ax : g.ax;
      const ay = onStar ? -g.ay : g.ay;
      parts.push(region(g.U - 6, g.U + 6, g.V - 6, g.V + 6, undefined, { shape: "circle", fill: 0 }));
      parts.push(label(g.U, g.V + (ay < 0 ? 6 : -6), g.name, { arrow: true, ax, ay, size: 9 }));
    }
  return (
    <Plot
      height={380}
      data={[
        ...(bg
          ? [
              {
                type: "histogram2d",
                x: bg.U,
                y: bg.V,
                xbins: { start: -span, end: span, size: span / 60 },
                ybins: { start: -span, end: span, size: span / 60 },
                colorscale: [[0, "rgba(0,0,0,0)"], [1e-9, String(p.seq[0][1])], [1, String(p.seq[1][1])]],
                zmin: 0,
                showscale: false,
                zsmooth: false,
                hovertemplate: "U %{x}, V %{y}: %{z} stars<extra></extra>",
                name: "DR4 sample",
              },
            ]
          : []),
        { type: "scatter", mode: "markers", x: [U], y: [V], marker: { size: 16, symbol: "star", color: p.s[1], line: { color: p.surface, width: 2 } }, name: "This source", hovertemplate: "U %{x:.1f}, V %{y:.1f} km/s<extra></extra>" },
      ]}
      layout={{ ...ann(...parts), showlegend: false, xaxis: { title: { text: "U [km/s] (→ GC)" }, range: [-span, span] }, yaxis: { title: { text: "V [km/s] (→ rotation)" }, range: [-span, span], scaleanchor: "x", scaleratio: 1 } }}
    />
  );
}

/** Circle of radius r about the origin as a dotted shape plus a label at angle `deg`. */
function ring(r: number, text: string, deg: number, p: Pal, xanchor: "left" | "right" = "left", yanchor: "top" | "bottom" = "bottom"): AnnParts {
  const a = (deg * Math.PI) / 180;
  return {
    shapes: [{ type: "circle", xref: "x", yref: "y", x0: -r, x1: r, y0: -r, y1: r, line: { color: p.text2, width: 1, dash: "dot" }, layer: "below" }],
    annotations: label(r * Math.cos(a), r * Math.sin(a), text, { size: 9, xanchor, yanchor }).annotations,
  };
}

function OrbitXY({ orbit, p }: { orbit: Orbit; p: Pal }) {
  const lim = Math.max(10, orbit.rapo * 1.08);
  const sc = circle(MODEL.R0, false);
  const R0 = MODEL.R0;
  // Direction of motion today: from the current position to the point ~6% of the plot width along the orbit.
  let k = 1;
  while (k < orbit.x.length - 1 && Math.hypot(orbit.x[k] - orbit.x[0], orbit.y[k] - orbit.y[0]) < 0.12 * lim) k++;
  const hasDir = orbit.x.length > 2 && Math.hypot(orbit.x[k] - orbit.x[0], orbit.y[k] - orbit.y[0]) > 0.05 * lim;
  const rot = (deg: number) => [R0 * Math.cos((deg * Math.PI) / 180), R0 * Math.sin((deg * Math.PI) / 180)] as const;
  // Rotation arrow on the far (lower-right) side of the solar circle, away from the Sun and nearby stars.
  const [ax0, ay0] = rot(-50);
  const [ax1, ay1] = rot(-95);
  const extra = ann(
    // r_apo labelled at upper right, r_peri at lower right, the solar circle at lower left, so they stay apart.
    orbit.rperi > 0.03 * lim && ring(orbit.rperi, `r_peri ${fmt(orbit.rperi, 3)} kpc`, -20, p, "left", "top"),
    ring(orbit.rapo, `r_apo ${fmt(orbit.rapo, 3)} kpc`, 40, p, "left", "bottom"),
    label(R0 * Math.cos((-130 * Math.PI) / 180), R0 * Math.sin((-130 * Math.PI) / 180), "solar circle", { size: 9, xanchor: "right", yanchor: "top" }),
    label(0, 0, "GC", { size: 9, xanchor: "left", yanchor: "bottom" }),
    arrow(ax0, ay0, ax1, ay1, "Galactic rotation", { size: 9 }),
    hasDir && arrow(orbit.x[0], orbit.y[0], orbit.x[k], orbit.y[k], "", { color: p.text, width: 1.5 }),
  );
  return (
    <Plot
      height={400}
      data={[
        { type: "scatter", mode: "lines", x: sc.xs, y: sc.ys, line: { color: p.grid, width: 1, dash: "dot" }, name: "R = 8 kpc", hoverinfo: "skip" },
        { type: "scattergl", mode: "lines", x: orbit.x, y: orbit.y, line: { color: p.s[0], width: 1 }, name: "orbit (2 Gyr)", hoverinfo: "skip" },
        { type: "scatter", mode: "markers", x: [0], y: [0], marker: { size: 10, symbol: "x", color: p.text2 }, name: "Galactic centre" },
        { type: "scatter", mode: "markers", x: [-MODEL.R0], y: [0], marker: { size: 11, symbol: "circle-dot", color: p.s[3], line: { color: p.surface, width: 1 } }, name: "Sun" },
        { type: "scatter", mode: "markers", x: [orbit.x[0]], y: [orbit.y[0]], marker: { size: 14, symbol: "star", color: p.s[1], line: { color: p.surface, width: 2 } }, name: "source today" },
      ]}
      layout={{ ...extra, legend: { y: -0.18, yanchor: "top" }, xaxis: { title: { text: "x [kpc] (Sun → GC is +x)" }, range: [-lim, lim] }, yaxis: { title: { text: "y [kpc] (rotation +y at the Sun)" }, range: [-lim, lim], scaleanchor: "x", scaleratio: 1 } }}
    />
  );
}

function OrbitRz({ orbit, p }: { orbit: Orbit; p: Pal }) {
  const rmax = Math.max(10, Math.max(...orbit.R) * 1.08);
  const zlim = Math.max(1, orbit.zmax * 1.15);
  // Arcs of constant spherical radius r (centred on the GC), labelled near the bottom of the plot.
  const arc = (r: number, text: string): AnnParts => {
    const zl = -0.85 * zlim;
    const Rl = r > Math.abs(zl) ? Math.sqrt(r * r - zl * zl) : null;
    // Small radii: label the arc where it crosses 45° instead.
    const pos = Rl != null ? [Rl, zl] : r * Math.SQRT1_2 < zlim ? [r * Math.SQRT1_2, -r * Math.SQRT1_2] : null;
    return {
      shapes: [{ type: "circle", xref: "x", yref: "y", x0: -r, x1: r, y0: -r, y1: r, line: { color: p.text2, width: 1, dash: "dot" }, layer: "below" }],
      annotations: pos && pos[0] < rmax ? label(pos[0], pos[1], text, { size: 9, xanchor: "left", yanchor: "middle" }).annotations : [],
    };
  };
  const extra = ann(
    band("y", -0.3, 0.3, "thin disc ≈ ±0.3 kpc", { opacity: 0.08, size: 9 }),
    hline(orbit.zmax, `z_max ${fmt(orbit.zmax, 3)} kpc`, { at: "right", yanchor: "bottom" }),
    hline(-orbit.zmax, undefined, {}),
    orbit.rperi > 0.2 && arc(orbit.rperi, "r_peri"),
    arc(orbit.rapo, "r_apo"),
  );
  return (
    <Plot
      height={400}
      data={[
        { type: "scattergl", mode: "lines", x: orbit.R, y: orbit.z, line: { color: p.s[0], width: 1 }, name: "orbit", hoverinfo: "skip" },
        { type: "scatter", mode: "markers", x: [MODEL.R0], y: [MODEL.zSun], marker: { size: 11, symbol: "circle-dot", color: p.s[3], line: { color: p.surface, width: 1 } }, name: "Sun" },
        { type: "scatter", mode: "markers", x: [orbit.R[0]], y: [orbit.z[0]], marker: { size: 14, symbol: "star", color: p.s[1], line: { color: p.surface, width: 2 } }, name: "source today" },
      ]}
      layout={{ ...extra, legend: { y: -0.18, yanchor: "top" }, xaxis: { title: { text: "R [kpc] (cylindrical, from the GC)" }, range: [0, rmax] }, yaxis: { title: { text: "z [kpc] (above / below the plane)" }, range: [-zlim, zlim] } }}
    />
  );
}

function OrbitTime({ orbit, p }: { orbit: Orbit; p: Pal }) {
  const r = orbit.x.map((x, i) => Math.hypot(x, orbit.y[i], orbit.z[i]));
  const t = orbit.t.map((v) => v * 1000);
  const extra = ann(
    hline(orbit.rapo, `r_apo ${fmt(orbit.rapo, 3)}`, { yref: "y", xref: "x", at: "right", yanchor: "bottom", size: 9 }),
    hline(orbit.rperi, `r_peri ${fmt(orbit.rperi, 3)}`, { yref: "y", xref: "x", at: "right", yanchor: "top", size: 9 }),
    hline(orbit.zmax, `+z_max ${fmt(orbit.zmax, 3)}`, { yref: "y2", xref: "x", at: "right", yanchor: "bottom", size: 9 }),
    hline(-orbit.zmax, `−z_max`, { yref: "y2", xref: "x", at: "right", yanchor: "top", size: 9 }),
    hline(0, undefined, { yref: "y2", xref: "x", color: p.grid, dash: "solid" }),
    { shapes: [{ type: "line", xref: "x", yref: "paper", x0: 0, x1: 0, y0: 0, y1: 1, line: { color: p.text2, width: 1, dash: "dot" } }] },
    label(0, 1, "today", { xref: "x", yref: "paper", xanchor: "left", yanchor: "top", size: 9 }),
  );
  return (
    <Plot
      height={360}
      data={[
        { type: "scattergl", mode: "lines", x: t, y: r, line: { color: p.s[0], width: 1.2 }, name: "r", xaxis: "x", yaxis: "y", hovertemplate: "t %{x:.0f} Myr: r %{y:.2f} kpc<extra></extra>" },
        { type: "scattergl", mode: "lines", x: t, y: orbit.z, line: { color: p.s[2], width: 1.2 }, name: "z", xaxis: "x", yaxis: "y2", hovertemplate: "t %{x:.0f} Myr: z %{y:.2f} kpc<extra></extra>" },
      ]}
      layout={{
        ...extra,
        showlegend: false,
        grid: { rows: 2, columns: 1, pattern: "coupled", roworder: "top to bottom" },
        xaxis: { title: { text: "time from today [Myr]" } },
        yaxis: { title: { text: "r (3-D) [kpc]" }, domain: [0.55, 1] },
        yaxis2: { title: { text: "z [kpc]" }, domain: [0, 0.45] },
      }}
    />
  );
}
