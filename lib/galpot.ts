// Galactic kinematics: heliocentric -> Galactocentric transformation and orbit integration in an
// MWPotential2014-like model (Bovy 2015): power-law bulge with exponential cut-off, Miyamoto–Nagai
// disc and NFW halo, normalised so the circular speed at R0 is V0 with radial-force fractions
// 0.05 / 0.60 / 0.35. Runs in the browser; intended for illustration, not precision dynamics.

import { icrsToGal, uvw } from "./astro";

export const MODEL = {
  R0: 8.0, // kpc, Sun–GC distance (MWPotential2014 calibration)
  zSun: 0.0208, // kpc (Bennett & Bovy 2019)
  V0: 220, // km/s, circular speed at R0
  sunPec: { U: 11.1, V: 12.24, W: 7.25 }, // km/s, Schönrich, Binney & Dehnen (2010)
  bulge: { alpha: 1.8, rc: 1.9, frac: 0.05 },
  disc: { a: 3.0, b: 0.28, frac: 0.6 },
  halo: { a: 16.0, frac: 0.35 },
  label: "MWPotential2014-like (bulge + Miyamoto–Nagai disc + NFW halo), R0 = 8 kpc, V0 = 220 km/s, solar motion (11.1, 12.24, 7.25) km/s",
};

/** km/s -> kpc/Gyr */
export const KMS = 1.0227121650537077;

// ---- potential --------------------------------------------------------------------------------
const V0 = MODEL.V0 * KMS;
const R0 = MODEL.R0;
const { a: dA, b: dB } = MODEL.disc;
const GMd = (MODEL.disc.frac * V0 * V0 * Math.pow(R0 * R0 + (dA + dB) ** 2, 1.5)) / (R0 * R0);
const hA = MODEL.halo.a;
const nfwM = (r: number) => Math.log(1 + r / hA) - r / hA / (1 + r / hA);
const GMh = (MODEL.halo.frac * V0 * V0 * R0) / nfwM(R0);

// Bulge: rho ∝ r^-alpha exp(-(r/rc)^2); enclosed mass tabulated on a log grid.
const BR: number[] = [];
const BM: number[] = [];
(() => {
  const { alpha, rc } = MODEL.bulge;
  const n = 600;
  const rmin = 1e-4;
  const rmax = 200;
  let m = 0;
  let prevR = 0;
  let prevF = 0;
  for (let i = 0; i <= n; i++) {
    const r = rmin * Math.pow(rmax / rmin, i / n);
    const f = Math.pow(r, 2 - alpha) * Math.exp(-((r / rc) ** 2));
    // analytic start: ∫0^r r'^(2-alpha) dr' for the first cell
    m += i === 0 ? Math.pow(r, 3 - alpha) / (3 - alpha) : 0.5 * (f + prevF) * (r - prevR);
    BR.push(r);
    BM.push(m);
    prevR = r;
    prevF = f;
  }
  const mR0 = interpM(R0);
  const k = (MODEL.bulge.frac * V0 * V0 * R0) / mR0;
  for (let i = 0; i < BM.length; i++) BM[i] *= k; // now G*M(r)
})();
function interpM(r: number): number {
  if (r <= BR[0]) return BM[0] * Math.pow(r / BR[0], 3 - MODEL.bulge.alpha);
  if (r >= BR[BR.length - 1]) return BM[BM.length - 1];
  const t = (Math.log(r) - Math.log(BR[0])) / (Math.log(BR[BR.length - 1]) - Math.log(BR[0]));
  const i = Math.min(BR.length - 2, Math.floor(t * (BR.length - 1)));
  const f = (r - BR[i]) / (BR[i + 1] - BR[i]);
  return BM[i] + f * (BM[i + 1] - BM[i]);
}
// Bulge potential: Φ(r) = -GM(r)/r - ∫_r^∞ GM(r')/r'^2 dr' ... precomputed by outward integration.
const BPHI: number[] = (() => {
  const n = BR.length;
  const phi = new Array<number>(n).fill(0);
  // beyond the table, Φ = -GM_tot/r
  phi[n - 1] = -BM[n - 1] / BR[n - 1];
  for (let i = n - 2; i >= 0; i--) {
    const g1 = BM[i] / BR[i] ** 2;
    const g2 = BM[i + 1] / BR[i + 1] ** 2;
    phi[i] = phi[i + 1] - 0.5 * (g1 + g2) * (BR[i + 1] - BR[i]);
  }
  return phi;
})();
function bulgePhi(r: number): number {
  if (r >= BR[BR.length - 1]) return -BM[BM.length - 1] / r;
  if (r <= BR[0]) return BPHI[0];
  const t = (Math.log(r) - Math.log(BR[0])) / (Math.log(BR[BR.length - 1]) - Math.log(BR[0]));
  const i = Math.min(BR.length - 2, Math.floor(t * (BR.length - 1)));
  const f = (r - BR[i]) / (BR[i + 1] - BR[i]);
  return BPHI[i] + f * (BPHI[i + 1] - BPHI[i]);
}

/** Potential [kpc^2/Gyr^2] at Galactocentric (x, y, z) kpc. */
export function potential(x: number, y: number, z: number): number {
  const R2 = x * x + y * y;
  const r = Math.sqrt(R2 + z * z);
  const disc = -GMd / Math.sqrt(R2 + (dA + Math.sqrt(z * z + dB * dB)) ** 2);
  const halo = r > 0 ? (-GMh * Math.log(1 + r / hA)) / r : -GMh / hA;
  return disc + halo + bulgePhi(r);
}

