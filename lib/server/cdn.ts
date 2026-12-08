// Fallback reader for ESA's Gaia DR4 bulk-download repository (https://cdn.gea.esac.esa.int/Gaia/gdr4/).
//
// The repository holds, as VOParquet files, every source's mean RVS spectrum, mean XP (BP/RP)
// coefficients, epoch radial velocities, epoch photometry and GSP-Phot MCMC samples, plus epoch
// spectra and epoch astrometry for the brightest sources (golden sample). Files are ~100–300 MB
// each, partitioned by HEALPix region and sorted by source_id inside each region. A single source is read with a handful of HTTP range requests:
//   1. the region follows from the source_id (its HEALPix level-12 index is source_id >> 35);
//   2. a binary search over the region's files reads only Parquet footers (~20 kB) to find the file
//      whose source_id range contains the source;
//   3. the source_id column of the matching row group locates the row(s);
//   4. the offset index then lets us fetch just the data pages holding those rows.
// Typically 5–50 range requests and well under 10 MB of transfer per product (measured below).
//
// This is used only when the DataLink data server fails; results are cached like everything else.

import { asyncBufferFromUrl, parquetMetadataAsync, parquetReadObjects, type FileMetaData } from "hyparquet";
import { compressors } from "hyparquet-compressors";
import type { Column, TableResult } from "../types";
import { logUpstream, UpstreamError } from "./tap";
import INDEX from "./cdn-index.json";

const CDN_BASE = "https://cdn.gea.esac.esa.int/Gaia/gdr4";
const REQUEST_TIMEOUT_MS = 15_000;

interface Product {
  /** Section/product directory in the repository. */
  dir: keyof typeof INDEX;
  /** Only the brightest sources are in the repository (the "golden sample"). */
  limit?: string;
  /** Columns not worth transferring (the XP correlation matrices are ~90% of each row). */
  skip?: string[];
}

/** DataLink retrieval types that have a bulk-download equivalent. */
export const CDN_PRODUCTS: Record<string, Product> = {
  MEAN_SPECTRUM_RVS: { dir: "Spectroscopy/RvsMeanSpectrum" },
  MEAN_SPECTRUM_XP: { dir: "Spectroscopy/XpContinuousMeanSpectrum", skip: ["bp_coefficient_correlations", "rp_coefficient_correlations"] },
  EPOCH_PARAMETERS_RVS_SINGLE: { dir: "Spectroscopy/RvsEpochParametersSingle" },
  EPOCH_PARAMETERS_RVS_DOUBLE: { dir: "Spectroscopy/RvsEpochParametersDouble" },
  EPOCH_PHOTOMETRY: { dir: "Photometry/EpochPhotometry" },
  MCMC_GSP_PHOT: { dir: "Astrophysical_parameters/McmcSamplesGspPhot" },
  EPOCH_SPECTRUM_RVS: { dir: "Golden_sample/RvsEpochSpectrumGoldenSample", limit: "G_RVS < 14" },
  EPOCH_SPECTRUM_XP: { dir: "Golden_sample/XpEpochSpectrumGoldenSample", limit: "G < 16" },
  EPOCH_ASTROMETRY: { dir: "Golden_sample/EpochAstrometryGoldenSample", limit: "G < 16" },
};

/** The region label is the HEALPix nested index written as a base-12 digit and quadtree digits. */
function regionFor(dir: Product["dir"], sourceId: bigint): string | null {
  const h12 = sourceId >> 35n;
  const regions = INDEX[dir] as Record<string, string>;
  const base = Number(h12 >> 24n);
  if (base > 11) return null; // not a valid Gaia source_id
  let label = "0123456789AB"[base];
  for (let k = 1; k <= 11; k++) {
    if (regions[label]) return label;
    label += String(Number((h12 >> BigInt(2 * (12 - k))) & 3n));
  }
  return regions[label] ? label : null;
}

function filesFor(dir: Product["dir"], region: string): string[] {
  const spec = (INDEX[dir] as Record<string, string>)[region];
  const files: string[] = [];
  const name = dir.split("/")[1];
  for (const part of spec.split(",")) {
    const [sector, n] = part.split(":").map(Number);
    const s = String(sector).padStart(3, "0");
    for (let p = 1; p <= n; p++) {
      files.push(`${dir}/data/region=${region}/sector_${s}/${name}_${region}_${s}_${String(p).padStart(3, "0")}.parquet`);
    }
  }
  return files;
}

