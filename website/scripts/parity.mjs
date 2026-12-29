import { existsSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = join(root, "..");
const cliModule = existsSync(join(repoRoot, "csvdoctor", "cli.py"));
const work = join(tmpdir(), `csvdoctor-parity-${Date.now()}`);
mkdirSync(work, { recursive: true });

const defaultOptions = {
  trimWhitespace: true,
  normalizeHeaders: true,
  standardizeNulls: true,
  nullValue: "",
  dropEmptyRows: true,
  dropDuplicates: true,
  fixRaggedRows: true,
};

const fixtures = [
  {
    name: "readme-sample",
    file: "sales.csv",
    text: "Customer ID,City,Amount\n1,NYC,10\n2, LA ,NA\n2, LA ,NA\n3,,1000\n",
    rules: { maxNullPct: 10, noDuplicates: true, requireColumns: ["Email"], minRows: 99 },
  },
  {
    name: "semicolon",
    file: "euro.csv",
    text: "Nom;Ville;Montant\nAda;Northhaven;10\nAda;Northhaven;10\nGrace; Eastport ;NA\n",
    rules: { maxNullPct: 20, noDuplicates: true, requireColumns: ["Ville"], minRows: 2 },
  },
  {
    name: "tab-and-pipe",
    file: "tabs.tsv",
    text: "id\tcity\tamount\n1\tNorthhaven\t3\n2\tEastport\t\n",
    rules: { maxNullPct: 50, noDuplicates: false, requireColumns: ["city"], minRows: 1 },
  },
  {
    name: "pipe",
    file: "pipe.csv",
    text: "id|city|flag\n1|Northhaven|yes\n2|Eastport|no\n2|Eastport|no\n",
    rules: { maxNullPct: 0, noDuplicates: true, requireColumns: ["missing"], minRows: 4 },
  },
  {
    name: "quoted-multiline-bom",
    file: "quoted.csv",
    text: "\uFEFFName,Note\n\"Ada Lovelace\",\"line1\nline2\"\n\"Grace Hopper\",NA\n",
    rules: { maxNullPct: 10, noDuplicates: false, requireColumns: ["Name"], minRows: 2 },
  },
  {
    name: "ragged-and-empty",
    file: "ragged.csv",
    text: "Name,Age\n Ann ,30\nAnn,30\n,NA\nBob,null\nCy\n\n",
    rules: { maxNullPct: 5, noDuplicates: true, requireColumns: [], minRows: 1 },
  },
  {
    name: "spaces-after-delimiter",
    file: "spaced.csv",
    text: "a, b, c\n1, 2, 3\n4, 5, 6\n",
    rules: { maxNullPct: 0, noDuplicates: false, requireColumns: ["b"], minRows: 2 },
  },
  {
    name: "keep-flags",
    file: "keep.csv",
    text: "Customer ID,City,Amount\n1,NYC,10\n2, LA ,NA\n2, LA ,NA\n3,,1000\n",
    cleanArgs: ["--keep-headers", "--keep-duplicates", "--null-value", "N/A"],
    options: { ...defaultOptions, normalizeHeaders: false, dropDuplicates: false, nullValue: "N/A" },
    rules: { maxNullPct: null, noDuplicates: false, requireColumns: ["City"], minRows: 2 },
  },
  {
    name: "no-trim-keep-empty",
    file: "notrim.csv",
    text: "Name,Age\n Ann ,30\n\nBob,null\n",
    cleanArgs: ["--no-trim", "--keep-empty-rows"],
    options: { ...defaultOptions, trimWhitespace: false, dropEmptyRows: false },
    rules: { maxNullPct: null, noDuplicates: false, requireColumns: [], minRows: null },
  },
  {
    name: "dates-bools-floats",
    file: "types.csv",
    text: "when,ok,score,label\n2024-03-02,yes,1.5,alpha\n03/14/2024,no,2.5,beta\n2024-04-01,TRUE,100,alpha\n",
    rules: { maxNullPct: 0, noDuplicates: true, requireColumns: ["when", "ok"], minRows: 3 },
  },
  {
    name: "outliers",
    file: "outliers.csv",
    text: "n\n1\n2\n3\n4\n5\n6\n100\n",
    rules: { maxNullPct: 0, noDuplicates: false, requireColumns: ["n"], minRows: 7 },
  },
];

function runCli(args) {
  const env = {
    ...process.env,
    PYTHONPATH: cliModule ? `${repoRoot}${process.env.PYTHONPATH ? `:${process.env.PYTHONPATH}` : ""}` : process.env.PYTHONPATH,
  };
  const command = cliModule ? "python3" : "csvdoctor";
  const commandArgs = cliModule ? ["-m", "csvdoctor", ...args] : args;
  const result = spawnSync(command, commandArgs, { encoding: "utf8", env, cwd: cliModule ? repoRoot : root });
  if (result.status !== 0 && result.status !== 1) {
    throw new Error(`${command} ${commandArgs.join(" ")} failed (${result.status}): ${result.stderr || result.stdout}`);
  }
  return result;
}

function normalizeCheck(text, label) {
  // The CLI prints the path argument. The website prints the file name the visitor opened.
  return text.replace(`OK: ${label} passed`, "OK: FILE passed");
}

const failures = [];

for (const fixture of fixtures) {
  const dir = join(work, fixture.name);
  mkdirSync(dir);
  const input = join(dir, fixture.file);
  writeFileSync(input, fixture.text);
  const pyClean = join(dir, "py-clean.csv");
  const jsClean = join(dir, "js-clean.csv");
  const pyJson = join(dir, "py.json");
  const jsJson = join(dir, "js.json");
  const pyCheck = join(dir, "py-check.txt");
  const jsCheck = join(dir, "js-check.txt");

  const cleanArgs = ["clean", input, "-o", pyClean, ...(fixture.cleanArgs ?? [])];
  runCli(cleanArgs);

  runCli(["profile", input, "--format", "json", "-o", pyJson]);

  const checkArgs = ["check", input];
  if (fixture.rules.maxNullPct !== null && fixture.rules.maxNullPct !== undefined) checkArgs.push("--max-null-pct", String(fixture.rules.maxNullPct));
  if (fixture.rules.noDuplicates) checkArgs.push("--no-duplicates");
  if (fixture.rules.requireColumns?.length) checkArgs.push("--require", ...fixture.rules.requireColumns);
  if (fixture.rules.minRows !== null && fixture.rules.minRows !== undefined) checkArgs.push("--min-rows", String(fixture.rules.minRows));
  const checkProc = runCli(checkArgs);
  writeFileSync(pyCheck, checkProc.stdout);

  const specPath = join(dir, "spec.json");
  writeFileSync(specPath, JSON.stringify({
    input,
    delimiter: null,
    options: fixture.options ?? defaultOptions,
    rules: {
      maxNullPct: fixture.rules.maxNullPct ?? null,
      noDuplicates: Boolean(fixture.rules.noDuplicates),
      requireColumns: fixture.rules.requireColumns ?? [],
      minRows: fixture.rules.minRows ?? null,
    },
    fileLabel: fixture.file,
    cleanOutput: jsClean,
    jsonOutput: jsJson,
    checkOutput: jsCheck,
    statsOutput: join(dir, "js-stats.json"),
  }));

  const js = spawnSync("npx", ["vite-node", join(root, "scripts/run-engine.mjs"), specPath], {
    cwd: root,
    encoding: "utf8",
  });
  if (js.status !== 0) {
    failures.push(`${fixture.name}: JS engine failed: ${js.stderr || js.stdout}`);
    continue;
  }

  const pairs = [
    ["clean", readFileSync(pyClean), readFileSync(jsClean)],
    ["json", readFileSync(pyJson, "utf8"), readFileSync(jsJson, "utf8")],
    ["check", normalizeCheck(readFileSync(pyCheck, "utf8"), input), normalizeCheck(readFileSync(jsCheck, "utf8"), fixture.file)],
  ];
  for (const [label, left, right] of pairs) {
    const a = Buffer.isBuffer(left) ? left.toString("utf8") : left;
    const b = Buffer.isBuffer(right) ? right.toString("utf8") : right;
    if (a !== b) {
      failures.push(`${fixture.name} ${label} mismatch\n--- python ---\n${a}\n--- web ---\n${b}`);
    }
  }
}

rmSync(work, { recursive: true, force: true });

if (failures.length) {
  console.error(failures.join("\n\n"));
  console.error(`\n${failures.length} parity failure(s)`);
  process.exit(1);
}

console.log(`CLI parity passed for ${fixtures.length} fixtures.`);
