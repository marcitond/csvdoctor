import { formatG } from "./py";
import { profileRows, type DatasetProfile } from "./profiler";

export type CheckRules = {
  maxNullPct: number | null;
  noDuplicates: boolean;
  requireColumns: string[];
  minRows: number | null;
};

export type CheckResult = {
  ok: boolean;
  failures: string[];
  message: string;
  profile: DatasetProfile;
};

export const DEFAULT_CHECK_RULES: CheckRules = {
  maxNullPct: null,
  noDuplicates: false,
  requireColumns: [],
  minRows: null,
};

export function checkTable(header: string[], rows: string[][], rules: CheckRules, fileLabel = "this file"): CheckResult {
  const profile = profileRows(header, rows);
  const failures: string[] = [];
  const names = new Set(profile.columns.map((column) => column.name));

  for (const column of rules.requireColumns) {
    if (!names.has(column)) failures.push(`missing required column '${column}'`);
  }

  if (rules.maxNullPct !== null) {
    for (const column of profile.columns) {
      if (column.null_pct > rules.maxNullPct) {
        failures.push(`column '${column.name}' is ${formatG(column.null_pct)}% null (max ${formatG(rules.maxNullPct)}%)`);
      }
    }
  }

  if (rules.noDuplicates && profile.duplicate_rows) {
    failures.push(`${profile.duplicate_rows} duplicate row(s) found`);
  }

  if (rules.minRows !== null && profile.row_count < rules.minRows) {
    failures.push(`only ${profile.row_count} row(s), expected at least ${rules.minRows}`);
  }

  const message = failures.length
    ? failures.map((failure) => `FAIL: ${failure}`).join("\n")
    : `OK: ${fileLabel} passed all checks (${profile.row_count} rows, ${profile.column_count} columns)`;

  return { ok: failures.length === 0, failures, message, profile };
}