/** fetch with a timeout that refuses to download a whole file when a range was asked for. */
const rangeFetch: typeof fetch = async (input, init) => {
  const res = await fetch(input, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  const ranged = new Headers(init?.headers).has("Range");
  if (ranged && res.status === 200) {
    await res.body?.cancel();
    throw new UpstreamError("The Gaia CDN ignored a byte-range request", 502);
  }
  return res;
};

async function openFile(path: string) {
  logUpstream(`cdn ${path}`);
  const file = await asyncBufferFromUrl({ url: `${CDN_BASE}/${path}`, fetch: rangeFetch });
  const metadata = await parquetMetadataAsync(file, { initialFetchSize: 1 << 16 });
  return { file, metadata };
}

function sidStats(md: FileMetaData, rg: number): { min: bigint; max: bigint } {
  const col = md.row_groups[rg].columns.find((c) => c.meta_data?.path_in_schema[0] === "source_id");
  const st = col?.meta_data?.statistics;
  const min = st?.min_value ?? st?.min;
  const max = st?.max_value ?? st?.max;
  if (typeof min !== "bigint" || typeof max !== "bigint") throw new UpstreamError("Parquet file without source_id statistics", 502);
  return { min, max };
}

/** Field units and descriptions from the embedded VOTable header (VOParquet convention). */
function voFields(md: FileMetaData): Map<string, { unit: string | null; description: string | null; ucd: string | null }> {
  const out = new Map<string, { unit: string | null; description: string | null; ucd: string | null }>();
  const xml = md.key_value_metadata?.find((k) => k.key === "IVOA.VOTable-Parquet.content")?.value;
  if (!xml) return out;
  for (const m of xml.matchAll(/<FIELD\b([^>]*?)(?:\/>|>([\s\S]*?)<\/FIELD>)/g)) {
    const attr = (k: string) => m[1].match(new RegExp(`\\b${k}="([^"]*)"`))?.[1] ?? null;
    const name = attr("name");
    if (!name) continue;
    const desc = m[2]?.match(/<DESCRIPTION>([\s\S]*?)<\/DESCRIPTION>/)?.[1]?.trim() ?? null;
    out.set(name.toLowerCase(), { unit: attr("unit"), description: desc, ucd: attr("ucd") });
  }
  return out;
}

const ID_COLUMN = /(^|_)id$|^source_id|^solution_id|status$/;

function jsonValue(name: string, v: unknown): unknown {
  if (typeof v === "bigint") return ID_COLUMN.test(name) || v > BigInt(Number.MAX_SAFE_INTEGER) || v < -BigInt(Number.MAX_SAFE_INTEGER) ? v.toString() : Number(v);
  if (Array.isArray(v)) return v.map((x) => jsonValue(name, x));
  if (ArrayBuffer.isView(v) && !(v instanceof DataView)) return Array.from(v as unknown as ArrayLike<number>);
  return v;
}

/**
 * Read one source's rows of a DataLink-equivalent product from the bulk-download repository.
 * Returns an empty table when the source is not in the product.
 */
export async function fetchFromCdn(type: string, sourceId: string): Promise<TableResult & { file: string }> {
  const product = CDN_PRODUCTS[type];
  if (!product) throw new UpstreamError(`No bulk-download equivalent for ${type}`, 404);
  const sid = BigInt(sourceId);
  const region = regionFor(product.dir, sid);
  const empty = { columns: [] as Column[], rows: [] as unknown[][], file: "" };
  if (!region) return empty;
  const files = filesFor(product.dir, region);

  // Binary search over the region's files using only their footers.
  let lo = 0;
  let hi = files.length - 1;
  let hit: { path: string; file: Awaited<ReturnType<typeof openFile>>["file"]; metadata: FileMetaData } | null = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const f = await openFile(files[mid]);
    const first = sidStats(f.metadata, 0).min;
    const last = sidStats(f.metadata, f.metadata.row_groups.length - 1).max;
    if (sid < first) hi = mid - 1;
    else if (sid > last) lo = mid + 1;
    else {
      hit = { path: files[mid], ...f };
      break;
    }
  }
  if (!hit) return empty;

  const md = hit.metadata;
  // Top-level fields are the direct children of the root schema element (lists have nested children).
  const fieldNames: string[] = [];
  let i = 1;
  const skipSubtree = (): void => {
    const el = md.schema[i++];
    for (let c = 0; c < (el.num_children ?? 0); c++) skipSubtree();
  };
  while (i < md.schema.length) {
    fieldNames.push(md.schema[i].name);
    skipSubtree();
  }
  const columnsWanted = fieldNames.filter((n) => !product.skip?.includes(n));
  const vo = voFields(md);

  // A source's rows (one per transit for epoch products) can straddle a row-group boundary, so
  // collect matches from every row group whose source_id range contains it.
  let rowStart = 0;
  let first = -1;
  let last = -1;
  for (let rg = 0; rg < md.row_groups.length; rg++) {
    const n = Number(md.row_groups[rg].num_rows);
    const { min, max } = sidStats(md, rg);
    if (sid >= min && sid <= max) {
      const ids = await parquetReadObjects({ file: hit.file, metadata: md, columns: ["source_id"], rowStart, rowEnd: rowStart + n, compressors, useOffsetIndex: true });
      ids.forEach((r, i) => {
        if (r.source_id === sid) {
          if (first < 0) first = rowStart + i;
          last = rowStart + i;
        }
      });
    }
    rowStart += n;
  }
  if (first < 0) return empty;
  const rows = await parquetReadObjects({ file: hit.file, metadata: md, columns: columnsWanted, rowStart: first, rowEnd: last + 1, compressors, useOffsetIndex: true });
  const columns: Column[] = columnsWanted.map((name) => {
    const meta = vo.get(name.toLowerCase());
    return { name, datatype: null, arraysize: null, unit: meta?.unit ?? null, description: meta?.description ?? null, ucd: meta?.ucd ?? null };
  });
  return {
    columns,
    rows: rows.map((r) => columnsWanted.map((name) => jsonValue(name, r[name]))),
    file: `${CDN_BASE}/${hit.path}`,
  };
}
