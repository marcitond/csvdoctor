import { describe, expect, it } from "vitest";
import { parseCsv, writeCsv } from "../src/engine/csv";
import { cleanRows, normalizeHeaders, toSnakeCase } from "../src/engine/cleaner";
import { checkTable } from "../src/engine/check";
import { profileRows } from "../src/engine/profiler";
import { toJson } from "../src/engine/report";
import { pyRound } from "../src/engine/py";

const SAMPLE = "Customer ID,City,Amount\n1,NYC,10\n2, LA ,NA\n2, LA ,NA\n3,,1000\n";

describe("csvdoctor engine", () => {
  it("matches the documented snake_case cases", () => {
    expect(toSnakeCase(" Total Sales ($) ")).toBe("total_sales");
    expect(toSnakeCase("customerID")).toBe("customer_id");
    expect(toSnakeCase("First-Name")).toBe("first_name");
    expect(toSnakeCase("Café Owner")).toBe("cafe_owner");
    expect(toSnakeCase("2024 revenue")).toBe("col_2024_revenue");
    expect(toSnakeCase("$$$")).toBe("column");
    expect(normalizeHeaders(["ID", "id", "Id "])).toEqual(["id", "id_2", "id_3"]);
  });

  it("parses quoted multiline fields and rejects empty input", () => {
    const parsed = parseCsv('a,b\n"line1\nline2",2\n');
    expect(parsed.header).toEqual(["a", "b"]);
    expect(parsed.rows).toEqual([["line1\nline2", "2"]]);
    expect(() => parseCsv("   ")).toThrow(/empty/);
  });

  it("strips a UTF-8 BOM before reading the header", () => {
    const parsed = parseCsv("\uFEFFx,y\n1,2\n");
    expect(parsed.header).toEqual(["x", "y"]);
  });

  it("cleans the README sample the same way the CLI does", () => {
    const { header, rows } = parseCsv(SAMPLE);
    const result = cleanRows(header, rows);
    expect(result.header).toEqual(["customer_id", "city", "amount"]);
    expect(result.rows).toEqual([
      ["1", "NYC", "10"],
      ["2", "LA", ""],
      ["3", "", "1000"],
    ]);
    expect(result.stats).toEqual({
      cells_trimmed: 2,
      nulls_standardized: 2,
      empty_rows_dropped: 0,
      duplicate_rows_dropped: 1,
      ragged_rows_fixed: 0,
    });
    expect(writeCsv(result.header, result.rows)).toBe("customer_id,city,amount\r\n1,NYC,10\r\n2,LA,\r\n3,,1000\r\n");
  });

  it("profiles the README sample", () => {
    const { header, rows } = parseCsv(SAMPLE);
    const profile = profileRows(header, rows);
    expect(profile.row_count).toBe(4);
    expect(profile.duplicate_rows).toBe(1);
    expect(profile.columns[2]?.null_pct).toBe(50);
    expect(toJson(profile)).toContain('"null_pct": 50.0');
  });

  it("reports the same check failures as the CLI", () => {
    const { header, rows } = parseCsv(SAMPLE);
    const result = checkTable(header, rows, {
      maxNullPct: 10,
      noDuplicates: true,
      requireColumns: ["Email"],
      minRows: 99,
    }, "sales.csv");
    expect(result.ok).toBe(false);
    expect(result.failures).toEqual([
      "missing required column 'Email'",
      "column 'City' is 25% null (max 10%)",
      "column 'Amount' is 50% null (max 10%)",
      "1 duplicate row(s) found",
      "only 4 row(s), expected at least 99",
    ]);
  });

  it("uses banker's rounding like Python", () => {
    expect(pyRound(1.25, 1)).toBe(1.2);
    expect(pyRound(1.35, 1)).toBe(1.4);
    expect(pyRound(0.125, 2)).toBe(0.12);
  });
});
