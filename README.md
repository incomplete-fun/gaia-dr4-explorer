# Gaia DR4 Explorer

Type a Gaia DR4 `source_id` (e.g. `2014658283977848192`) and the app fetches every DR4 table that
contains the source, plus the DataLink products (epoch photometry, epoch RVs, RVS/XP spectra, epoch
astrometry, GSP-Phot MCMC), and renders them across eight tabs:

| Tab | Contents |
|---|---|
| Overview | key numbers, Aladin Lite sky view, CMD, Galactic position, data-product inventory, external links |
| Astrometry | distance posterior, proper-motion ellipses, predicted sky path, correlation matrix, RUWE and σϖ vs G against a DR4 sample, epoch-astrometry residuals with an independent 5-parameter refit |
| Kinematics & orbit | U/V/W, Toomre diagram (Galactocentric), U–V plane, 2-Gyr orbit in an MWPotential2014-like potential (x–y, R–z, r(t)/z(t)), orbital parameters with Monte-Carlo ranges; optional assumed RV |
| Photometry & variability | G/BP/RP light curves, generalised Lomb–Scargle periodogram + Fourier-fit folding, colour evolution, GSPC SED, vari_* statistics and classifier probabilities, period–amplitude diagram against DR4 RR Lyrae / Cepheids / LPVs |
| Spectra & RV | single- and double-lined epoch RVs with published Keplerian curves, component uncertainties and O−C residuals, mean & epoch RVS spectra (dynamic spectrum by time or orbital phase), Ca II triplet velocity profiles, RVS transit coverage, calibrated DR4 BP/RP flux with covariance bands, calibrated Gaia DR3 BP/RP spectrum (GAVO mirror), DR4 XP prototype spectrum of the source's SOM neuron, XP coefficients, epoch XP spectra |
| Binarity / NSS | orbital elements (incl. Campbell elements from Thiele–Innes), photocentre orbit, RV model, nss_masses, correlation matrix |
| Astrophysical parameters | Kiel diagram + CMD, physical HR diagram (FLAME L vs Teff with constant-radius lines), per-epoch parameters (ap_rvs_epoch / ap_xp_epoch), per-module comparison, GSP-Phot MCMC posteriors, GSP-Spec abundances, DSC, FLAME |
| Field & neighbours | cone search, survey overlay, field map, vector-point diagram, field CMD, parallax / proper-motion distributions, neighbour table |
| All tables | every table/row with column descriptions; CSV/JSON download |

A search with a `Gaia DR3` or `EDR3` prefix lists DR4 candidates from
`gaiadr4.dr3_neighbourhood`, with angular separation in mas, ΔG and the published probable-match flag.
Bare IDs and DR4 designations open the DR4 source directly. Enter ICRS coordinates in decimal
degrees or sexagesimal (RA in hours), or an object name resolved by CDS Sesame, to search by position.
For names with published proper motion, the cone is centred on the position propagated to J2017.5.
Results list the nearest DR4 sources and their G magnitudes.

Select **Compare releases** beside a DR3 counterpart for the paired measurements, uncertainties and sky offsets at J2017.5.

