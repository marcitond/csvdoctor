import { describe, expect, it } from "vitest";
import { interpretCommand } from "../src/commands";

describe("command interpretation", () => {
  it("understands everyday cleaning requests", () => {
    expect(interpretCommand("clean my file").action).toEqual({ type: "clean" });
    expect(interpretCommand("Clean my file.").action).toEqual({ type: "clean" });
    expect(interpretCommand("remove duplicates").action).toEqual({ type: "set-duplicates", drop: true, clean: true });
    expect(interpretCommand("what's wrong with it").action).toEqual({ type: "problems" });
    expect(interpretCommand("which column has the most missing values").action).toEqual({ type: "most-missing" });
    expect(interpretCommand("undo").action).toEqual({ type: "undo" });
    expect(interpretCommand("download").action).toEqual({ type: "download" });
  });

  it("understands developer requests, including spoken numbers", () => {
    expect(interpretCommand("fail if nulls are over five percent").action).toEqual({ type: "check", maxNullPct: 5 });
    expect(interpretCommand("fail if nulls are over 5%").action).toEqual({ type: "check", maxNullPct: 5 });
    expect(interpretCommand("show me the command").action).toEqual({ type: "show-command" });
  });

  it("says when a request is not understood", () => {
    const result = interpretCommand("paint the spreadsheet purple");
    expect(result.understood).toBe(false);
    expect(result.action.type).toBe("unknown");
    expect(result.heard).toBe("paint the spreadsheet purple");
  });

  it("treats typed and spoken phrasing the same after normalization", () => {
    expect(interpretCommand("What's wrong with it?").normalized).toBe(interpretCommand("whats wrong with it").normalized);
  });
});
