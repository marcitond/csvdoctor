import { formatG, pyFloat, pythonJsonDumps } from "./py";
import type { ColumnProfile, DatasetProfile } from "./profiler";

function fmt(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return formatG(value);
  return String(value).replaceAll("|", "\\|");
}

export function profileToJsonObject(profile: DatasetProfile): unknown {
  return {
    row_count: profile.row_count,
    column_count: profile.column_count,
    duplicate_rows: profile.duplicate_rows,
    ragged_rows: profile.ragged_rows,
    columns: profile.columns.map((column) => columnToJson(column)),
  };
}

function columnToJson(column: ColumnProfile): Record<string, unknown> {
  const numeric = column.inferred_type === "integer" || column.inferred_type === "float";
  return {
    name: column.name,
    inferred_type: column.inferred_type,
    count: column.count,
    null_count: column.null_count,
    null_pct: pyFloat(column.null_pct),
    unique_count: column.unique_count,
    min_length: column.min_length,
    max_length: column.max_length,
    top_values: column.top_values,
    min: numeric && typeof column.min === "number" ? pyFloat(column.min) : column.min,
    max: numeric && typeof column.max === "number" ? pyFloat(column.max) : column.max,
    mean: column.mean === null ? null : pyFloat(column.mean),
    median: column.median === null ? null : pyFloat(column.median),
    stdev: column.stdev === null ? null : pyFloat(column.stdev),
    outliers: column.outliers,
  };
}

export function toJson(profile: DatasetProfile): string {
  return pythonJsonDumps(profileToJsonObject(profile), 2);
}

export function toMarkdown(profile: DatasetProfile, title = "CSV profile"): string {
  const lines = [
    `# ${title}`,
    "",
    `- Rows: **${profile.row_count}**`,
    `- Columns: **${profile.column_count}**`,
    `- Duplicate rows: **${profile.duplicate_rows}**`,
    `- Ragged rows: **${profile.ragged_rows}**`,
    "",
    "| Column | Type | Nulls | Null % | Unique | Min | Max | Mean | Outliers | Top value |",
    "|---|---|---:|---:|---:|---|---|---:|---:|---|",
  ];
  for (const column of profile.columns) {
    const top = column.top_values[0] ? `${fmt(column.top_values[0][0])} (${column.top_values[0][1]})` : "";
    lines.push(
      `| ${fmt(column.name)} | ${column.inferred_type} | ${column.null_count} | ${formatG(column.null_pct)} | ${column.unique_count} | ${fmt(column.min)} | ${fmt(column.max)} | ${fmt(column.mean)} | ${column.outliers} | ${top} |`,
    );
  }
  return `${lines.join("\n")}\n`;
}
