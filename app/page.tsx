import Link from "next/link";
import SearchBox from "@/components/SearchBox";

const EXAMPLES = [
  { id: "2014658283977848192", name: "Long-period variable in a binary", note: "LPV · SB1 orbit · RVS spectra" },
  { id: "4373465352415301632", name: "Gaia BH1", note: "Dormant black hole binary" },
  { id: "285412916263585024", name: "Double-lined spectroscopic binary", note: "Two measured velocities · 41.9-day orbit", tab: "spectra" },
  { id: "4318465066420528000", name: "Gaia BH3", note: "Astrometric + spectroscopic orbit" },
  { id: "5853498713190525696", name: "Proxima Centauri", note: "Nearest star · 768 mas parallax" },
  { id: "2125982599343482624", name: "RR Lyrae", note: "Prototype RR Lyrae pulsator" },
  { id: "1872046574983497216", name: "61 Cygni", note: "Bright nearby K dwarf" },
];

export default function Home() {
  return (
    <main className="landing">
      <h1>Gaia DR4 Explorer</h1>
      <p className="lead">
        Search by Gaia ID, object name, or sky coordinates to explore astrometry, photometry, light curves and
        periodograms, BP/RP and RVS spectra, radial velocities, binary orbits, astrophysical parameters, variability
        classifications, and every catalogue table it appears in. Data come live from the{" "}
        <a href="https://gea.esac.esa.int/archive/" target="_blank" rel="noreferrer">
          ESA Gaia Archive
        </a>
        .
      </p>
      <SearchBox autoFocus />
      <p className="note">Coordinates can be decimal degrees or sexagesimal, e.g. 14:29:43 −62:40:46.</p>
      <div className="controls"><Link href="/discover">Find stars by properties</Link><Link href="/compare">Compare DR4 sources</Link><Link href="/images">Gaia crowded-field images</Link></div>
      <div className="controls"><Link href="/planets">Exoplanet candidates</Link><Link href="/asteroids">Asteroid observations</Link><Link href="/dust">Dust along a line of sight</Link><Link href="/lists">Observing lists</Link></div>
      <div className="controls"><Link href="/black-holes">Dormant black holes</Link><Link href="/black-holes/candidates">Black hole candidates</Link></div>
      <div className="examples">
        {EXAMPLES.map((e) => (
          <Link key={e.id} className="example" href={`/source/${e.id}${e.tab ? "#" + e.tab : ""}`}>
            <div style={{ fontWeight: 600 }}>{e.name}</div>
            <div className="id">{e.id}</div>
            <div className="note" style={{ marginTop: 2 }}>{e.note}</div>
          </Link>
        ))}
      </div>
      <p className="note" style={{ marginTop: 28 }}>
        The archive is busy right after a release, so a first look-up can take 10–60 s. Results are cached afterwards.
      </p>
    </main>
  );
}
