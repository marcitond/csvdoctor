import { isNull } from "./profiler";

export type CleanOptions = {
  trimWhitespace: boolean;
  normalizeHeaders: boolean;
  standardizeNulls: boolean;
  nullValue: string;
  dropEmptyRows: boolean;
  dropDuplicates: boolean;
  fixRaggedRows: boolean;
};

export type FixKind = "header" | "trim" | "null" | "ragged" | "empty" | "duplicate";

export type FixRecord = {
  id: string;
  kind: FixKind;
  row: number | null;
  column: string | null;
  before: string;
  after: string;
  why: string;
};

export type CleanResult = {
  header: string[];
  rows: string[][];
  stats: {
    cells_trimmed: number;
    nulls_standardized: number;
    empty_rows_dropped: number;
    duplicate_rows_dropped: number;
    ragged_rows_fixed: number;
  };
  fixes: FixRecord[];
  keptRowIndexes: number[];
};

export const DEFAULT_CLEAN_OPTIONS: CleanOptions = {
  trimWhitespace: true,
  normalizeHeaders: true,
  standardizeNulls: true,
  nullValue: "",
  dropEmptyRows: true,
  dropDuplicates: true,
  fixRaggedRows: true,
};

export function toSnakeCase(name: string): string {
  const ascii = name.normalize("NFKD").replace(/[^\x00-\x7F]/g, "");
  let text = ascii.trim().replace(/([a-z0-9])([A-Z])/g, "$1_$2");
  text = text.replace(/[^0-9a-zA-Z]+/g, "_").replace(/^_+|_+$/g, "").toLowerCase();
  if (text && /^[0-9]/.test(text)) text = `col_${text}`;
  return text || "column";
}

export function normalizeHeaders(header: string[]): string[] {
  const result: string[] = [];
  const used = new Set<string>();
  for (const raw of header) {
    const base = toSnakeCase(raw);
    let name = base;
    let n = 2;
    while (used.has(name)) {
      name = `${base}_${n}`;
      n += 1;
    }
    used.add(name);
    result.push(name);
  }
  return result;
}

export function cleanRows(header: string[], rows: string[][], options: CleanOptions = DEFAULT_CLEAN_OPTIONS, collectFixes = true): CleanResult {
  const stats = {
    cells_trimmed: 0,
    nulls_standardized: 0,
    empty_rows_dropped: 0,
    duplicate_rows_dropped: 0,
    ragged_rows_fixed: 0,
  };
  const fixes: FixRecord[] = [];
  const newHeader = options.normalizeHeaders ? normalizeHeaders(header) : header.map((name) => name.trim());
  const width = newHeader.length;

  if (collectFixes) {
    header.forEach((raw, index) => {
      const next = newHeader[index] ?? "";
      if (raw !== next) {
        fixes.push({
          id: `header-${index}`,
          kind: "header",
          row: null,
          column: next,
          before: raw,
          after: next,
          why: options.normalizeHeaders
            ? "Column names are rewritten to snake_case, and repeated names get a numeric suffix."
            : "Leading and trailing spaces are removed from the column name.",
        });
      }
    });
  }

  const seen = new Set<string>();
  const out: string[][] = [];
  const keptRowIndexes: number[] = [];

  rows.forEach((raw, rowIndex) => {
    let row = [...raw];
    if (options.fixRaggedRows && row.length !== width) {
      stats.ragged_rows_fixed += 1;
      if (collectFixes) {
        fixes.push({
          id: `ragged-${rowIndex}`,
          kind: "ragged",
          row: rowIndex + 1,
          column: null,
          before: `${row.length} cells`,
          after: `${width} cells`,
          why: row.length < width
            ? "This row had fewer cells than the header, so missing cells were filled with blanks."
            : "This row had more cells than the header, so the extra cells were removed.",
        });
      }
      row = row.concat(Array(Math.max(0, width - row.length)).fill("")).slice(0, width);
    }

    const cells: string[] = [];
    row.forEach((cell, columnIndex) => {
      let value = cell;
      const column = newHeader[columnIndex] ?? `column_${columnIndex + 1}`;
      if (options.trimWhitespace && value !== value.trim()) {
        const before = value;
        value = value.trim();
        stats.cells_trimmed += 1;
        if (collectFixes) {
          fixes.push({
            id: `trim-${rowIndex}-${columnIndex}`,
            kind: "trim",
            row: rowIndex + 1,
            column,
            before,
            after: value,
            why: "Leading or trailing spaces were removed.",
          });
        }
      }
      if (options.standardizeNulls && isNull(value) && value !== options.nullValue) {
        const before = value;
        value = options.nullValue;
        stats.nulls_standardized += 1;
        if (collectFixes) {
          fixes.push({
            id: `null-${rowIndex}-${columnIndex}`,
            kind: "null",
            row: rowIndex + 1,
            column,
            before,
            after: value,
            why: `“${before}” is treated as a missing value and replaced with ${options.nullValue === "" ? "an empty cell" : `“${options.nullValue}”`}.`,
          });
        }
      }
      cells.push(value);
    });

    if (options.dropEmptyRows && cells.every((cell) => isNull(cell))) {
      stats.empty_rows_dropped += 1;
      if (collectFixes) {
        fixes.push({
          id: `empty-${rowIndex}`,
          kind: "empty",
          row: rowIndex + 1,
          column: null,
          before: cells.join(" | "),
          after: "(row removed)",
          why: "Every cell in this row was empty or a missing-value token.",
        });
      }
      return;
    }

    if (options.dropDuplicates) {
      const key = JSON.stringify(cells);
      if (seen.has(key)) {
        stats.duplicate_rows_dropped += 1;
        if (collectFixes) {
          fixes.push({
            id: `dup-${rowIndex}`,
            kind: "duplicate",
            row: rowIndex + 1,
            column: null,
            before: cells.join(" | "),
            after: "(row removed)",
            why: "This row matched an earlier row after the other cleaning steps.",
          });
        }
        return;
      }
      seen.add(key);
    }

    out.push(cells);
    keptRowIndexes.push(rowIndex);
  });

  return { header: newHeader, rows: out, stats, fixes, keptRowIndexes };
}
