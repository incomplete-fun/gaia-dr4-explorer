// Small astronomy toolbox used by the visualisations. Everything here runs in the browser.

export const GAIA_T0_JD = 2455197.5; // Gaia time origin: BJD(TCB) - 2455197.5 = days since J2010.0
export const J2000_JD = 2451545.0;
export const K_KMS = 4.740470446; // km/s per (mas/yr / mas)

export function isNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}
export function num(v: unknown): number | null {
  if (isNum(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
}

// ---------------------------------------------------------------- time
/** Gaia epoch-photometry / RV time (BJD - 2455197.5) -> Julian Date */
export const gaiaTimeToJD = (t: number) => t + GAIA_T0_JD;
/** Julian epoch year (e.g. 2017.5) -> Gaia time in days */
export const jyearToGaiaTime = (y: number) => J2000_JD + (y - 2000) * 365.25 - GAIA_T0_JD;
export const gaiaTimeToJyear = (t: number) => 2000 + (t + GAIA_T0_JD - J2000_JD) / 365.25;
/** obs_time_tcb in nanoseconds since J2010.0 -> Gaia time (days) */
export const tcbNsToGaiaTime = (ns: number) => ns / 86400e9;
/**
 * On-board mission time (OBMT, ns) -> Gaia time (days since 2010.0, approximate).
 * Used by rvs_transit_description.ccd_obs_times, ap_rvs_epoch / ap_xp_epoch.observation_time and
 * transit_id (OBMT = 204800 * (transit_id >> 17)). Anchored on the documented start of nominal
 * operations, OBMT revolution 1078.3795 = 2014-07-25T10:30 UTC, with 1 revolution = 6 h. Ignores the
 * barycentric correction (±8 min) and UTC/TCB offsets, so it is good to a few minutes.
 */
export const OBMT_REV_NS = 21600e9;
export const obmtNsToGaiaTime = (ns: number) => 1666.4375 + (ns / OBMT_REV_NS - 1078.3795) / 4;
/** OBMT (ns) encoded in a transit_id. */
export function transitIdToObmtNs(transitId: string | number): number {
  const t = BigInt(transitId);
  return Number(204800n * ((t >> 17n) & 0x3ffffffffffn));
}

/** Gaia time -> ISO calendar date string (UTC-ish; adequate for axis labels) */
export function gaiaTimeToDate(t: number): string {
  const ms = (gaiaTimeToJD(t) - 2440587.5) * 86400000;
  return new Date(ms).toISOString().slice(0, 19).replace("T", " ");
}

// ---------------------------------------------------------------- formatting
export function sexagesimal(deg: number, hours: boolean): string {
  let v = hours ? deg / 15 : deg;
  const sign = v < 0 ? "-" : hours ? "" : "+";
  v = Math.abs(v);
  let a = Math.floor(v);
  let b = Math.floor((v - a) * 60);
  let c = ((v - a) * 60 - b) * 60;
  const prec = hours ? 3 : 2;
  if (Number(c.toFixed(prec)) >= 60) {
    c = 0;
    b += 1;
  }
  if (b >= 60) {
    b = 0;
    a += 1;
  }
  const pad = (x: number, w: number) => String(x).padStart(w, "0");
  return `${sign}${pad(a, 2)}${hours ? "h" : "°"}${pad(b, 2)}${hours ? "m" : "′"}${c.toFixed(prec).padStart(prec + 3, "0")}${hours ? "s" : "″"}`;
}

export function fmt(v: unknown, digits = 4): string {
  const n = num(v);
  if (n == null) {
    if (v == null) return "—";
    if (typeof v === "boolean") return v ? "true" : "false";
    if (Array.isArray(v)) return `[${v.length}]`;
    return String(v);
  }
  if (Number.isInteger(n) && Math.abs(n) < 1e15) return String(n);
  const a = Math.abs(n);
  if (a !== 0 && (a < 1e-3 || a >= 1e7)) return n.toExponential(Math.max(1, digits - 1));
  // `digits` significant figures, but never round away integer digits
  const intDigits = a >= 1 ? Math.floor(Math.log10(a)) + 1 : 0;
  return Number(n.toPrecision(Math.max(digits, intDigits))).toString();
}

/** value ± error with sensible rounding (2 significant figures on the error) */
/** Append a unit unless the value is missing ("—"). */
export function withUnit(s: string, unit: string): string {
  return s === "—" ? s : `${s} ${unit}`;
}

export function pm(v: unknown, e: unknown, unit = ""): string {
  const x = num(v);
  if (x == null) return "—";
  const s = num(e);
  if (s == null || s <= 0) return `${fmt(x, 5)}${unit ? " " + unit : ""}`;
  const dec = Math.max(0, 1 - Math.floor(Math.log10(s)));
  return `${x.toFixed(Math.min(dec, 10))} ± ${s.toFixed(Math.min(dec, 10))}${unit ? " " + unit : ""}`;
}

// ---------------------------------------------------------------- linear algebra
/** Solve A x = b for small dense symmetric positive systems (Gaussian elimination with partial pivoting). */
export function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-300) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((r, i) => r[n] / r[i]);
}

