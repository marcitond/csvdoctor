import { fmean, inclusiveQuartiles, isPyDate, median, parsePyFloat, parsePyInt, pyMax, pyMin, pyRound, sampleStdev } from "./py";

export const NULL_TOKENS = new Set(["", "na", "n/a", "null", "none", "nan", "-", "--", "?"]);
export const BOOL_TOKENS = new Set(["true", "false", "yes", "no", "t", "f", "y", "n"]);

export type ColumnProfile = {
  name: string;
  inferred_type: string;
  count: number;
  null_count: number;
  null_pct: number;
  unique_count: number;
  min_length: number;
  max_length: number;
  top_values: Array<[string, number]>;
  min: number | string | null;
  max: number | string | null;
  mean: number | null;
  median: number | null;
  stdev: number | null;
  outliers: number;
};

export type DatasetProfile = {
  row_count: number;
  column_count: number;
  duplicate_rows: number;
  ragged_rows: number;
  columns: ColumnProfile[];
};

export function isNull(value: string): boolean {
  return NULL_TOKENS.has(value.trim().toLowerCase());
}

export function inferType(values: string[]): string {
  const present = values.filter((value) => !isNull(value));
  if (!present.length) return "empty";
  if (present.every((value) => BOOL_TOKENS.has(value.trim().toLowerCase()))) return "boolean";
  if (present.every((value) => parsePyInt(value) !== null)) return "integer";
  if (present.every((value) => parsePyFloat(value) !== null)) return "float";
  if (present.every((value) => isPyDate(value))) return "date";
  return "string";
}

export function countIqrOutliers(numbers: number[]): number {
  if (numbers.length < 4) return 0;
  const [q1, , q3] = inclusiveQuartiles(numbers);
  const iqr = q3 - q1;
  const low = q1 - 1.5 * iqr;
  const high = q3 + 1.5 * iqr;
  return numbers.filter((value) => value < low || value > high).length;
}

function mostCommon(values: string[], top: number): Array<[string, number]> {
  const counts = new Map<string, number>();
  const order: string[] = [];
  for (const value of values) {
    if (!counts.has(value)) order.push(value);
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return order
    .map((value, index) => ({ value, count: counts.get(value) ?? 0, index }))
    .sort((a, b) => b.count - a.count || a.index - b.index)
    .slice(0, top)
    .map((item) => [item.value, item.count]);
}

export function profileColumn(name: string, values: string[], top = 5): ColumnProfile {
  const count = values.length;
  const present = values.filter((value) => !isNull(value)).map((value) => value.trim());
  const nulls = count - present.length;
  const kind = inferType(values);
  const lengths = present.map((value) => value.length);
  const profile: ColumnProfile = {
    name,
    inferred_type: kind,
    count,
    null_count: nulls,
    null_pct: count ? pyRound((100 * nulls) / count, 2) : 0,
    unique_count: new Set(present).size,
    min_length: lengths.length ? Math.min(...lengths) : 0,
    max_length: lengths.length ? Math.max(...lengths) : 0,
    top_values: mostCommon(present, top),
    min: null,
    max: null,
    mean: null,
    median: null,
    stdev: null,
    outliers: 0,
  };

  if (kind === "integer" || kind === "float") {
    const numbers = present.map((value) => Number(value.trim()));
    // parsePyFloat already validated; Number() matches ordinary decimals.
    // Underscore and exponent forms need the Python parser.
    const parsed = present.map((value) => parsePyFloat(value) ?? Number.NaN);
    profile.min = Math.min(...parsed);
    profile.max = Math.max(...parsed);
    profile.mean = pyRound(fmean(parsed), 4);
    profile.median = pyRound(median(parsed), 4);
    profile.stdev = parsed.length > 1 ? pyRound(sampleStdev(parsed), 4) : 0;
    profile.outliers = countIqrOutliers(parsed);
    void numbers;
  } else if ((kind === "date" || kind === "string") && present.length) {
    profile.min = pyMin(present);
    profile.max = pyMax(present);
  }
  return profile;
}

export function profileRows(header: string[], rows: string[][], top = 5): DatasetProfile {
  const width = header.length;
  let ragged = 0;
  const fixed: string[][] = [];
  for (const row of rows) {
    if (row.length !== width) ragged += 1;
    const next = row.slice(0, width);
    while (next.length < width) next.push("");
    fixed.push(next);
  }

  const seen = new Set<string>();
  let duplicates = 0;
  for (const row of fixed) {
    const key = JSON.stringify(row);
    if (seen.has(key)) duplicates += 1;
    else seen.add(key);
  }

  const columns = header.map((name, index) => profileColumn(name, fixed.map((row) => row[index] ?? ""), top));
  return {
    row_count: fixed.length,
    column_count: width,
    duplicate_rows: duplicates,
    ragged_rows: ragged,
    columns,
  };
}
