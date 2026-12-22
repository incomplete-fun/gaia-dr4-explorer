// Generated from the Gaia archive TAP /tables endpoint (gaiadr4 schema).
// Tables that carry a source_id column; simulation tables excluded.
import { rowsAsObjects, type TableResult } from "./types";

export interface TableInfo { name: string; category: string; description: string; ncols: number }
export const DR4_TABLES: TableInfo[] = [
 {
  "name": "gaia_source",
  "category": "Other",
  "description": "This table has an entry for each source observed by Gaia which is considered to have both high-quality astrometry and high-quality photometry from at least one module of the Gaia Data Processing and Analysis Consortium (",
  "ncols": 123
 },
 {
  "name": "spurious_signal",
  "category": "Other",
  "description": "This table contains a variety of statistics and models which can help in the identification of scan-angle related (spurious) signals",
  "ncols": 38
 },
 {
  "name": "all_source_astrometry",
  "category": "All-source",
  "description": "This table contains the astrometric parameters obtained for nearly all sources occurring in DR4",
  "ncols": 96
 },
 {
  "name": "all_source_flags",
  "category": "All-source",
  "description": "This table compiles flags of interest for each source published in the Gaia catalogue",
  "ncols": 35
 },
 {
  "name": "all_source_match",
  "category": "All-source",
  "description": "Global cross-match table between the main catalogue superset of all sources and the individual sets from the special Source Environment Analysis (SEA) and Crowded Field (CF) pipelines.",
  "ncols": 8
 },
 {
  "name": "all_source_photometry",
  "category": "All-source",
  "description": "This table contains the photometry in the G and, where applicable, BP and/or RP band information for all the sources published in the Gaia catalogue",
  "ncols": 110
 },
 {
  "name": "all_source_rvs",
  "category": "All-source",
  "description": "This table contains information derived from the Radial Velocity Spectrometer (RVS), including radial velocities, spectral line broadening, GRVS magnitude and related parameters, along with various flags and ancillary da",
  "ncols": 101
 },
 {
  "name": "ap_chem",
  "category": "Astrophysical parameters",
  "description": "This table contains the abundances of chemical elements of stars derived from mean RVS spectra by GSP-Spec as part of the Apsis processing chain.",
  "ncols": 223
 },
 {
  "name": "ap_class",
  "category": "Astrophysical parameters",
  "description": "This table contains the classification probabilities and parameters of sources derived by DSC, OA, and UCA from the Apsis processing chain.",
  "ncols": 32
 },
 {
  "name": "ap_class_ir",
  "category": "Astrophysical parameters",
  "description": "This table contains the classification probabilities and parameters of sources derived by DSC from the Apsis processing chain by combining Gaia data with infrared photometry.",
  "ncols": 22
 },
 {
  "name": "ap_emission",
  "category": "Astrophysical parameters",
  "description": "This table contains the astrophysical properties of emission-line stars, active stars, and pre-main sequence mass-accreting stars, as derived by the ESP-CS and ESP-ELS modules from the Apsis processing chain",
  "ncols": 71
 },
 {
  "name": "ap_hot",
  "category": "Astrophysical parameters",
  "description": "This table contains the astrophysical parameters of hot stars derived by the ESP-HS module as part of the Apsis processing chain",
  "ncols": 27
 },
 {
  "name": "ap_rvs",
  "category": "Astrophysical parameters",
  "description": "This table contains the astrophysical parameters of stars derived from mean RVS spectra by GSP-Spec and FLAME as part of the Apsis processing chain.",
  "ncols": 99
 },
 {
  "name": "ap_rvs_epoch",
  "category": "Astrophysical parameters",
  "description": "This table contains the astrophysical parameters, and in some cases the abundances, derived from the epoch RVS spectra for RRLyrae and Cepheids by GSP-Spec as part of the Apsis processing chain.",
  "ncols": 145
 },
 {
  "name": "ap_xp",
  "category": "Astrophysical parameters",
  "description": "This table contains the astrophysical parameters of stars derived from mean XP spectra by ESP-UCD, ESP-ELS, GSP-Phot, and FLAME as part of the Apsis processing chain.",
  "ncols": 132
 },
 {
  "name": "ap_xp_epoch",
  "category": "Astrophysical parameters",
  "description": "This table contains the astrophysical parameters derived from the epoch RP spectra for ultra-cool dwarfs by ESP-UCD as part of the Apsis processing chain.",
  "ncols": 9
 },
 {
  "name": "ap_xp_supp",
  "category": "Astrophysical parameters",
  "description": "This table contains the astrophysical parameters of stars derived from mean XP spectra by GSP-Phot as part of the Apsis processing chain",
  "ncols": 242
 },
 {
  "name": "training_sources_dsc",
  "category": "Other",
  "description": "This table provides information about the sources used in training the Apsis/DSC (Discrete Source Classifier) module and can be used in conjunction with the apClass and apClassIr tables.",
  "ncols": 5
 },
 {
  "name": "training_sources_uca_oa",
  "category": "Other",
  "description": "This table provides the combined list of reference sources used by the UCA and OA modules as part of the Apsis processing chain",
  "ncols": 4
 },
 {
  "name": "bright_source_astrometry",
  "category": "Other",
  "description": "This table contains the astrometric parameters obtained for 49 of the 51 brightest stellar sources in the sky",
  "ncols": 62
 },
 {
  "name": "dr3_neighbourhood",
  "category": "Other",
  "description": "This table is intended to help in the identification of which sources in Gaia E/DR3 and DR4 data releases correspond to the same astrophysical object",
  "ncols": 6
 },
 {
  "name": "crowded_field_source",
  "category": "Crowded fields",
  "description": "Sources created with the crowded-field image analysis pipeline.",
  "ncols": 83
 },
 {
  "name": "galaxy_candidates",
  "category": "Extragalactic",
  "description": "This table contains parameters derived from various modules dedicated to the classification and characterisation of sources considered as galaxy candidates.",
  "ncols": 60
 },
 {
  "name": "galaxy_morphology_input_list",
  "category": "Extragalactic",
  "description": "This table provides the list of input catalogues that have been used to select any given source for which morphological analysis parameters are provided in the Galaxy candidates table.",
  "ncols": 3
 },
 {
  "name": "grav_lens_component",
  "category": "Extragalactic",
  "description": "This table contains the sources identified as possible gravitational lens candidates based on an analysis of the observations in the neighbourhood of a list of sources selected from a compilation of quasar candidates",
  "ncols": 31
 },
 {
  "name": "grav_lens_input_list",
  "category": "Extragalactic",
  "description": "This table provides the list of input catalogues that have been used to select any given source that was analysed by the Gravitational Lens module and published in the lens candidate table",
  "ncols": 3
 },
 {
  "name": "grav_lens_observation",
  "category": "Extragalactic",
  "description": "This table contains the observations associated with the components found in the lens candidates table.",
  "ncols": 23
 },
 {
  "name": "grav_lens_redshift",
  "category": "Extragalactic",
  "description": "This table contains quasar and galaxy redshifts computed on the gravitational lens input list (containing quasars and lens components) given in the corresponding gravitational lens component table.",
  "ncols": 21
 },
 {
  "name": "qso_candidates",
  "category": "Extragalactic",
  "description": "This table contains parameters derived from various modules dedicated to the classification and characterisation of sources considered as QSO candidates",
  "ncols": 59
 },
 {
  "name": "qso_morphology_input_list",
  "category": "Extragalactic",
  "description": "This table provides the list of input catalogues that have been used to select those sources for which morphological analysis was performed",
  "ncols": 3
 },
 {
  "name": "nss_acceleration_astro",
  "category": "Non-single stars",
  "description": "This table contains non-single-star astrometric models for sources having a non-linear proper motion which is compatible with an acceleration solution.",
  "ncols": 62
 },
 {
  "name": "nss_acceleration_astro_supp",
  "category": "Non-single stars",
  "description": "This table contains supplementary sources having a non-linear proper motion, that were detected as missing from the main catalogue table for these items.",
  "ncols": 62
 },
 {
  "name": "nss_masses",
  "category": "Non-single stars",
  "description": "Table of masses derived from the non-single stars (NSS) solutions with orbital parameters.",
  "ncols": 17
 },
 {
  "name": "nss_masses_supp",
  "category": "Non-single stars",
  "description": "This table contains supplementary masses derived from the non-single stars (NSS) solutions, that were detected as missing from the main catalogue table for these items.",
  "ncols": 17
 },
 {
  "name": "nss_multiple_orbits",
  "category": "Non-single stars",
  "description": "This table contains non-single-star orbital models for sources compatible with solutions having more than two bodies.",
  "ncols": 121
 },
 {
  "name": "nss_multiple_orbits_supp",
  "category": "Non-single stars",
  "description": "This table contains supplementary sources with solutions having more than two bodies, that were detected as missing from the main catalogue table for these items.",
  "ncols": 121
 },
 {
  "name": "nss_multiplicity",
  "category": "Non-single stars",
  "description": "In DR4 processing of resolved pairs, a given source may be involved in more than one pair (with a maximum 20 in a radius of 4 arcsec) in crowded fields (e.g",
  "ncols": 4
 },
 {
  "name": "nss_non_linear_spectro",
  "category": "Non-single stars",
  "description": "This table contains non-single-star orbital models for spectroscopic binaries compatible with a trend.",
  "ncols": 42
 },
 {
  "name": "nss_resolved_pair",
  "category": "Non-single stars",
  "description": "This table contains non-single-star astrometric models for resolved pairs of sources being physically bound (in contrast with chance alignment pairs).",
  "ncols": 91
 },
 {
  "name": "nss_resolved_pair_supp",
  "category": "Non-single stars",
  "description": "This table contains supplementary resolved pairs of sources being physically bound, that were detected as missing from the main catalogue table for these items.",
  "ncols": 91
 },
 {
  "name": "nss_two_body_orbit",
  "category": "Non-single stars",
  "description": "This table contains non-single-star orbital models for sources compatible with an orbital two-body solution",
  "ncols": 114
 },
 {
  "name": "nss_two_body_orbit_supp",
  "category": "Non-single stars",
  "description": "This table contains supplementary sources having an orbital two-body solution, that were detected as missing from the main catalogue table for these items.",
  "ncols": 114
 },
 {
  "name": "nss_vim_fl",
  "category": "Non-single stars",
  "description": "This table contains non-single-star models for sources compatible with an Variability Induced Mover (VIM) solution.",
  "ncols": 34
 },
 {
  "name": "optical_pair",
  "category": "Other",
  "description": "This table contains pairs of sources analysed in the context of the resolved binary pipeline, and for which a best astrometric solution corresponds to that of two chance alignment sources.",
  "ncols": 5
 },
 {
  "name": "asteroid_family_proper_elements",
  "category": "Other",
  "description": "Table containing the proper elements for Main Belt objects with observations in Gaia DR4.",
  "ncols": 8
 },
 {
  "name": "astrometric_satellite_detections",
  "category": "Other",
  "description": "Detection of periodic signals (wobble) in the astrometric residuals for the minor planets in the astrometric satellite physical model table",
  "ncols": 16
 },
 {
  "name": "astrometric_satellite_phys_model",
  "category": "Other",
  "description": "List of candidate binary minor planets as detected by the analysis of orbital fit residuals",
  "ncols": 22
 },
 {
  "name": "bh_two_body_orbit",
  "category": "Other",
  "description": "This table gives detailed information on all the dormant black holes and candidates presented in the Gaia DR4 performance verification paper `Gaia Data Release 4: Dormant Black Holes Discovered in Binaries.",
  "ncols": 75
 },
 {
  "name": "gaia_exoplanet_candidates",
  "category": "Other",
  "description": "This table contains the full list of Gaia exoplanet candidates, from astrometry, radial velocity and photometry.",
  "ncols": 7
 },
 {
  "name": "gbms",
  "category": "Other",
  "description": "The catalogue produced by the GDR4 Performance Verification Paper `The bottom of the main sequence.",
  "ncols": 70
 },
 {
  "name": "lmc_smc_members",
  "category": "Other",
  "description": "Stellar parameters for LMC and SMC member stars in Gaia DR4.",
  "ncols": 111
 },
 {
  "name": "m31_m33_members",
  "category": "Other",
  "description": "Stellar parameters for M31 and M33 member stars Gaia DR4.",
  "ncols": 92
 },
 {
  "name": "nearest_stars_dynamics",
  "category": "Other",
  "description": "Enhanced astrometric model parameters of stars within 10 pc.",
  "ncols": 139
 },
 {
  "name": "nss_orbital_alternative_validation_criteria_k1_a0",
  "category": "Non-single stars",
  "description": "This table provides additional statistical criteria which allow for advanced filtering of the one-Keplerian orbital-alternative astrometric solutions.",
  "ncols": 31
 },
 {
  "name": "nss_orbital_alternative_validation_criteria_k1_a23",
  "category": "Non-single stars",
  "description": "This table provides additional statistical criteria which allow for advanced filtering of the one-Keplerian + acceleration or jerk astrometric solutions.",
  "ncols": 17
 },
 {
  "name": "nss_orbital_alternative_validation_criteria_k2_a0",
  "category": "Non-single stars",
  "description": "This table provides additional statistical criteria which allow for advanced filtering of the two-Keplerian (three-body) astrometric solutions",
  "ncols": 29
 },
 {
  "name": "resolved_pair_orbit",
  "category": "Other",
  "description": "Orbital parameters of resolved pairs derived in the Gaia DR4 mass--luminosity relation performance verification paper.",
  "ncols": 58
 },
 {
  "name": "rv_combined_orbital_solutions",
  "category": "Performance verification",
  "description": "This table gives detailed information on all the RvCombined orbital solutions obtained for a selected subsample of known planetary systems presented in the Gaia DR4 performance verification paper `Gaia Data Release 4: th",
  "ncols": 59
 },
 {
  "name": "rv_constrained_multiple_systems",
  "category": "Performance verification",
  "description": "This table gives detailed information on all the RvConstrained orbital solutions obtained for known multi-planet systems presented in the Gaia DR4 performance verification paper `Gaia Data Release 4: the Exoplanet Candid",
  "ncols": 186
 },
 {
  "name": "rv_constrained_single_systems",
  "category": "Performance verification",
  "description": "This table gives detailed information on all the RvConstrained orbital solutions obtained for known single-planet systems presented in the Gaia DR4 performance verification paper `Gaia Data Release 4: the Exoplanet Candi",
  "ncols": 92
 },
 {
  "name": "synthetic_photometry_gspc",
  "category": "Other",
  "description": "The Gaia Synthetic Photometry Catalogue (GSPC) is a catalogue of synthetic photometry generated from the Gaia BP/RP mean spectra in Data Release 4 and standardised using wide and reliable sets of external standard stars",
  "ncols": 62
 },
 {
  "name": "frame_rotator_source",
  "category": "Other",
  "description": "Sources used to compute the Gaia reference frame.",
  "ncols": 6
 },
 {
  "name": "gaia_crf4",
  "category": "Other",
  "description": "This is the defining table of the Gaia Celestial Reference Frame 4 (Gaia CRF4)",
  "ncols": 8
 },
 {
  "name": "gaia_crf4_external_names",
  "category": "Other",
  "description": "This table contains the full cross-match information for the Gaia-CRF4 sources",
  "ncols": 4
 },
 {
  "name": "science_alerts",
  "category": "Other",
  "description": "Table containing all Gaia Photometric Science Alerts triggered in the time span covered by DR4, i.e",
  "ncols": 4
 },
 {
  "name": "sso_observation",
  "category": "Solar system",
  "description": "Solar System object observations",
  "ncols": 53
 },
 {
  "name": "sso_reflectance_spectrum",
  "category": "Solar system",
  "description": "This table contains the mean BP/RP reflectance spectra of asteroids computed as the ratio between the asteroid flux and an averaged solar analogue flux",
  "ncols": 7
 },
 {
  "name": "sso_source",
  "category": "Solar system",
  "description": "This table contains data related to Solar System objects observed by Gaia",
  "ncols": 40
 },
 {
  "name": "gaia_source_environment",
  "category": "Other",
  "description": "This table contains the astrometry, photometry, and related information for sources detected in the surrounding of sources in the main Gaia source catalogue by the SEAPipe processing.",
  "ncols": 33
 },
 {
  "name": "rvs_transit_description",
  "category": "Spectroscopy",
  "description": "This table provides metadata for each RVS transit at the individual CCD level",
  "ncols": 8
 },
 {
  "name": "rvs_two_body_orbit",
  "category": "Spectroscopy",
  "description": "This table stores the binary solutions derived from the analysis performed by the Line Integral Analysis (LIA) modules.",
  "ncols": 21
 },
 {
  "name": "xp_summary",
  "category": "Spectroscopy",
  "description": "This tables contains auxiliary information about the mean BP/RP spectrum of a given source",
  "ncols": 25
 },
 {
  "name": "vari_agn",
  "category": "Variability",
  "description": "This table provides information on AGN properties.",
  "ncols": 27
 },
 {
  "name": "vari_cepheid",
  "category": "Variability",
  "description": "This table describes the Cepheid stars.",
  "ncols": 128
 },
 {
  "name": "vari_classifier_feature",
  "category": "Variability",
  "description": "Table with environment and period-search derived features used by the supervised variability classifiers.",
  "ncols": 44
 },
 {
  "name": "vari_classifier_result",
  "category": "Variability",
  "description": "Table with supervised variability classification results of all classifiers.",
  "ncols": 54
 },
 {
  "name": "vari_compact_companion",
  "category": "Variability",
  "description": "This table describes the compact companion candidates.",
  "ncols": 26
 },
 {
  "name": "vari_eclipsing_binary",
  "category": "Variability",
  "description": "This table describes the properties of the eclipsing binaries resulting from the variability analysis.",
  "ncols": 50
 },
 {
  "name": "vari_flaring_star",
  "category": "Variability",
  "description": "This table describes the flaring stars.",
  "ncols": 37
 },
 {
  "name": "vari_gvd_classifier_feature",
  "category": "Variability",
  "description": "Table with features used by the General Variability Detection (GVD) classifiers.",
  "ncols": 31
 },
 {
  "name": "vari_long_period_variable",
  "category": "Variability",
  "description": "This table describes the Long Period Variable stars.",
  "ncols": 47
 },
 {
  "name": "vari_microlensing",
  "category": "Variability",
  "description": "This table describes the microlensing events.",
  "ncols": 70
 },
 {
  "name": "vari_planetary_transit",
  "category": "Variability",
  "description": "This table describes the Planetary Transit candidate events.",
  "ncols": 7
 },
 {
  "name": "vari_pms_oscillator",
  "category": "Variability",
  "description": "This table describes the pre-main sequence oscillators.",
  "ncols": 11
 },
 {
  "name": "vari_rad_vel_statistics",
  "category": "Variability",
  "description": "Statistical parameters of radial velocity time series.",
  "ncols": 20
 },
 {
  "name": "vari_rotation_modulation",
  "category": "Variability",
  "description": "This table describes the solar-like stars with rotational modulation.",
  "ncols": 83
 },
 {
  "name": "vari_rrlyrae",
  "category": "Variability",
  "description": "This table describes the RR Lyrae stars.",
  "ncols": 116
 },
 {
  "name": "vari_short_timescale",
  "category": "Variability",
  "description": "This table describes the short-timescale sources.",
  "ncols": 9
 },
 {
  "name": "vari_summary",
  "category": "Variability",
  "description": "Summary table that provides the information on where a source can be found in the different Variability tables and statistical parameters of time series, using only transits not rejected.",
  "ncols": 132
 },
 {
  "name": "vari_unsupervised",
  "category": "Variability",
  "description": "This table presents various features computed from the unsupervised classification and clustering from the variability analysis.",
  "ncols": 9
 },
 {
  "name": "vari_yso",
  "category": "Variability",
  "description": "This table contains information for the young stellar objects (YSO) sources.",
  "ncols": 12
 }
];
export const DR4_TABLE_NAMES = new Set(DR4_TABLES.map((t) => t.name));

/**
 * The archive stops a job after 60 s of execution, and counting all 91 tables in one UNION takes about that long.
 * The probe therefore runs as separate jobs, each covering a fixed slice of the table list.
 */
export const PROBE_PARTS = 4;
export function probeTables(part: number): TableInfo[] {
  const size = Math.ceil(DR4_TABLES.length / PROBE_PARTS);
  return DR4_TABLES.slice(part * size, (part + 1) * size);
}

/** A successful inventory contains one nonnegative count for every table in the UNION. */
export function probeCounts(result: TableResult, tables: TableInfo[] = DR4_TABLES): Record<string, number> {
  const expected = new Set(tables.map((t) => t.name));
  const counts: Record<string, number> = {};
  for (const row of rowsAsObjects(result)) {
    const n = typeof row.n === "string" && /^\d+$/.test(row.n) ? Number(row.n) : row.n;
    if (typeof row.table_name === "string" && expected.has(row.table_name) && typeof n === "number" && Number.isSafeInteger(n) && n >= 0) {
      counts[row.table_name] = n;
    }
  }
  if (Object.keys(counts).length !== expected.size || result.rows.length !== expected.size) {
    throw new Error("The archive returned an incomplete catalogue table inventory.");
  }
  return counts;
}
