import "./styles.css";
import {
  checkTable,
  cleanRows,
  cliCheckCommand,
  cliCleanCommand,
  cliProfileCommand,
  DEFAULT_CHECK_RULES,
  DEFAULT_CLEAN_OPTIONS,
  delimiterLabel,
  parseCsv,
  profileRows,
  stripBom,
  toJson,
  toMarkdown,
  writeCsv,
  type CheckRules,
  type CleanOptions,
  type CleanResult,
  type DatasetProfile,
} from "./engine";
import { COMMAND_HELP, interpretCommand, type CommandAction } from "./commands";
import { EXAMPLE_CSV, EXAMPLE_FILE_NAME, EXAMPLE_NOTE } from "./example";
import { mostMissingColumn, plainSummary } from "./summary";
import { countLabel, formatCleanStats, previewCellChanged, previewSourceRows, undoMessage, visibleFixValue } from "./display";

type Snapshot = {
  options: CleanOptions;
  rules: CheckRules;
  cleaned: boolean;
};

type AppState = {
  fileName: string;
  text: string;
  header: string[];
  rows: string[][];
  delimiter: string;
  profile: DatasetProfile | null;
  options: CleanOptions;
  rules: CheckRules;
  cleanResult: CleanResult | null;
  cleaned: boolean;
  history: Snapshot[];
  fixPage: number;
  lastHeard: string;
  lastAction: string;
};

const FIX_PAGE_SIZE = 12;
const PREVIEW_ROWS = 8;

const state: AppState = {
  fileName: "",
  text: "",
  header: [],
  rows: [],
  delimiter: ",",
  profile: null,
  options: { ...DEFAULT_CLEAN_OPTIONS },
  rules: { ...DEFAULT_CHECK_RULES, requireColumns: [] },
  cleanResult: null,
  cleaned: false,
  history: [],
  fixPage: 0,
  lastHeard: "",
  lastAction: "",
};

const $ = <T extends HTMLElement>(id: string) => {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node as T;
};

let worker: Worker | null = null;
let requestId = 0;
const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();

function getWorker(): Worker | null {
  if (worker) return worker;
  try {
    worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<{ id: number; ok: boolean; error?: string }>) => {
      const waiter = pending.get(event.data.id);
      if (!waiter) return;
      pending.delete(event.data.id);
      if (event.data.ok) waiter.resolve(event.data);
      else waiter.reject(new Error(event.data.error || "Worker failed"));
    };
    worker.onerror = () => {
      worker = null;
    };
    return worker;
  } catch {
    return null;
  }
}

function callWorker<T>(payload: Record<string, unknown>): Promise<T> {
  const active = getWorker();
  if (!active) return Promise.reject(new Error("no-worker"));
  const id = ++requestId;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: (value) => resolve(value as T), reject });
    active.postMessage({ id, ...payload });
  });
}

function setStatus(text: string) {
  $("file-status").textContent = text;
}

function currentDelimiter(): string | null {
  const value = $<HTMLSelectElement>("delimiter").value;
  return value === "" ? null : value;
}

function readOptionsFromForm(): CleanOptions {
  return {
    normalizeHeaders: $<HTMLInputElement>("opt-headers").checked,
    trimWhitespace: $<HTMLInputElement>("opt-trim").checked,
    standardizeNulls: $<HTMLInputElement>("opt-nulls").checked,
    fixRaggedRows: $<HTMLInputElement>("opt-ragged").checked,
    dropEmptyRows: $<HTMLInputElement>("opt-empty").checked,
    dropDuplicates: $<HTMLInputElement>("opt-dupes").checked,
    nullValue: $<HTMLInputElement>("opt-null-value").value,
  };
}

function writeOptionsToForm(options: CleanOptions) {
  $<HTMLInputElement>("opt-headers").checked = options.normalizeHeaders;
  $<HTMLInputElement>("opt-trim").checked = options.trimWhitespace;
  $<HTMLInputElement>("opt-nulls").checked = options.standardizeNulls;
  $<HTMLInputElement>("opt-ragged").checked = options.fixRaggedRows;
  $<HTMLInputElement>("opt-empty").checked = options.dropEmptyRows;
  $<HTMLInputElement>("opt-dupes").checked = options.dropDuplicates;
  $<HTMLInputElement>("opt-null-value").value = options.nullValue;
}