export function invert(A: number[][]): number[][] | null {
  const n = A.length;
  const cols: number[][] = [];
  for (let j = 0; j < n; j++) {
    const e = Array.from({ length: n }, (_, i) => (i === j ? 1 : 0));
    const x = solve(A, e);
    if (!x) return null;
    cols.push(x);
  }
  return A.map((_, i) => cols.map((c) => c[i]));
}

/** Weighted linear least squares: rows of design matrix X, observations y, weights w (=1/sigma^2). */
export function wls(X: number[][], y: number[], w?: number[]) {
  const p = X[0]?.length ?? 0;
  const N = Array.from({ length: p }, () => new Array(p).fill(0));
  const r = new Array(p).fill(0);
  X.forEach((row, i) => {
    const wi = w ? w[i] : 1;
    for (let a = 0; a < p; a++) {
      r[a] += wi * row[a] * y[i];
      for (let b = a; b < p; b++) N[a][b] += wi * row[a] * row[b];
    }
  });
  for (let a = 0; a < p; a++) for (let b = 0; b < a; b++) N[a][b] = N[b][a];
  const beta = solve(N, r);
  if (!beta) return null;
  const cov = invert(N);
  const resid = y.map((yi, i) => yi - X[i].reduce((s, x, k) => s + x * beta[k], 0));
  const chi2 = resid.reduce((s, e, i) => s + e * e * (w ? w[i] : 1), 0);
  return { beta, cov, resid, chi2, dof: y.length - p };
}

// ---------------------------------------------------------------- periodogram
/**
 * Generalised (floating-mean) Lomb–Scargle periodogram, Zechmeister & Kürster (2009).
 * Returns normalised power in [0,1] for each frequency (cycles per day).
 */
export function lombScargle(t: number[], y: number[], dy: (number | null)[] | null, freqs: number[]): number[] {
  const n = t.length;
  const w = new Float64Array(n);
  let W = 0;
  for (let i = 0; i < n; i++) {
    const e = dy?.[i];
    w[i] = e && e > 0 ? 1 / (e * e) : 1;
    W += w[i];
  }
  for (let i = 0; i < n; i++) w[i] /= W;
  let Y = 0;
  for (let i = 0; i < n; i++) Y += w[i] * y[i];
  let YY = 0;
  for (let i = 0; i < n; i++) YY += w[i] * (y[i] - Y) * (y[i] - Y);
  const out = new Array(freqs.length);
  for (let k = 0; k < freqs.length; k++) {
    const om = 2 * Math.PI * freqs[k];
    let C = 0, S = 0, YC = 0, YS = 0, CC = 0, CS = 0;
    for (let i = 0; i < n; i++) {
      const c = Math.cos(om * t[i]);
      const s = Math.sin(om * t[i]);
      const wi = w[i];
      C += wi * c;
      S += wi * s;
      YC += wi * y[i] * c;
      YS += wi * y[i] * s;
      CC += wi * c * c;
      CS += wi * c * s;
    }
    const SS = 1 - CC;
    const yc = YC - Y * C;
    const ys = YS - Y * S;
    const cc = CC - C * C;
    const ss = SS - S * S;
    const cs = CS - C * S;
    const D = cc * ss - cs * cs;
    out[k] = D > 0 && YY > 0 ? (ss * yc * yc + cc * ys * ys - 2 * cs * yc * ys) / (YY * D) : 0;
  }
  return out;
}

/** Frequency grid from 1/(baseline) to fmax with oversampling. Caps the number of points. */
export function freqGrid(t: number[], fmin: number, fmax: number, oversample = 5, maxN = 40000): number[] {
  const T = Math.max(...t) - Math.min(...t) || 1;
  let df = 1 / (oversample * T);
  let n = Math.ceil((fmax - fmin) / df);
  if (n > maxN) {
    n = maxN;
    df = (fmax - fmin) / n;
  }
  return Array.from({ length: n }, (_, i) => fmin + (i + 0.5) * df);
}

