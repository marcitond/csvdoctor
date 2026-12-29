import { describe, expect, it } from "vitest";
import { cleanRows } from "../src/engine/cleaner";
import { parseCsv } from "../src/engine/csv";
import {
  formatCleanStats,
  previewCellChanged,
  previewSourceRows,
  undoMessage,
  visibleFixValue,
} from "../src/display";
import { EXAMPLE_CSV } from "../src/example";
import { mostMissingColumn } from "../src/summary";
import { profileRows } from "../src/engine/profiler";

describe("display helpers", () => {
  it("uses singular words for counts of 1", () => {
    const parsed = parseCsv(EXAMPLE_CSV);
    const result = cleanRows(parsed.header, parsed.rows);
    const text = formatCleanStats(result);
    expect(text).toContain("1 ragged row fixed");
    expect(text).toContain("1 empty row dropped");
    expect(text).toContain("1 duplicate row dropped");
    expect(text).not.toContain("1 ragged rows");
    expect(text).not.toContain("1 empty rows");
    expect(text).not.toContain("1 duplicate rows");
  });

  it("makes trimmed spaces visible", () => {
    expect(visibleFixValue(" Ada Lovelace ")).toBe("·Ada·Lovelace·");
    expect(visibleFixValue("Ada Lovelace")).toBe("Ada Lovelace");
    expect(visibleFixValue("")).toBe("(empty)");
  });

  it("compares cleaned preview rows with the original rows they came from", () => {
    const parsed = parseCsv(EXAMPLE_CSV);
    const result = cleanRows(parsed.header, parsed.rows);
    const sources = previewSourceRows(parsed.rows, result.keptRowIndexes, 8);
    expect(sources[0]).toEqual(parsed.rows[result.keptRowIndexes[0]!]);
    expect(previewCellChanged(sources[0], 0, result.rows[0]![0]!)).toBe(false);
    expect(previewCellChanged([" Ada Lovelace "], 0, "Ada Lovelace")).toBe(true);
    expect(previewCellChanged(["1001", "Ada Lovelace"], 0, "1001")).toBe(false);
  });

  it("describes undo without reusing the previous answer", () => {
    expect(undoMessage(true)).toBe("Undid the last change.");
    expect(undoMessage(false)).toBe("There is nothing to undo.");
  });

  it("uses a singular cell word when a column has one value", () => {
    const profile = profileRows(["note"], [[""]]);
    expect(mostMissingColumn(profile)).toBe("note has the most missing values: 1 of 1 cell (100%).");
  });
});
