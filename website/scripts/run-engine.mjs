import { readFileSync, writeFileSync } from "node:fs";
import { parseCsv, stripBom, writeCsv } from "../src/engine/csv.ts";
import { cleanRows } from "../src/engine/cleaner.ts";
import { checkTable } from "../src/engine/check.ts";
import { profileRows } from "../src/engine/profiler.ts";
import { toJson } from "../src/engine/report.ts";

const spec = JSON.parse(readFileSync(process.argv[2], "utf8"));
const text = stripBom(readFileSync(spec.input, "utf8"));
const parsed = parseCsv(text, spec.delimiter ?? null);
const profile = profileRows(parsed.header, parsed.rows);
const cleaned = cleanRows(parsed.header, parsed.rows, spec.options);
const check = checkTable(parsed.header, parsed.rows, spec.rules, spec.fileLabel);
writeFileSync(spec.cleanOutput, writeCsv(cleaned.header, cleaned.rows));
writeFileSync(spec.jsonOutput, `${toJson(profile)}\n`);
writeFileSync(spec.checkOutput, `${check.message}\n`);
writeFileSync(spec.statsOutput, JSON.stringify({ stats: cleaned.stats, delimiter: parsed.dialect.delimiter, rows: cleaned.rows.length }));