function readRulesFromForm(): CheckRules {
  const nullRaw = $<HTMLInputElement>("rule-null").value.trim();
  const rowsRaw = $<HTMLInputElement>("rule-rows").value.trim();
  const requireRaw = $<HTMLInputElement>("rule-require").value.trim();
  return {
    maxNullPct: nullRaw === "" ? null : Number(nullRaw),
    noDuplicates: $<HTMLInputElement>("rule-dupes").checked,
    requireColumns: requireRaw ? requireRaw.split(",").map((part) => part.trim()).filter(Boolean) : [],
    minRows: rowsRaw === "" ? null : Number(rowsRaw),
  };
}

function writeRulesToForm(rules: CheckRules) {
  $<HTMLInputElement>("rule-null").value = rules.maxNullPct === null ? "" : String(rules.maxNullPct);
  $<HTMLInputElement>("rule-dupes").checked = rules.noDuplicates;
  $<HTMLInputElement>("rule-require").value = rules.requireColumns.join(", ");
  $<HTMLInputElement>("rule-rows").value = rules.minRows === null ? "" : String(rules.minRows);
}

function pushHistory() {
  state.history.push({
    options: { ...state.options },
    rules: { ...state.rules, requireColumns: [...state.rules.requireColumns] },
    cleaned: state.cleaned,
  });
  $<HTMLButtonElement>("undo-btn").disabled = state.history.length === 0;
}

async function analyzeText(text: string, fileName: string, example = false) {
  const started = performance.now();
  setStatus("Reading the file on this device…");
  $("results").hidden = true;
  const delimiter = currentDelimiter();
  try {
    let header: string[];
    let rows: string[][];
    let usedDelimiter: string;
    let profile: DatasetProfile;
    try {
      const result = await callWorker<{ header: string[]; rows: string[][]; dialect: { delimiter: string }; profile: DatasetProfile }>({
        type: "analyze",
        text,
        delimiter,
      });
      header = result.header;
      rows = result.rows;
      usedDelimiter = result.dialect.delimiter;
      profile = result.profile;
    } catch {
      const parsed = parseCsv(stripBom(text), delimiter);
      header = parsed.header;
      rows = parsed.rows;
      usedDelimiter = parsed.dialect.delimiter;
      profile = profileRows(header, rows);
    }

    state.fileName = fileName;
    state.text = text;
    state.header = header;
    state.rows = rows;
    state.delimiter = usedDelimiter;
    state.profile = profile;
    state.options = { ...DEFAULT_CLEAN_OPTIONS };
    state.rules = { ...DEFAULT_CHECK_RULES, requireColumns: [] };
    state.cleanResult = null;
    state.cleaned = false;
    state.history = [];
    state.fixPage = 0;
    writeOptionsToForm(state.options);
    writeRulesToForm(state.rules);
    $("example-note").hidden = !example;
    $("example-note").textContent = example ? EXAMPLE_NOTE : "";
    $("results").hidden = false;
    $("loaded-name").textContent = fileName;
    $("timing").textContent = `Profiled ${countLabel(rows.length, "row", "rows")} in ${Math.round(performance.now() - started)} ms on this device.`;
    renderSummary();
    renderProfile();
    renderPreview();
    renderFixes();
    updateCommandPreview();
    $<HTMLButtonElement>("download-btn").disabled = true;
    $<HTMLButtonElement>("undo-btn").disabled = true;
    $<HTMLButtonElement>("export-json").disabled = false;
    $<HTMLButtonElement>("export-md").disabled = false;
    $("check-result").textContent = "";
    $("check-result").className = "check-result";
    setStatus(`Loaded ${fileName}. ${countLabel(rows.length, "data row", "data rows")}. Delimiter: ${delimiterLabel(usedDelimiter)}.`);
    $("summary-title").focus?.();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not read this file.";
    setStatus(message === "CSV input is empty" ? "This file is empty. Choose a CSV with a header row." : message);
    state.profile = null;
  }
}

