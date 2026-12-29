/// <reference lib="webworker" />

import { parseCsv, stripBom } from "./engine/csv";
import { cleanRows, type CleanOptions } from "./engine/cleaner";
import { profileRows } from "./engine/profiler";
import { checkTable, type CheckRules } from "./engine/check";

type Request =
  | { id: number; type: "analyze"; text: string; delimiter: string | null }
  | { id: number; type: "clean"; header: string[]; rows: string[][]; options: CleanOptions }
  | { id: number; type: "check"; header: string[]; rows: string[][]; rules: CheckRules; fileLabel: string };

self.onmessage = (event: MessageEvent<Request>) => {
  const message = event.data;
  try {
    if (message.type === "analyze") {
      const started = performance.now();
      const parsed = parseCsv(stripBom(message.text), message.delimiter);
      const profile = profileRows(parsed.header, parsed.rows);
      self.postMessage({
        id: message.id,
        ok: true,
        header: parsed.header,
        rows: parsed.rows,
        dialect: parsed.dialect,
        profile,
        elapsedMs: performance.now() - started,
      });
      return;
    }
    if (message.type === "clean") {
      const started = performance.now();
      const result = cleanRows(message.header, message.rows, message.options, true);
      self.postMessage({ id: message.id, ok: true, result, elapsedMs: performance.now() - started });
      return;
    }
    const started = performance.now();
    const result = checkTable(message.header, message.rows, message.rules, message.fileLabel);
    self.postMessage({ id: message.id, ok: true, result, elapsedMs: performance.now() - started });
  } catch (error) {
    self.postMessage({
      id: message.id,
      ok: false,
      error: error instanceof Error ? error.message : "Could not read this file.",
    });
  }
};