/** Least-squares Fourier series at a fixed frequency; returns an evaluator and the coefficients. */
export function fourierFit(t: number[], y: number[], dy: (number | null)[] | null, freq: number, nHarm: number) {
  const X = t.map((ti) => {
    const row = [1];
    for (let h = 1; h <= nHarm; h++) {
      row.push(Math.cos(2 * Math.PI * h * freq * ti), Math.sin(2 * Math.PI * h * freq * ti));
    }
    return row;
  });
  const w = dy ? dy.map((e) => (e && e > 0 ? 1 / (e * e) : 1)) : undefined;
  const fit = wls(X, y, w);
  if (!fit) return null;
  const evalAt = (tt: number) => {
    let s = fit.beta[0];
    for (let h = 1; h <= nHarm; h++) {
      s += fit.beta[2 * h - 1] * Math.cos(2 * Math.PI * h * freq * tt) + fit.beta[2 * h] * Math.sin(2 * Math.PI * h * freq * tt);
    }
    return s;
  };
  const rms = Math.sqrt(fit.resid.reduce((s, r) => s + r * r, 0) / Math.max(1, fit.resid.length));
  return { evalAt, beta: fit.beta, rms };
}

// ---------------------------------------------------------------- orbits
export function solveKepler(M: number, e: number): number {
  let E = e < 0.8 ? M : Math.PI;
  for (let i = 0; i < 50; i++) {
    const d = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    E -= d;
    if (Math.abs(d) < 1e-12) break;
  }
  return E;
}

export interface OrbitElements {
  period: number; // days
  tPeri: number; // Gaia time (days) of periastron
  e: number;
  omegaDeg?: number | null; // argument of periastron
}

export function meanAnomaly(t: number, o: OrbitElements) {
  return (2 * Math.PI * (t - o.tPeri)) / o.period;
}

/** Radial velocity of the primary: gamma + K [cos(nu + omega) + e cos omega] */
export function rvModel(t: number, o: OrbitElements, K: number, gamma: number): number {
  const E = solveKepler(((meanAnomaly(t, o) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), o.e);
  const nu = 2 * Math.atan2(Math.sqrt(1 + o.e) * Math.sin(E / 2), Math.sqrt(1 - o.e) * Math.cos(E / 2));
  const w = ((o.omegaDeg ?? 0) * Math.PI) / 180;
  return gamma + K * (Math.cos(nu + w) + o.e * Math.cos(w));
}

/** Photocentre displacement (mas) from Thiele–Innes constants: dRA* = B X + G Y, dDec = A X + F Y */
/**
 * Thiele–Innes constants (mas) of an NSS astrometric orbit row: the published A, B, F, G when present,
 * otherwise computed from the Campbell elements (semi_major_axis, inclination, arg_periastron,
 * pos_ascending_node), which DR4 publishes instead for some solution types (e.g. AstroSpectroSB1).
 */
export function thieleInnesFromRow(o: Record<string, unknown>): { A: number; B: number; F: number; G: number; fromCampbell: boolean } | null {
  const A = num(o.a_thiele_innes), B = num(o.b_thiele_innes), F = num(o.f_thiele_innes), G = num(o.g_thiele_innes);
  if (A != null && B != null && F != null && G != null) return { A, B, F, G, fromCampbell: false };
  const a = num(o.semi_major_axis), inc = num(o.inclination), w = num(o.arg_periastron), W = num(o.pos_ascending_node);
  if (a == null || inc == null || w == null || W == null) return null;
  const r = Math.PI / 180;
  const [cw, sw, cO, sO, ci] = [Math.cos(w * r), Math.sin(w * r), Math.cos(W * r), Math.sin(W * r), Math.cos(inc * r)];
  return { A: a * (cw * cO - sw * sO * ci), B: a * (cw * sO + sw * cO * ci), F: a * (-sw * cO - cw * sO * ci), G: a * (-sw * sO + cw * cO * ci), fromCampbell: true };
}

export function thieleInnesOffset(t: number, o: OrbitElements, A: number, B: number, F: number, G: number) {
  const E = solveKepler(((meanAnomaly(t, o) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), o.e);
  const X = Math.cos(E) - o.e;
  const Y = Math.sqrt(1 - o.e * o.e) * Math.sin(E);
  return { dra: B * X + G * Y, ddec: A * X + F * Y };
}

/** Campbell elements from Thiele-Innes (a0 in mas, i, omega, Omega in degrees). */
export function campbellFromThieleInnes(A: number, B: number, F: number, G: number) {
  // A+G = a0(1+cos i)cos(w+O), B-F = a0(1+cos i)sin(w+O), A-G = a0(1-cos i)cos(w-O), -B-F = a0(1-cos i)sin(w-O)
  const p = Math.hypot(A + G, B - F); // a0 (1 + cos i)
  const m = Math.hypot(A - G, B + F); // a0 (1 - cos i)
  const a0 = (p + m) / 2;
  const inc = (Math.acos(Math.max(-1, Math.min(1, (p - m) / (p + m)))) * 180) / Math.PI;
  const wpO = Math.atan2(B - F, A + G);
  const wmO = Math.atan2(-B - F, A - G);
  let w = (wpO + wmO) / 2;
  let O = (wpO - wmO) / 2;
  if (O < 0) {
    O += Math.PI;
    w += Math.PI;
  }
  const deg = (r: number) => (((r * 180) / Math.PI) % 360 + 360) % 360;
  return { a0, inc, omega: deg(w), Omega: deg(O) };
}

// ---------------------------------------------------------------- kinematics
const D2R = Math.PI / 180;
// ICRS -> Galactic rotation matrix (Hipparcos / Gaia convention)
const AG = [
  [-0.0548755604162154, -0.873437090234885, -0.4838350155487132],
  [0.4941094278755837, -0.4448296299600112, 0.7469822444972189],
  [-0.8676661490190047, -0.1980763734312015, 0.4559837761750669],
];

/** Heliocentric Galactic space velocity (U towards GC, V rotation, W NGP) in km/s. */
export function uvw(raDeg: number, decDeg: number, plx: number, pmra: number, pmdec: number, rv: number) {
  const a = raDeg * D2R;
  const d = decDeg * D2R;
  const p = [-Math.sin(a), Math.cos(a), 0];
  const q = [-Math.sin(d) * Math.cos(a), -Math.sin(d) * Math.sin(a), Math.cos(d)];
  const r = [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
  const k = K_KMS / plx;
  const v = [0, 1, 2].map((i) => p[i] * pmra * k + q[i] * pmdec * k + r[i] * rv);
  const g = AG.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);
  return { U: g[0], V: g[1], W: g[2] };
}

/** ICRS (deg) -> Galactic (deg) */
export function icrsToGal(raDeg: number, decDeg: number) {
  const a = raDeg * D2R;
  const d = decDeg * D2R;
  const r = [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
  const g = AG.map((row) => row[0] * r[0] + row[1] * r[1] + row[2] * r[2]);
  const l = (Math.atan2(g[1], g[0]) / D2R + 360) % 360;
  const b = Math.asin(Math.max(-1, Math.min(1, g[2]))) / D2R;
  return { l, b };
}

// ---------------------------------------------------------------- stats
export function quantile(sorted: number[], q: number) {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}
export function median(a: number[]) {
  return quantile([...a].sort((x, y) => x - y), 0.5);
}

/** Expand the upper-triangle column-major correlation vector used by NSS tables. */
export function corrMatrixFromVector(c: (number | null)[], n: number): (number | null)[][] {
  const M: (number | null)[][] = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : null)));
  let k = 0;
  for (let j = 1; j < n; j++) {
    for (let i = 0; i < j; i++) {
      const v = c[k++] ?? null;
      M[i][j] = v;
      M[j][i] = v;
    }
  }
  return M;
}