function renderSummary() {
  const box = $("summary");
  box.replaceChildren();
  if (!state.profile) return;
  for (const line of plainSummary(state.profile, state.delimiter, state.fileName)) {
    const p = document.createElement("p");
    p.textContent = line;
    box.append(p);
  }
}

function renderProfile() {
  const wrap = $("profile-table");
  wrap.replaceChildren();
  if (!state.profile) return;
  const table = document.createElement("table");
  table.innerHTML = "";
  const caption = document.createElement("caption");
  caption.className = "sr-only";
  caption.textContent = "Column profile";
  table.append(caption);
  const head = document.createElement("thead");
  const hr = document.createElement("tr");
  for (const label of ["Column", "Type", "Missing", "Missing %", "Unique", "Min", "Max", "Mean", "Outliers"]) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = label;
    hr.append(th);
  }
  head.append(hr);
  table.append(head);
  const body = document.createElement("tbody");
  for (const column of state.profile.columns) {
    const tr = document.createElement("tr");
    const values = [
      column.name,
      column.inferred_type,
      String(column.null_count),
      String(column.null_pct),
      String(column.unique_count),
      column.min === null ? "" : String(column.min),
      column.max === null ? "" : String(column.max),
      column.mean === null ? "" : String(column.mean),
      String(column.outliers),
    ];
    for (const value of values) {
      const td = document.createElement("td");
      td.textContent = value;
      tr.append(td);
    }
    body.append(tr);
  }
  table.append(body);
  wrap.append(table);
}

function cellText(value: string): string {
  return value === "" ? "∅" : value;
}

function renderTable(target: HTMLElement, header: string[], rows: string[][], compare?: string[][]) {
  target.replaceChildren();
  const table = document.createElement("table");
  const thead = document.createElement("thead");
  const hr = document.createElement("tr");
  for (const name of header) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = name;
    hr.append(th);
  }
  thead.append(hr);
  table.append(thead);
  const body = document.createElement("tbody");
  rows.slice(0, PREVIEW_ROWS).forEach((row, rowIndex) => {
    const tr = document.createElement("tr");
    header.forEach((_, columnIndex) => {
      const td = document.createElement("td");
      const value = row[columnIndex] ?? "";
      td.textContent = cellText(value);
      if (compare && previewCellChanged(compare[rowIndex], columnIndex, value)) td.className = "changed";
      tr.append(td);
    });
    body.append(tr);
  });
  table.append(body);
  target.append(table);
}

function renderPreview() {
  renderTable($("before-table"), state.header, state.rows);
  if (state.cleanResult) {
    const sourceRows = previewSourceRows(state.rows, state.cleanResult.keptRowIndexes, PREVIEW_ROWS);
    renderTable($("after-table"), state.cleanResult.header, state.cleanResult.rows, sourceRows);
  } else {
    $("after-table").replaceChildren();
    const p = document.createElement("p");
    p.className = "fine";
    p.textContent = "Clean the file to see the result here.";
    $("after-table").append(p);
  }
  const shown = Math.min(PREVIEW_ROWS, state.rows.length);
  $("preview-note").textContent = state.rows.length > PREVIEW_ROWS
    ? `Showing the first ${shown} of ${countLabel(state.rows.length, "original row", "original rows")}. The download includes every kept row.`
    : "Changed cells are highlighted after cleaning.";
}

function kindLabel(kind: string): string {
  switch (kind) {
    case "header": return "Column name";
    case "trim": return "Trimmed spaces";
    case "null": return "Missing value";
    case "ragged": return "Row shape";
    case "empty": return "Empty row";
    case "duplicate": return "Duplicate row";
    default: return kind;
  }
}