Save a source or a Discover selection to a named **Observing list**, or import `source_id,note` CSV. Lists and notes persist in IndexedDB in the current browser. Product filters can be combined, and CSV export preserves the exact IDs and notes. In Discover, the Epoch velocities filter additionally joins `all_source_rvs` and requires `external_apparent_grvs < 14`, because the archive flag also covers empty products ([ESA DR4 known issues, 2 December 2026](https://www.cosmos.esa.int/web/gaia/dr4-known-issues)).

**Find stars by properties** searches a sky region with archive-side magnitude, parallax, variability and product filters. Choose an editable example, inspect its ADQL, and select points on the apparent colour–magnitude diagram to open the matching sources.

The **Exoplanet candidates** browser filters the published candidate catalogue by detection method and period. Open a candidate to inspect transit visits, orbital measurements or companion masses.

**Asteroid observations** resolves a name or MPC number against `sso_source` and links CCD positions to transit G magnitudes and the mean reflectance spectrum using the negative Solar System source identifier.

Open **Dust along a line of sight** from Home or a source's Field tab. The plot uses paired GSP-Phot distances and G-band extinctions with asymmetric uncertainties, median extinction and counts by distance bin. Cones with over 1,000 usable stars are sampled by catalogue `random_index`.

Open **Compare DR4 sources** on the home page to paste up to eight IDs, or pin neighbours in the
Field tab and compare them with the target. The comparison URL preserves the source order.

In Field, lasso a proper-motion group and restrict its parallax to see the candidate members on the sky and CMD. An optional equal-area control field uses the same selection.

In the Photometry tab, select a light-curve point or visit from the list to inspect its G/BP/RP measurements, available epoch spectrum, radial velocities and processing flags. The inspector joins exact transit IDs and the analysis link preserves the selected visit.

Periodogram & folding includes the spectral window of the accepted visits, competing period folds and a brightness-versus-scan-angle plot joined by transit ID.

**Export plot notebook** downloads a Python 3 `.ipynb` from each Plotly figure with editable traces, layout and current axis ranges. The notebook embeds the displayed figure and lists the archive requests for the view. Folded light curves also retrieve the epoch data, apply the chosen band and quality mask, and recompute the phases and weighted Fourier fit with NumPy. The exported measurements are available offline.

**Copy analysis link** on a source saves the active tab and its controls in the URL, including the
photometric band and fold period, the applied field radius and the assumed radial velocity.
Existing links such as `#photometry` continue to open with the default settings.

Every plot is annotated to explain itself: reference lines and thresholds (e.g. RUWE 1.4, γ, ±RMS),
labelled regions (main sequence, giants, white dwarfs; thin/thick disc/halo), direction hints
("↑ brighter", "← hotter"), the source's own values written on the plot, and a "How to read"
caption under each card. Shared helpers are in `components/annot.ts`; note that on log axes Plotly
places annotations in log10 units but shapes in data units, so panels with log axes convert
positions locally.

## Status / verification

- **Verified against the live ESA archive:** every catalogue-table view, including the kinematics,
  quality-context, physical-HRD, epoch-parameter, RVS-transit, period–amplitude and field-distribution
  plots; the table probe, cone search, input validation, not-found state, and the production build
  (`next build` + `next start`).
- **Cache verified locally:** against a SQLite file and against a local libSQL server (`sqld`) over
  HTTP, which is the same client path Turso uses. Checked: a second visit makes zero TAP calls,
  HIT and MISS bodies are byte-identical (64-bit IDs included), the probe hits on reload, two
  concurrent cold requests create one ESA job, and an unreachable database falls back to ESA.
  Not yet run against a real Turso database.
- **Orbit model sanity checks:** circular speed 220 km/s at 8 kpc; energy drift ~1e-6 over 2 Gyr; the
  Sun's own orbit comes out nearly circular (e ≈ 0.07); Gaia BH3 comes out retrograde and eccentric
  (halo).
- **DataLink products verified against real DR4 data.** When ESA's DataLink service is unavailable, products with a bulk equivalent fall back to ESA's bulk-download repository
  (`https://cdn.gea.esac.esa.int/Gaia/gdr4/`, VOParquet files), reading just one source's rows with
  HTTP range requests (see *How it works*). With real DR4 data this checks the epoch RVs, mean RVS
  spectrum, Ca II profiles, XP coefficients, epoch photometry, epoch XP spectra, epoch RVS spectra,
  epoch astrometry and GSP-Phot MCMC panels. Two results confirm the conventions: the epoch-astrometry
  refit reproduces the catalogue parallax and proper motion (e.g. ϖ 0.176 vs 0.1757 mas), and Gaia
  BH3's epoch RVs fall on its published orbit with O−C RMS 1.5 km/s.
  Limits of the fallback: epoch RVS spectra, epoch XP spectra and epoch astrometry are in the
  repository only for the "golden sample" (nominally G_RVS < 14 / G < 16; some bright stars are
  missing), and the UI says so. Products with no bulk equivalent (`EPOCH_PHOTOMETRY_CCD`,
  `EPOCH_ASTROMETRY_BRIGHT`, the epoch flags) still need DataLink.
  For Gaia DR4 285412916263585024, DataLink and bulk Parquet both returned 13 double-lined transits.
  Applying the NSS exchange flag to velocity, uncertainty and validity together gives 12 assigned
  transits with primary/secondary Keplerian residual RMS of 1.59/1.61 km/s. Transits with a null
  assignment are plotted separately and are excluded from component residuals.
- The DR4 spectral view and two-source overlay on `/compare` use GaiaXPy 3.0.0's basic
  inverse bases, coefficient corrections, and BP/RP merge weights, on its 336–1020 nm grid.
  Shading propagates the full within-band coefficient covariance. The 685 flux and error
  samples for source 2014658283977848192 were checked against GaiaXPy. Rebuild the
  bundled model with `python3 scripts/build-xp-calibration.py PATH_TO_GAIAXPY_3.0.0_WHEEL`.
  The BSD license is in `public/calibration/LICENCE`. [GaiaXPy release](https://pypi.org/project/GaiaXPy/3.0.0/)
- **Extra spectra:** the calibrated Gaia DR3 BP/RP spectrum (400–800 nm, GAVO Data Center mirror,
  matched through `dr3_neighbourhood`) and the DR4 XP prototype spectrum of the source's UCA/OA SOM
  neuron (`ap_class` → `*_neuron_xp_spectra`). Verified with live data. The OA branch is untested:
  none of the test sources had an OA neuron.

**Find similar spectra** in the calibrated DR4 spectrum card compares a local, colour-selected sample. The ranking, normalised overlay and pointwise residual errors use the same DR4 calibration as the main plot.

For dense fields, the dust, spectral-twin and residual-image searches select a sky sample before fetching product details in batches of exact IDs. The spectral search shortlists 200 stars with G < 17.5 in the target's level-6 HEALPix cell and ranks up to 12 available spectra. Residual-image discovery checks the brightest 1,000 eligible stars in the cone.

The `/images` browser steps through Sky Mapper observations of the nine DR4 crowded
fields by acquisition time. Field & neighbours can limit the list to footprints
containing a source position. Preview pixels come from the primary FITS image and
markers from its WCS reference-star table. A preview uses spatial binning and an asinh
stretch. The original FITS download retains the detector pixels and background HDU.

The Discover residual-image example finds targets with diffuse-light products. On Field, load the 102 × 102 residual map and overlay SEAPipe detections. Flux pixels come from the ESA bulk product `Source_environment/ResidualImage`. The index is rebuilt by `scripts/build-cdn-index.py`.
[Gaia image documentation](https://gea.esac.esa.int/archive/documentation/GDR4/Data_processing/chap_sifcf/sec_sifcf-val/ssec_sifcf-val-image.html)

## Dormant black holes

Open **Dormant black holes** from the home page. The published catalogue includes dedicated orbital solutions and the Gaia team's confidence and rejection fields. The Explorer applies [ESA’s 22 December 2026 erratum](https://www.cosmos.esa.int/web/gaia/dr4-known-issues) to Gaia-BHOI-027 (source `1375023957225438976`), treating it as confidence level 3 rather than 2 in the catalogue filters, recovery benchmark and candidate snapshots. The original archive record remains available to inspect. The binary search and acceleration watchlist query one level-4 nested HEALPix cell at a time. Catalogue IDs remain exact when opening a source or saving an observing list.

**Browse potential candidates** includes 28 published confidence-level-2 systems, seven unlisted single-lined binaries and three unlisted astrometric or combined orbits. Both discovery screens require the lower companion mass to exceed 5 M☉ and twice the primary mass. The RV screen requires clear flags, significance ≥10 and 20 accepted velocities. The sky screen uses significance ≥5 and displays the original warnings. [Open the candidate page](https://gaia-dr4-explorer.vercel.app/black-holes/candidates)

On **Binarity / NSS**, compare ground-based velocities with the orbit, fit the Gaia sky positions and velocities together and vary the assumed companion light. The independent velocity table records the spectrograph, measurement uncertainty and fit provenance. The joint fit propagates the primary-mass prior and reports a local mass interval when the solution converges. The sky audit checks scan angle, neighbouring sources, phase coverage and alternative periods. In the mean RVS spectrum, injections of shifted cool-star, hydrogen-bearing stripped-star and stellar-pair lines measure sensitivity to additional light. A strong existing line response is flagged for inspection. [Gaia ground-based velocities](https://arxiv.org/html/2612.04279v1#A4.T2) · [Published orbit reassessments](https://arxiv.org/html/2612.09953v1#S2.T2)

The candidate page ranks follow-up targets using five checks on standard binary measurements. Open the benchmark to change the observing budget, view withheld catalogue labels and compare the results with sorting by lower mass alone. Injections at the seven RV leads’ actual visit times measure sensitivity to period and mass. Interpretation is limited to the selected samples and injected circular orbits.

**Search for an inner black-hole pair** compares a Keplerian outer orbit with a grid of stable Newtonian triples at the measured velocities. Check the held-out observations, detectable configurations, observing dates and required precision for the assumed component masses. In **Microlensing**, select an event and expand **Compare one lens with a binary lens**. Fit the Gaia flux and along-scan positions together, optionally adding an IRSA ZTF r-band object or a ground-based flux CSV. Each light curve has an independent blend fit. Component mass ranges require a preferred binary geometry and measurements of the angular Einstein radius and annual parallax. Light from unrelated stars can contribute to the fitted blend. [Microlensing explorer](https://gaia-dr4-explorer.vercel.app/black-holes?view=lensing)

To reproduce the snapshots, run these commands from the repository root with the project’s Node 24 environment. Download the two linked arXiv HTML versions as `gaia.html` and `followup.html`. Save the authors’ Gaia BH1 precision measurements as `bh1.csv`. These 115 velocities include 40 ESPRESSO epochs and were used in the dedicated DR4 BH1 orbit. [Pinned BH1 velocity CSV](https://raw.githubusercontent.com/pranav-nagarajan/Gaia-BH1-Precision-RVs/c8a0b0efc292254eab204489bb7cd978632062b9/all_data.csv)

```sh
node --import tsx scripts/build-black-hole-candidates.ts
uv run --no-project python scripts/build-bh-followup.py /path/to/gaia.html /path/to/followup.html /path/to/bh1.csv
node --import tsx scripts/build-bh-light.ts
node --import tsx scripts/build-bh-ranking.ts
```

The generators query ESA TAP and use ESA bulk products. Set `GAIA_PRODUCT_DIR` to reuse saved DataLink responses named `<PRODUCT><SOURCE_ID>.json`. The microlensing catalogue also includes the 28 published dark-remnant candidates. To rebuild those names and published mass intervals, save the ESA table page and run `python3 scripts/build-dark-lenses.py PAGE.html > lib/black-holes/dark-lenses.json`. [ESA Table 15.7](https://gea.esac.esa.int/archive/documentation/GDR4/Data_analysis/chap_cu7var/sec_cu7var_ml/ssec_cu7var_ml_qa.html#tab:cu7var_ml_compact_lens_candidates)

## Run locally

Requires Node.js ≥ 22.

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # offline regression tests on Node 24, with a temporary SQLite cache
npm run build && npm start   # production check
```

## Deploy to Vercel

1. **Create the project.** Either run `npx vercel link` in this folder (no git needed; the CLI
   uploads the folder), or `git init`, commit, push to GitHub/GitLab and import the repository in
   Vercel (framework preset: Next.js) to get automatic deploys on every push. `.gitignore` already
   excludes `node_modules`, `.next`, `.vercel`, `.env*` and the local `.cache/`.
2. **Add the cache database (Turso, free tier).** In the Vercel dashboard open *Storage → Create
   Database → Turso Cloud* (or run `vc i tursocloud` with the Vercel CLI, as the Marketplace page shows)
   and connect it to the project. The integration sets `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`;
   nothing else is required: the schema is created (and migrated) on first use. Pick a European
   location for the database, close to the functions (`cdg1`, Paris, in `vercel.json`).
3. **Deploy:** `npx vercel` (preview) then `npx vercel --prod`. If the Turso variables were added
   after the first deploy, redeploy so the functions pick them up.
4. **Check the cache:** open `https://<app>/api/cache`. Without a token it returns a health report
   with no secrets: `backend` (`turso` or `off`), which variable was found, whether the database
   answered (`connected`), an approximate entry count, the last write and the last error. If it says
   `"backend": "off"`, this deployment has no Turso variables: connect the database to that
   environment (Production *and* Preview) and redeploy, since existing deployments never receive new
   variables. Variables with a custom prefix (`STORAGE_TURSO_DATABASE_URL`, …) are accepted. For full
   statistics, set `CACHE_STATS_TOKEN` and send `Authorization: Bearer <token>`. Every API response
   also carries an `X-Cache: HIT|MISS` header.

Without the Turso variables the app still works; it just queries ESA for every uncached request.
For local development `.env.example` lists all variables; with none set, a SQLite file
(`.cache/gaia-cache.db`) is used.

Deployment notes:
- Node.js is pinned to `24.x` (`engines` in `package.json`), so Vercel will not switch major
  versions on its own.
- `vercel.json` runs install and build with `npm_config_cache_dir` removed from the environment.
  Vercel's build image sets that variable, which current npm does not recognise; npm already
  ignores it, so removing it only silences the `Unknown env config "cache-dir"` warning.
- `vercel.json` pins functions to `cdg1` (Paris), the Vercel region nearest to ESA's archive in Madrid.
- The API routes run on the Node.js runtime with `maxDuration = 60`. The archive is slow under load,
  so `/api/tap` waits ≈9 s and otherwise returns an async job id that the browser polls; every
  function invocation stays short.
- Vercel limits buffered function responses to 4.5 MB; large DataLink products are streamed.
- The ESA archive sends no CORS headers, which is why the browser goes through these routes.
- Outbound hosts: `gea.esac.esa.int` (TAP + DataLink), `cdn.gea.esac.esa.int` (bulk-download
  fallback) and `dc.g-vo.org` (DR3 XP spectra). No API keys are needed for any of them.
- `/api/dr3xp` reads the Gaia DR3 sampled XP spectrum from the GAVO Data Center TAP service
  (`https://dc.g-vo.org/tap`, table `gdr3spec.spectra`); it is the only non-ESA data source.

## Caching

DR4 is a frozen release, so a finished result never changes. Three layers keep load off ESA:

1. **Turso (libSQL/SQLite) result cache** (`lib/server/cache.ts`), shared by all visitors and
   persistent across deployments. Every successful upstream answer is stored once, gzipped, with
   typed metadata. The schema is created and migrated automatically (`schema_migrations` records
   the applied versions):

   | Table / view | Contents |
   |---|---|
   | `results` | One row per cached answer: `key` (versioned request key, e.g. `tap:v1:table:gaia_source:<id>`), `kind` (`probe`, `table`, `cone`, `neuron`, `datalink`, `bulk`, `dr3xp`), `product` (table name / DataLink type / cone radius), `source_id`, `upstream` (`esa-tap`, `esa-datalink`, `esa-bulk`, `gavo-tap`), `format` (`json` or `raw` upstream bytes), `n_rows` (0 = source absent from that product), `raw_bytes`, `stored_bytes`, `fetch_ms` (upstream latency), `created_at`, `hits`, `last_hit_at`, `body` (gzip). Indexed by source and by kind/product. |
   | `sources` | Every DR4 source looked up: `lookups` (page loads), `first_seen_at`, `last_seen_at`. |
   | `jobs` | In-flight ESA TAP jobs, one per result key, so concurrent visitors share one archive job. Rows disappear when the result is stored or the job fails. |
   | `cache_summary` (view) | Entries, rows, bytes, hits and mean upstream latency per kind and upstream. |
   | `source_summary` (view) | Per source: lookups, first/last seen, cached results, bytes, hits. |

   Inspect it with `turso db shell <db> "SELECT * FROM cache_summary"` (or `sqlite3
   .cache/gaia-cache.db` locally), or via `GET /api/cache` (see *Deploy*). Hit counters and lookup
   counts are written after the response is sent (`after()`), so they never slow a request.

   - *Keys:* `tap:v1:table:<table>:<id>`, `tap:v1:probe:<id>:<part>`, `tap:v1:cone:<ra>:<dec>:<r>`,
     `tap:v1:neuron:<som>:<neuron_id>`, `dl:v1:<TYPE>:<id>`, `cdn:v1:<TYPE>:<id>` (bulk-download
     fallback), `gavo:v1:dr3xp:<dr3_id>`. TAP results are stored as the JSON the API returns;
     DataLink products as the raw upstream bytes, so parser fixes apply without refetching.
   - While a TAP submission is in progress, concurrent requests receive HTTP 202 with
     `{"status":"pending","job":null}`. The client repeats the original preset with `poll=1`
     until a job ID or result is available. A terminal job failure releases the claim for retry.
   - Completed empty tables are cacheable. A DataLink VOTable with `QUERY_STATUS=ERROR` uses
     the bulk fallback where available. An `OVERFLOW` response displays the available rows with
     a partial-result warning and bypasses both database and HTTP caching. Existing raw cache
     entries are validated on read. The reader removes an invalid entry and retries that request.
   - *Best-effort:* any database problem (missing credentials, timeout, quota) is logged once and the
     request falls through to the upstream. Bump `CACHE_VERSION` to invalidate everything.
2. **Vercel CDN**: successful responses carry `s-maxage=86400` (one day). This cache is per
   deployment and per region, which is why the database layer exists; the short lifetime lets a
   reload (below) reach other visitors within a day.
3. **Browser**: `max-age=3600`.

The page header has two buttons:

- **Load missing** retries failed requests and partial DataLink products, including the catalogue
  probe and panel queries for the neighbour cone, DR3 spectrum and SOM prototype.
- **Reload all** fetches everything for the source again with `refresh=1`. The server then ignores
  cached copies older than 10 minutes (`REFRESH_MIN_AGE_MS` in `lib/server/cache.ts`), fetches them
  from the upstream and overwrites them; newer copies are still served, so repeated clicks cannot
  hammer the archive. `refresh=1` responses are `no-store`. Useful if a cached answer was wrong or
  incomplete; DR4 itself does not change.

In addition, after a 5xx from the DataLink server the function stops calling it for 60 s, and the
cone search only accepts the radii the UI offers (bounded key space).

Turso's free plan (from https://turso.tech/pricing, December 2026): 100 databases, 5 GB storage,
500 million row reads and 10 million row writes per month. A fully explored source costs roughly
30–40 kB compressed for the catalogue tables (plus up to a few MB if its DataLink products are
large), so the free tier holds thousands of sources. Each cache hit also costs one row write (the hit counter), and a
full page view is roughly 40–60 hits, so the 10 M monthly writes cover on the order of 200 000 page
views. Remove the `UPDATE results SET hits …` in `cacheGet` if writes ever become the limit. Turso documents no explicit row-size limit;
values above 4 MB compressed are not stored.

## How it works

- `lib/server/tap.ts` — async TAP jobs on `https://gea.esac.esa.int/tap-server/tap`; JSON output
  is sanitised (`NaN`) and 64-bit IDs are parsed losslessly. Only server-built, whitelisted queries
  are run (table name from `lib/tables.ts`, numeric `source_id`, validated cone parameters).
- `lib/server/datalink.ts` — `https://gea.esac.esa.int/data-server/data` (RETRIEVAL_TYPE=…,
  RELEASE=Gaia DR4); parses zip / gzip / VOTable (TABLEDATA, BINARY, BINARY2) / CSV / JSON.
- `lib/client/useSourceData.ts` — probes all 91 DR4 tables with `source_id` in four parallel UNION queries, then
  loads present tables (4 at a time) and the DataLink products indicated by `all_source_flags`.
- `public/bg/*.json` — small, unbiased background samples for the CMD, Kiel diagram, sky map,
  Toomre/U–V diagrams, RUWE/σϖ context, physical HR diagram and period–amplitude diagram. Each file
  records the ADQL selection it came from (`random_index` subsets, or `MOD(source_id, 97)` for LPVs).
- `lib/server/cdn.ts` — DataLink fallback that reads ESA's bulk-download VOParquet files. It picks the
  file from the source's HEALPix region (`source_id >> 35`) with the index in `lib/server/cdn-index.json`
  (rebuild with `python3 scripts/build-cdn-index.py`), binary-searches the region's files using their
  footers, then fetches only the pages holding the source's rows via the Parquet offset index
  ([hyparquet](https://github.com/hyparam/hyparquet)). Typically 5–50 range requests, 0.2–1.7 s.
- `lib/galpot.ts` — Galactocentric transformation and leapfrog orbit integration in an
  MWPotential2014-like potential (R0 = 8 kpc, V0 = 220 km/s, Schönrich et al. 2010 solar motion).

### Testing without the data server

In development you can point DataLink at local files:
`DATALINK_MOCK_DIR=/path/to/dir npm run dev`, where the directory contains `<RETRIEVAL_TYPE>.zip`
or `.xml` (ignored in production builds).

On Overview, select G, parallax, or radial velocity to inspect the supplying pipeline,
catalogue row and source ID, measurement uncertainties, and quality flags. The G view
compares both published reliability flags and links to ESA’s consolidation notes.

## Conventions used

- Epoch times: BJD(TCB) − 2455197.5 d; `obs_time_tcb` in ns since J2010.0; reference epoch J2017.5.
- `rvs_transit_description.ccd_obs_times` and `ap_*_epoch.observation_time` are on-board mission
  time (OBMT) in ns, even where the schema says "d" (`OBMT = 204800 × (transit_id >> 17)` matches
  them exactly). They are converted with OBMT revolution 1078.3795 = 2014-07-25T10:30 UTC and
  6 h per revolution, accurate to minutes, which is fine for plotting but not for timing work.
- Corrected parallax = `parallax − tentative_parallax_bias`.
- RVS grid 846–870 nm, 0.025 nm step (vacuum); DR4 XP mean spectra are available as both coefficients and calibrated flux.
- Model curves (RV orbit, photocentre orbit, Fourier fits, distance posterior) are computed in the
  browser from the published parameters and are labelled as such.

Data: ESA/Gaia/DPAC, Gaia Data Release 4. Sky imagery: CDS Aladin Lite / HiPS.