// ---------------------------------------------------------------- observer position & sky path
/** Approximate barycentric position of Gaia (≈ Earth–Moon barycentre scaled to L2) in AU, ICRS axes. */
export function observerPosition(jd: number) {
  const n = jd - J2000_JD;
  const g = (357.528 + 0.9856003 * n) * D2R;
  const L = 280.46 + 0.9856474 * n;
  const lam = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * D2R;
  const R = (1.00014 - 0.01671 * Math.cos(g) - 0.00014 * Math.cos(2 * g)) * 1.01; // L2 is ~1% further out
  const eps = (23.439 - 0.0000004 * n) * D2R;
  // Sun geocentric -> observer heliocentric is the negative
  return { X: -R * Math.cos(lam), Y: -R * Math.cos(eps) * Math.sin(lam), Z: -R * Math.sin(eps) * Math.sin(lam) };
}

/** Offsets (mas) of the apparent position from the reference position, for a 5-parameter model. */
export function skyPath(raDeg: number, decDeg: number, plx: number, pmra: number, pmdec: number, refEpochYr: number, t0Yr: number, t1Yr: number, n = 600) {
  const a = raDeg * D2R;
  const d = decDeg * D2R;
  const out = { t: [] as number[], dra: [] as number[], ddec: [] as number[] };
  for (let i = 0; i <= n; i++) {
    const yr = t0Yr + ((t1Yr - t0Yr) * i) / n;
    const jd = J2000_JD + (yr - 2000) * 365.25;
    const { X, Y, Z } = observerPosition(jd);
    const tau = yr - refEpochYr;
    out.t.push(yr);
    out.dra.push(pmra * tau + plx * (X * Math.sin(a) - Y * Math.cos(a)));
    out.ddec.push(pmdec * tau + plx * (X * Math.cos(a) * Math.sin(d) + Y * Math.sin(a) * Math.sin(d) - Z * Math.cos(d)));
  }
  return out;
}
