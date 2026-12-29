export { parseCsv, sniffDelimiter, writeCsv, stripBom, delimiterLabel, type Dialect, type Table } from "./csv";
export { cleanRows, normalizeHeaders, toSnakeCase, DEFAULT_CLEAN_OPTIONS, type CleanOptions, type CleanResult, type FixRecord } from "./cleaner";
export { profileRows, isNull, inferType, type DatasetProfile, type ColumnProfile } from "./profiler";
export { checkTable, DEFAULT_CHECK_RULES, type CheckRules, type CheckResult } from "./check";
export { toJson, toMarkdown } from "./report";

export function cliCleanCommand(fileName: string, options: import("./cleaner").CleanOptions): string {
  const parts = ["csvdoctor", "clean", shellQuote(fileName), "-o", shellQuote(cleanedName(fileName))];
  if (!options.normalizeHeaders) parts.push("--keep-headers");
  if (!options.dropDuplicates) parts.push("--keep-duplicates");
  if (!options.dropEmptyRows) parts.push("--keep-empty-rows");
  if (!options.trimWhitespace) parts.push("--no-trim");
  if (options.nullValue !== "") parts.push("--null-value", shellQuote(options.nullValue));
  return parts.join(" ");
}

export function cliCheckCommand(fileName: string, rules: import("./check").CheckRules): string {
  const parts = ["csvdoctor", "check", shellQuote(fileName)];
  if (rules.maxNullPct !== null) parts.push("--max-null-pct", String(rules.maxNullPct));
  if (rules.noDuplicates) parts.push("--no-duplicates");
  if (rules.requireColumns.length) parts.push("--require", ...rules.requireColumns.map(shellQuote));
  if (rules.minRows !== null) parts.push("--min-rows", String(rules.minRows));
  return parts.join(" ");
}

export function cliProfileCommand(fileName: string, format: "md" | "json" = "json"): string {
  return format === "json"
    ? `csvdoctor profile ${shellQuote(fileName)} --format json`
    : `csvdoctor profile ${shellQuote(fileName)}`;
}

export function cleanedName(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, "") || "data";
  return `${base}_clean.csv`;
}

function shellQuote(value: string): string {
  if (/^[A-Za-z0-9_./+-]+$/.test(value)) return value;
  return `'${value.replaceAll("'", `'\\''`)}'`;
}