function renderFixes() {
  const list = $("fix-list");
  list.replaceChildren();
  const result = state.cleanResult;
  if (!result) {
    $("clean-stats").textContent = "No cleaning has been applied yet.";
    $("fix-pager").hidden = true;
    $("fix-page-label").textContent = "";
    return;
  }
  $("clean-stats").textContent = formatCleanStats(result);

  const pages = Math.max(1, Math.ceil(result.fixes.length / FIX_PAGE_SIZE));
  if (state.fixPage >= pages) state.fixPage = pages - 1;
  const start = state.fixPage * FIX_PAGE_SIZE;
  const slice = result.fixes.slice(start, start + FIX_PAGE_SIZE);
  if (!slice.length) {
    const p = document.createElement("p");
    p.textContent = "These options did not change the file.";
    list.append(p);
  }
  for (const fix of slice) {
    const article = document.createElement("article");
    article.className = "fix";
    const title = document.createElement("strong");
    const where = fix.row === null ? "Header" : `Row ${fix.row}`;
    title.textContent = `${kindLabel(fix.kind)} · ${where}${fix.column ? ` · ${fix.column}` : ""}`;
    const why = document.createElement("p");
    why.textContent = fix.why;
    const change = document.createElement("p");
    const before = document.createElement("code");
    before.textContent = visibleFixValue(fix.before);
    const after = document.createElement("code");
    after.textContent = visibleFixValue(fix.after);
    change.append("Before: ", before, " → After: ", after);
    article.append(title, why, change);
    list.append(article);
  }
  $("fix-pager").hidden = result.fixes.length <= FIX_PAGE_SIZE;
  $("fix-page-label").textContent = `Fixes ${start + 1}–${Math.min(start + FIX_PAGE_SIZE, result.fixes.length)} of ${result.fixes.length}`;
  $<HTMLButtonElement>("fix-prev").disabled = state.fixPage === 0;
  $<HTMLButtonElement>("fix-next").disabled = state.fixPage >= pages - 1;
}

async function applyClean(recordHistory: boolean) {
  if (!state.profile) {
    setStatus("Open a CSV before cleaning.");
    return;
  }
  if (recordHistory) pushHistory();
  state.options = readOptionsFromForm();
  setStatus("Cleaning on this device…");
  const started = performance.now();
  try {
    const response = await callWorker<{ result: CleanResult }>({
      type: "clean",
      header: state.header,
      rows: state.rows,
      options: state.options,
    });
    state.cleanResult = response.result;
  } catch {
    state.cleanResult = cleanRows(state.header, state.rows, state.options, true);
  }
  state.cleaned = true;
  state.fixPage = 0;
  renderFixes();
  renderPreview();
  updateCommandPreview();
  $<HTMLButtonElement>("download-btn").disabled = false;
  setStatus(`Cleaned ${state.fileName} in ${Math.round(performance.now() - started)} ms. Review the fixes, then download.`);
}

