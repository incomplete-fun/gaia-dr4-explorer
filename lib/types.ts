export interface Column {
  name: string;
  datatype: string | null;
  arraysize: string | null;
  unit: string | null;
  description: string | null;
  ucd?: string | null;
}

/** Rows are positional; 64-bit identifiers are strings, arrays are JS arrays, NaN -> null. */
export interface TableResult {
  columns: Column[];
  rows: unknown[][];
  sampleNote?: string;
}

export interface DatalinkResult {
  type: string;
  /** "cdn" when read from ESA's bulk-download Parquet files because the DataLink server failed. */
  source?: "datalink" | "cdn";
  /** The archive marked this product OVERFLOW. Its rows are only a partial result. */
  truncated?: boolean;
  /** For bulk-download products published only for bright sources. */
  coverage?: string;
  /** One entry per file/table returned by the data server. */
  tables: Array<TableResult & { file: string }>;
}

/** Convenience: a row as an object keyed by column name. */
export type Row = Record<string, unknown>;

export function rowsAsObjects(t: TableResult | undefined | null): Row[] {
  if (!t) return [];
  return t.rows.map((r) => {
    const o: Row = {};
    t.columns.forEach((c, i) => (o[c.name] = r[i]));
    return o;
  });
}

export function firstRow(t: TableResult | undefined | null): Row | null {
  return t && t.rows.length ? rowsAsObjects({ columns: t.columns, rows: [t.rows[0]] })[0] : null;
}

/** Column vector by name (undefined if the column does not exist). */
export function col<T = unknown>(t: TableResult, name: string): T[] | undefined {
  const i = t.columns.findIndex((c) => c.name.toLowerCase() === name.toLowerCase());
  if (i < 0) return undefined;
  return t.rows.map((r) => r[i] as T);
}