/** Acceleration [kpc/Gyr^2]. */
export function accel(x: number, y: number, z: number): [number, number, number] {
  const R2 = x * x + y * y;
  const r2 = R2 + z * z;
  const r = Math.sqrt(r2) || 1e-6;
  // spherical parts
  const gb = interpM(r) / r2;
  const gh = (GMh * nfwM(r)) / r2;
  const gs = (gb + gh) / r;
  // Miyamoto–Nagai
  const zb = Math.sqrt(z * z + dB * dB);
  const D = R2 + (dA + zb) ** 2;
  const D32 = D * Math.sqrt(D);
  const gxy = GMd / D32;
  const gz = (GMd * (dA + zb)) / (D32 * zb);
  return [-(gs + gxy) * x, -(gs + gxy) * y, -(gs * z + gz * z)];
}

/** Circular speed [km/s] in the plane at R kpc. */
export function vcirc(R: number): number {
  const [ax] = accel(R, 0, 0);
  return Math.sqrt(-ax * R) / KMS;
}

// ---- coordinates ------------------------------------------------------------------------------
// Frame: x from the Sun towards the GC, y in the direction of Galactic rotation, z to the NGP;
// the GC is at the origin and the Sun at (-R0, 0, zSun). Rotation is then clockwise seen from the NGP,
// so the prograde angular momentum is Lz = -(x vy - y vx).

export interface Phase {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

/** Galactocentric phase-space point (kpc, kpc/Gyr) from astrometry + RV. */
export function toGalactocentric(ra: number, dec: number, distKpc: number, pmra: number, pmdec: number, rv: number): Phase & { U: number; V: number; W: number } {
  const { l, b } = icrsToGal(ra, dec);
  const L = (l * Math.PI) / 180;
  const B = (b * Math.PI) / 180;
  const v = uvw(ra, dec, 1 / distKpc, pmra, pmdec, rv); // parallax [mas] = 1/d[kpc]
  const s = MODEL.sunPec;
  return {
    x: distKpc * Math.cos(B) * Math.cos(L) - R0,
    y: distKpc * Math.cos(B) * Math.sin(L),
    z: distKpc * Math.sin(B) + MODEL.zSun,
    vx: (v.U + s.U) * KMS,
    vy: (v.V + s.V + MODEL.V0) * KMS,
    vz: (v.W + s.W) * KMS,
    U: v.U,
    V: v.V,
    W: v.W,
  };
}

/** Heliocentric UVW -> velocities relative to the LSR. */
export function toLsr(U: number, V: number, W: number) {
  return { U: U + MODEL.sunPec.U, V: V + MODEL.sunPec.V, W: W + MODEL.sunPec.W };
}

// ---- orbit integration ------------------------------------------------------------------------
export interface Orbit {
  t: number[]; // Gyr
  x: number[];
  y: number[];
  z: number[];
  R: number[];
  rperi: number;
  rapo: number;
  zmax: number;
  ecc: number;
  Lz: number; // prograde-positive, kpc km/s
  E: number; // (km/s)^2
  dE: number; // relative energy drift
}

/** Leapfrog (KDK) integration for `tGyr` with step `dtMyr`; keeps every `keep`-th point. */
export function integrate(p0: Phase, tGyr = 2, dtMyr = 0.5, keep = 4): Orbit {
  const dt = dtMyr / 1000;
  const n = Math.round(tGyr / dt);
  let { x, y, z, vx, vy, vz } = p0;
  const energy = () => 0.5 * (vx * vx + vy * vy + vz * vz) + potential(x, y, z);
  const E0 = energy();
  const out: Orbit = { t: [], x: [], y: [], z: [], R: [], rperi: Infinity, rapo: 0, zmax: 0, ecc: 0, Lz: 0, E: 0, dE: 0 };
  let [ax, ay, az] = accel(x, y, z);
  for (let i = 0; i <= n; i++) {
    const r = Math.sqrt(x * x + y * y + z * z);
    if (r < out.rperi) out.rperi = r;
    if (r > out.rapo) out.rapo = r;
    if (Math.abs(z) > out.zmax) out.zmax = Math.abs(z);
    if (i % keep === 0) {
      out.t.push(i * dt);
      out.x.push(x);
      out.y.push(y);
      out.z.push(z);
      out.R.push(Math.hypot(x, y));
    }
    if (i === n) break;
    vx += 0.5 * dt * ax;
    vy += 0.5 * dt * ay;
    vz += 0.5 * dt * az;
    x += dt * vx;
    y += dt * vy;
    z += dt * vz;
    [ax, ay, az] = accel(x, y, z);
    vx += 0.5 * dt * ax;
    vy += 0.5 * dt * ay;
    vz += 0.5 * dt * az;
  }
  const E1 = energy();
  out.ecc = (out.rapo - out.rperi) / (out.rapo + out.rperi);
  out.Lz = (-(p0.x * p0.vy - p0.y * p0.vx) / KMS);
  out.E = E0 / (KMS * KMS);
  out.dE = Math.abs((E1 - E0) / E0);
  return out;
}

/** Standard normal deviate. */
export function gauss(rng: () => number = Math.random): number {
  let u = 0;
  while (u === 0) u = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

/** Deterministic PRNG (mulberry32) so Monte-Carlo summaries do not flicker between renders. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
