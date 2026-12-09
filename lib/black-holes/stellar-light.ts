// Pecaut & Mamajek dwarf sequence, v2022.04.16. Mass, Teff, radius, absolute G, BP−RP.
const dwarfs = [
  [0.102, 2810, 0.137, 14.26, 4.16],
  [0.162, 3060, 0.196, 12.45, 3.35],
  [0.37, 3430, 0.361, 10.05, 2.5],
  [0.57, 3850, 0.588, 8.16, 1.84],
  [0.7, 4440, 0.701, 6.83, 1.43],
  [0.88, 5270, 0.813, 5.553, 0.983],
  [0.98, 5660, 0.977, 4.801, 0.85],
  [1.06, 5930, 1.1, 4.325, 0.784],
  [1.33, 6550, 1.473, 3.26, 0.587],
  [1.61, 7220, 1.728, 2.51, 0.377],
  [1.88, 8100, 1.785, 1.98, 0.194],
  [2.18, 9700, 2.193, 1.0, -0.037],
  [3.38, 12300, 2.86, -0.01],
  [4.7, 15700, 3.36, -0.84],
  [5.4, 17000, 3.61, -1.19],
  [7.3, 20600, 4.06],
  [11.8, 26000, 5.71],
  [17.7, 31400, 7.16],
  [31, 38300, 9.22],
  [59, 44900, 13.43],
];
export function continuum(nm: number, temp: number, radius: number, pc: number, ag: number) {
  const w = nm * 1e-9;
  return (
    ((2 * Math.PI * 6.62607015e-34 * 299792458 ** 2) / (w ** 5 * Math.expm1(0.01438776877 / (w * temp)))) *
    ((radius * 6.957e8) / (pc * 3.08567758e16)) ** 2 *
    1e-9 *
    10 ** (-0.4 * ag * (nm / 640) ** -1.3)
  );
}
export function dwarfLight(mass: number) {
  if (!(mass >= dwarfs[0][0] && mass <= dwarfs.at(-1)![0])) return null;
  const i = Math.max(
      1,
      dwarfs.findIndex((r) => r[0] >= mass),
    ),
    a = dwarfs[i - 1],
    b = dwarfs[i];
  const t = Math.log(mass / a[0]) / Math.log(b[0] / a[0]);
  const mix = (x: number, y: number) => x + (y - x) * t;
  const template = (r: number[]) => {
    const flux = (nm: number) => continuum(nm, r[1], r[2], 10, 0) / continuum(nm, 5772, 1, 10, 0);
    return {
      g: r[3] ?? 4.67 - 2.5 * Math.log10(flux(640)),
      colour: r[4] ?? 0.82 - 2.5 * Math.log10(flux(510) / flux(780)),
    };
  };
  const p = template(a),
    q = template(b);
  return { temp: mix(a[1], b[1]), radius: mix(a[2], b[2]), g: mix(p.g, q.g), colour: mix(p.colour, q.colour) };
}
