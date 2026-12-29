import type { CleanResult } from "./engine/cleaner";

export function countLabel(count: number, singular: string, plural: string): string {
  return `${count.toLocaleString()} ${count === 1 ? singular : plural}`;
}

export function formatCleanStats(result: CleanResult): string {
  const stats = result.stats;
  return `${countLabel(result.rows.length, "row", "rows")} kept. ` +
    `${countLabel(stats.cells_trimmed, "cell trimmed", "cells trimmed")}, ` +
    `${countLabel(stats.nulls_standardized, "missing value standardized", "missing values standardized")}, ` +
    `${countLabel(stats.ragged_rows_fixed, "ragged row fixed", "ragged rows fixed")}, ` +
    `${countLabel(stats.empty_rows_dropped, "empty row dropped", "empty rows dropped")}, ` +
    `${countLabel(stats.duplicate_rows_dropped, "duplicate row dropped", "duplicate rows dropped")}.`;
}

export function visibleFixValue(value: string): string {
  if (value === "") return "(empty)";
  if (!/^[\s]|[\s]$/.test(value) && !value.includes("\t") && !value.includes("\n")) return value;
  return value.replaceAll("\t", "⇥").replaceAll("\n", "↵\n").replaceAll(" ", "·");
}

export function previewSourceRows(originalRows: string[][], keptRowIndexes: number[], limit: number): string[][] {
  return keptRowIndexes.slice(0, limit).map((index) => originalRows[index] ?? []);
}

export function previewCellChanged(originalRow: string[] | undefined, columnIndex: number, cleanedValue: string): boolean {
  if (!originalRow || columnIndex >= originalRow.length) return true;
  return originalRow[columnIndex] !== cleanedValue;
}

export function undoMessage(hadHistory: boolean): string {
  return hadHistory ? "Undid the last change." : "There is nothing to undo.";
}
