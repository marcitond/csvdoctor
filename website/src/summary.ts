import type { DatasetProfile } from "./engine/profiler";
import { delimiterLabel } from "./engine/csv";
import { countLabel } from "./display";

export function plainSummary(profile: DatasetProfile, delimiter: string, fileName: string): string[] {
  const lines: string[] = [];
  const rowWord = profile.row_count === 1 ? "row" : "rows";
  const colWord = profile.column_count === 1 ? "column" : "columns";
  lines.push(`${fileName} has ${profile.row_count.toLocaleString()} ${rowWord} and ${profile.column_count} ${colWord}. The columns are separated by ${delimiterLabel(delimiter)}.`);

  if (profile.duplicate_rows) {
    lines.push(`${profile.duplicate_rows.toLocaleString()} duplicate ${profile.duplicate_rows === 1 ? "row looks" : "rows look"} like a repeat of an earlier row.`);
  }
  if (profile.ragged_rows) {
    lines.push(`${profile.ragged_rows.toLocaleString()} ${profile.ragged_rows === 1 ? "row does" : "rows do"} not have the same number of cells as the header.`);
  }

  const missing = [...profile.columns].sort((a, b) => b.null_count - a.null_count || a.name.localeCompare(b.name));
  const worst = missing[0];
  if (worst && worst.null_count > 0) {
    lines.push(`${worst.name} has the most missing values: ${worst.null_count.toLocaleString()} of ${worst.count.toLocaleString()} (${worst.null_pct}%).`);
  } else {
    lines.push("No missing values were found.");
  }

  const messyNames = profile.columns.filter((column) => column.name !== column.name.trim() || /\s/.test(column.name) || /[A-Z]/.test(column.name));
  if (messyNames.length) {
    lines.push("Some column names have spaces or capital letters. Cleaning rewrites them to simple snake_case names.");
  }

  const outliers = profile.columns.filter((column) => column.outliers > 0);
  if (outliers.length) {
    const names = outliers.map((column) => `${column.name} (${column.outliers})`).join(", ");
    lines.push(`Unusual numeric values, using the usual 1.5 IQR rule: ${names}. Cleaning leaves these values in place.`);
  }

  if (!profile.duplicate_rows && !profile.ragged_rows && (!worst || worst.null_count === 0) && !messyNames.length) {
    lines.push("This file already looks tidy. You can still clean it or download a checked copy.");
  } else {
    lines.push("Cleaning can trim spaces, fill ragged rows, standardize missing values, drop empty rows, and remove duplicates. You can switch any of those fixes off before you download.");
  }
  return lines;
}

export function mostMissingColumn(profile: DatasetProfile): string {
  if (!profile.columns.length) return "This file has no columns.";
  const ranked = [...profile.columns].sort((a, b) => b.null_count - a.null_count || b.null_pct - a.null_pct || a.name.localeCompare(b.name));
  const top = ranked[0]!;
  if (top.null_count === 0) return "No column has missing values.";
  const tied = ranked.filter((column) => column.null_count === top.null_count);
  if (tied.length > 1) {
    return `${tied.map((column) => column.name).join(", ")} are tied for the most missing values, with ${top.null_count.toLocaleString()} each.`;
  }
  return `${top.name} has the most missing values: ${top.null_count.toLocaleString()} of ${countLabel(top.count, "cell", "cells")} (${top.null_pct}%).`;
}