function downloadBlob(filename: string, contents: string, type: string) {
  const blob = new Blob([contents], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function downloadCleaned() {
  if (!state.cleanResult) {
    setStatus("Clean the file before downloading.");
    return;
  }
  const csv = writeCsv(state.cleanResult.header, state.cleanResult.rows);
  const base = state.fileName.replace(/\.[^.]+$/, "") || "data";
  downloadBlob(`${base}_clean.csv`, csv, "text/csv;charset=utf-8");
  setStatus(`Downloaded ${base}_clean.csv.`);
}

function undo(): string {
  const previous = state.history.pop();
  if (!previous) {
    const message = undoMessage(false);
    setStatus(message);
    return message;
  }
  state.options = previous.options;
  state.rules = previous.rules;
  writeOptionsToForm(state.options);
  writeRulesToForm(state.rules);
  $<HTMLButtonElement>("undo-btn").disabled = state.history.length === 0;
  if (previous.cleaned) void applyClean(false);
  else {
    state.cleaned = false;
    state.cleanResult = null;
    renderFixes();
    renderPreview();
    $<HTMLButtonElement>("download-btn").disabled = true;
    setStatus(undoMessage(true));
  }
  updateCommandPreview();
  return undoMessage(true);
}

async function runCheck() {
  if (!state.profile) {
    setStatus("Open a CSV before running a check.");
    return;
  }
  state.rules = readRulesFromForm();
  updateCommandPreview();
  let message = "";
  let ok = false;
  try {
    const response = await callWorker<{ result: { message: string; ok: boolean } }>({
      type: "check",
      header: state.header,
      rows: state.rows,
      rules: state.rules,
      fileLabel: state.fileName,
    });
    message = response.result.message;
    ok = response.result.ok;
  } catch {
    const result = checkTable(state.header, state.rows, state.rules, state.fileName);
    message = result.message;
    ok = result.ok;
  }
  const box = $("check-result");
  box.textContent = message;
  box.className = `check-result ${ok ? "pass" : "fail"}`;
  return message;
}

function updateCommandPreview() {
  const file = state.fileName || "data.csv";
  const lines = [
    cliProfileCommand(file, "json"),
    cliCleanCommand(file, state.options),
    cliCheckCommand(file, state.rules),
  ];
  if (!state.options.standardizeNulls || !state.options.fixRaggedRows) {
    lines.push("# The command-line tool always standardizes missing values and repairs ragged rows.");
  }
  $<HTMLTextAreaElement>("cli-command").value = lines.join("\n");
}

function speak(text: string) {
  if (!$<HTMLInputElement>("speak-replies").checked) return;
  if (!("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.rate = 1;
  window.speechSynthesis.speak(utterance);
}

function logCommand(heard: string, done: string) {
  state.lastHeard = heard;
  state.lastAction = done;
  const log = $("command-log");
  log.replaceChildren();
  const heardLine = document.createElement("p");
  heardLine.textContent = `Heard: ${heard || "(nothing)"}`;
  const doneLine = document.createElement("p");
  doneLine.textContent = `Done: ${done}`;
  log.append(heardLine, doneLine);
  speak(done);
}

async function runAction(action: CommandAction, heard: string) {
  if (action.type === "unknown") {
    logCommand(heard, "I did not understand that. Try “clean my file”, “what’s wrong with it”, or “help”.");
    return;
  }
  if (action.type === "help") {
    logCommand(heard, `You can say: ${COMMAND_HELP.join("; ")}.`);
    return;
  }
  if (action.type === "example") {
    await analyzeText(EXAMPLE_CSV, EXAMPLE_FILE_NAME, true);
    logCommand(heard, "Loaded the fictional messy example.");
    return;
  }
  if (action.type === "reset") {
    state.profile = null;
    $("results").hidden = true;
    setStatus("Cleared. Open another file when you are ready.");
    logCommand(heard, "Cleared the current file.");
    return;
  }
  if (action.type === "speak") {
    $<HTMLInputElement>("speak-replies").checked = action.on;
    logCommand(heard, action.on ? "Spoken replies are on." : "Spoken replies are off.");
    return;
  }
  if (action.type === "developer") {
    $("developer").scrollIntoView({ behavior: "smooth", block: "start" });
    logCommand(heard, "Showing the developer view.");
    return;
  }
  if (!state.profile && action.type !== "download") {
    logCommand(heard, "Open a CSV first, or try the messy example.");
    return;
  }
  if (action.type === "undo") {
    logCommand(heard, undo());
    return;
  }
  if (action.type === "download") {
    if (!state.cleanResult) await applyClean(true);
    downloadCleaned();
    logCommand(heard, "Downloaded the cleaned CSV.");
    return;
  }
  if (action.type === "show-command") {
    updateCommandPreview();
    $("developer").scrollIntoView({ behavior: "smooth", block: "start" });
    logCommand(heard, `The command is: ${cliCleanCommand(state.fileName || "data.csv", state.options)}`);
    return;
  }
  if (action.type === "clean") {
    await applyClean(true);
    logCommand(heard, "Cleaned the file with the current fix switches.");
    return;
  }
  if (action.type === "set-duplicates") {
    pushHistory();
    state.options = { ...readOptionsFromForm(), dropDuplicates: action.drop };
    writeOptionsToForm(state.options);
    if (action.clean) await applyClean(false);
    logCommand(heard, action.drop ? "Duplicate rows will be removed." : "Duplicate rows will be kept.");
    return;
  }
  if (action.type === "problems") {
    renderSummary();
    const text = plainSummary(state.profile!, state.delimiter, state.fileName).join(" ");
    logCommand(heard, text);
    return;
  }
  if (action.type === "most-missing") {
    logCommand(heard, mostMissingColumn(state.profile!));
    return;
  }
  if (action.type === "profile") {
    $("profile-title").scrollIntoView({ behavior: "smooth", block: "start" });
    logCommand(heard, `Profiled ${countLabel(state.profile!.row_count, "row", "rows")} and ${countLabel(state.profile!.column_count, "column", "columns")}.`);
    return;
  }
  if (action.type === "check") {
    pushHistory();
    const rules = readRulesFromForm();
    if (action.maxNullPct !== undefined) rules.maxNullPct = action.maxNullPct;
    if (action.noDuplicates) rules.noDuplicates = true;
    if (action.requireColumns) rules.requireColumns = action.requireColumns;
    if (action.minRows !== undefined) rules.minRows = action.minRows;
    writeRulesToForm(rules);
    const message = await runCheck();
    logCommand(heard, message || "Ran the quality check.");
  }
}

async function handleCommand(raw: string) {
  const interpreted = interpretCommand(raw);
  await runAction(interpreted.action, interpreted.heard || raw);
}

async function readFile(file: File) {
  setStatus(`Reading ${file.name}…`);
  const buffer = await file.arrayBuffer();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  try {
    const text = decoder.decode(buffer);
    await analyzeText(text, file.name, false);
  } catch {
    setStatus("This file is not valid UTF-8 text. Save it as UTF-8 CSV and try again.");
  }
}

type SpeechRec = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
};

function speechCtor(): (new () => SpeechRec) | null {
  const scope = window as Window & {
    SpeechRecognition?: new () => SpeechRec;
    webkitSpeechRecognition?: new () => SpeechRec;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

let recognition: SpeechRec | null = null;
let listening = false;

function setMic(active: boolean) {
  listening = active;
  const button = $<HTMLButtonElement>("mic-btn");
  button.setAttribute("aria-pressed", active ? "true" : "false");
  button.querySelector(".sr-only")!.textContent = active ? "Stop voice input" : "Start voice input";
}

function setupVoice() {
  const Ctor = speechCtor();
  const support = $("voice-support");
  if (!Ctor) {
    support.textContent = "This browser does not offer speech recognition. Type the request instead.";
    $<HTMLButtonElement>("mic-btn").disabled = true;
    return;
  }
  const idleVoice = "Voice input is available in this browser. If listening fails, type the same request.";
  support.textContent = idleVoice;
  $("mic-btn").addEventListener("click", () => {
    if (listening && recognition) {
      recognition.stop();
      setMic(false);
      support.textContent = idleVoice;
      return;
    }
    recognition = new Ctor();
    recognition.lang = navigator.language || "en-US";
    recognition.interimResults = false;
    recognition.continuous = false;
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript ?? "";
      $<HTMLInputElement>("command-input").value = transcript;
      void handleCommand(transcript);
    };
    recognition.onerror = (event) => {
      setMic(false);
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        $("voice-support").textContent = "Microphone permission was denied. Type the request instead.";
      } else if (event.error === "no-speech") {
        $("voice-support").textContent = "I did not hear anything. Try again, or type the request.";
      } else {
        $("voice-support").textContent = "Voice input failed. Type the request instead.";
      }
    };
    recognition.onend = () => {
      setMic(false);
      if (support.textContent === "Listening…") support.textContent = idleVoice;
    };
    try {
      recognition.start();
      setMic(true);
      $("voice-support").textContent = "Listening…";
    } catch {
      $("voice-support").textContent = "Could not start the microphone. Type the request instead.";
      setMic(false);
    }
  });
}

function bind() {
  const dropzone = $("dropzone");
  const fileInput = $<HTMLInputElement>("file-input");

  dropzone.addEventListener("dragover", (event) => {
    event.preventDefault();
    dropzone.classList.add("drag");
  });
  dropzone.addEventListener("dragleave", () => dropzone.classList.remove("drag"));
  dropzone.addEventListener("drop", (event) => {
    event.preventDefault();
    dropzone.classList.remove("drag");
    const file = event.dataTransfer?.files[0];
    if (file) void readFile(file);
  });
  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    if (file) void readFile(file);
  });
  $("example-btn").addEventListener("click", () => {
    void analyzeText(EXAMPLE_CSV, EXAMPLE_FILE_NAME, true);
  });
  $("paste-btn").addEventListener("click", () => {
    const text = $<HTMLTextAreaElement>("paste-input").value;
    void analyzeText(text, "pasted.csv", false);
  });
  $("delimiter").addEventListener("change", () => {
    if (state.text) void analyzeText(state.text, state.fileName, state.fileName === EXAMPLE_FILE_NAME);
  });
  $("clean-btn").addEventListener("click", () => void applyClean(true));
  $("download-btn").addEventListener("click", () => downloadCleaned());
  $("undo-btn").addEventListener("click", () => undo());
  $("check-btn").addEventListener("click", () => void runCheck());
  $("fix-prev").addEventListener("click", () => {
    state.fixPage = Math.max(0, state.fixPage - 1);
    renderFixes();
  });
  $("fix-next").addEventListener("click", () => {
    state.fixPage += 1;
    renderFixes();
  });

  for (const id of ["opt-headers", "opt-trim", "opt-nulls", "opt-ragged", "opt-empty", "opt-dupes", "opt-null-value"]) {
    $(id).addEventListener("change", () => {
      if (state.cleaned) void applyClean(true);
      else {
        state.options = readOptionsFromForm();
        updateCommandPreview();
      }
    });
  }

  $("command-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const input = $<HTMLInputElement>("command-input");
    void handleCommand(input.value);
  });

  $("copy-command").addEventListener("click", async () => {
    const text = $<HTMLTextAreaElement>("cli-command").value;
    try {
      await navigator.clipboard.writeText(text);
      setStatus("Copied the command.");
    } catch {
      $<HTMLTextAreaElement>("cli-command").select();
      setStatus("Select the command and copy it.");
    }
  });
  $("export-json").addEventListener("click", () => {
    if (!state.profile) return;
    downloadBlob(`${state.fileName || "report"}.json`, `${toJson(state.profile)}\n`, "application/json");
  });
  $("export-md").addEventListener("click", () => {
    if (!state.profile) return;
    downloadBlob(`${state.fileName || "report"}.md`, toMarkdown(state.profile, state.fileName), "text/markdown");
  });

  document.addEventListener("keydown", (event) => {
    const target = event.target as HTMLElement | null;
    const typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT");
    if (event.key === "/" && !typing) {
      event.preventDefault();
      $<HTMLInputElement>("command-input").focus();
    }
    if (typing) return;
    if (event.key === "c" || event.key === "C") void applyClean(true);
    if (event.key === "d" || event.key === "D") downloadCleaned();
    if (event.key === "u" || event.key === "U") undo();
    if (event.key === "k" || event.key === "K") void runCheck();
    if (event.key === "?") void handleCommand("help");
  });

  window.addEventListener("paste", (event) => {
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === "TEXTAREA" || target.tagName === "INPUT")) return;
    const text = event.clipboardData?.getData("text") ?? "";
    if (text.includes(",") || text.includes(";") || text.includes("\t") || text.includes("|")) {
      event.preventDefault();
      void analyzeText(text, "pasted.csv", false);
    }
  });

  setupVoice();
  updateCommandPreview();

  const testWindow = window as Window & {
    csvdoctorLoadText?: (text: string, name?: string) => Promise<void>;
    csvdoctorSimulateSpeech?: (text: string) => Promise<void>;
    csvdoctorSnapshot?: () => unknown;
  };
  testWindow.csvdoctorLoadText = (text, name = "loaded.csv") => analyzeText(text, name, false);
  testWindow.csvdoctorSimulateSpeech = (text) => handleCommand(text);
  testWindow.csvdoctorSnapshot = () => ({
    fileName: state.fileName,
    rows: state.rows.length,
    cleaned: state.cleaned,
    stats: state.cleanResult?.stats ?? null,
    header: state.cleanResult?.header ?? state.header,
    lastHeard: state.lastHeard,
    lastAction: state.lastAction,
  });
}

bind();
