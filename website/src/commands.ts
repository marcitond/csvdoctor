export type CommandAction =
  | { type: "help" }
  | { type: "undo" }
  | { type: "download" }
  | { type: "show-command" }
  | { type: "clean" }
  | { type: "set-duplicates"; drop: boolean; clean: boolean }
  | { type: "problems" }
  | { type: "most-missing" }
  | { type: "check"; maxNullPct?: number; noDuplicates?: boolean; requireColumns?: string[]; minRows?: number }
  | { type: "profile" }
  | { type: "example" }
  | { type: "reset" }
  | { type: "developer"; open: boolean }
  | { type: "speak"; on: boolean }
  | { type: "unknown"; heard: string };

export type InterpretedCommand = {
  heard: string;
  normalized: string;
  action: CommandAction;
  understood: boolean;
};

const NUMBER_WORDS: Record<string, string> = {
  zero: "0",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
  ten: "10",
  eleven: "11",
  twelve: "12",
  thirteen: "13",
  fourteen: "14",
  fifteen: "15",
  sixteen: "16",
  seventeen: "17",
  eighteen: "18",
  nineteen: "19",
  twenty: "20",
  thirty: "30",
  forty: "40",
  fifty: "50",
  sixty: "60",
  seventy: "70",
  eighty: "80",
  ninety: "90",
  hundred: "100",
};

export function normalizeCommand(raw: string): string {
  let text = raw.trim().toLowerCase();
  text = text.replace(/[’']/g, "");
  text = text.replace(/[%]/g, " percent ");
  text = text.replace(/[^a-z0-9.\s-]/g, " ");
  text = text.replace(/\s+/g, " ").trim();
  const words = text.split(" ").map((word) => NUMBER_WORDS[word] ?? word);
  return words.join(" ");
}

function firstNumber(text: string): number | null {
  const match = text.match(/-?\d+(?:\.\d+)?/);
  if (!match) return null;
  return Number(match[0]);
}

export function interpretCommand(raw: string): InterpretedCommand {
  const heard = raw.trim();
  const normalized = normalizeCommand(heard);
  const action = matchAction(normalized, heard);
  return { heard, normalized, action, understood: action.type !== "unknown" };
}

function matchAction(text: string, heard: string): CommandAction {
  if (!text) return { type: "unknown", heard };

  if (/^(help|what can i say|commands|show help)$/.test(text) || text === "what can you do") {
    return { type: "help" };
  }
  if (/^(undo|undo that|go back|revert)$/.test(text)) return { type: "undo" };
  if (/^(download|download it|download the file|download cleaned|save|save the file|export)$/.test(text) || text.includes("download")) {
    return { type: "download" };
  }
  if (text.includes("show me the command") || text.includes("show the command") || text === "show command" || text.includes("cli command") || text === "what is the command") {
    return { type: "show-command" };
  }
  if (text.includes("spoken repl") || text.includes("speak repl") || text === "speak on" || text === "talk back") {
    return { type: "speak", on: !text.includes("off") && !text.includes("stop") };
  }
  if (text.includes("developer") || text.includes("dev view")) {
    return { type: "developer", open: !text.includes("hide") && !text.includes("close") };
  }
  if (text.includes("example") || text.includes("sample file") || text.includes("messy example")) {
    return { type: "example" };
  }
  if (/^(reset|start over|clear|new file)$/.test(text)) return { type: "reset" };

  if (text.includes("most missing") || text.includes("most null") || text.includes("most empty") || (text.includes("which column") && (text.includes("missing") || text.includes("null")))) {
    return { type: "most-missing" };
  }
  if (
    text.includes("whats wrong") ||
    text.includes("what is wrong") ||
    text.includes("what s wrong") ||
    text.includes("problems") ||
    text.includes("summarize") ||
    text.includes("summary") ||
    text === "diagnose" ||
    text.includes("what is wrong with")
  ) {
    return { type: "problems" };
  }

  if (text.includes("keep duplicate")) return { type: "set-duplicates", drop: false, clean: false };
  if (text.includes("remove duplicate") || text.includes("drop duplicate") || text.includes("delete duplicate") || text === "dedupe" || text === "deduplicate") {
    return { type: "set-duplicates", drop: true, clean: true };
  }

  const nullFail = text.match(/(?:fail|check|reject).{0,40}null.{0,20}(?:over|above|more than|greater than)\s+(\d+(?:\.\d+)?)/)
    || text.match(/nulls?.{0,12}(?:over|above|more than)\s+(\d+(?:\.\d+)?)/)
    || text.match(/max(?:imum)? null(?:s| percent| pct)?\s+(\d+(?:\.\d+)?)/)
    || text.match(/null(?:s)? (?:percent|pct|percentage)?\s*(?:max|limit)?\s*(\d+(?:\.\d+)?)/);
  if ((text.includes("fail") || text.includes("check") || text.includes("null")) && (text.includes("percent") || text.includes("null")) && firstNumber(text) !== null && (text.includes("fail") || text.includes("over") || text.includes("max") || text.includes("above"))) {
    const value = firstNumber(text);
    if (value !== null) return { type: "check", maxNullPct: value };
  }
  if (nullFail?.[1]) return { type: "check", maxNullPct: Number(nullFail[1]) };

  if (text.includes("no duplicate") || text.includes("fail if duplicate") || text.includes("reject duplicate")) {
    return { type: "check", noDuplicates: true };
  }

  const requireMatch = heard.match(/require(?:\s+column)?\s+["']?([^"']+?)["']?$/i) || text.match(/require(?: column)? (.+)$/);
  if (requireMatch?.[1] && text.includes("require")) {
    const columns = requireMatch[1].split(/\s+and\s+|,\s*/).map((part) => part.trim()).filter(Boolean);
    return { type: "check", requireColumns: columns };
  }

  const minRows = text.match(/(?:at least|min(?:imum)?(?: rows)?|fewer than)\s+(\d+)\s+rows?/) || text.match(/min rows\s+(\d+)/);
  if (minRows?.[1] && (text.includes("row") || text.includes("fail") || text.includes("check"))) {
    return { type: "check", minRows: Number(minRows[1]) };
  }

  if (text === "check" || text.startsWith("check ") || text.includes("run check") || text.includes("validate")) {
    return { type: "check" };
  }
  if (text.includes("profile") || text === "show stats" || text.includes("column types")) {
    return { type: "profile" };
  }
  if (
    text.includes("clean") ||
    text === "fix it" ||
    text === "fix the file" ||
    text === "fix my file" ||
    text.includes("clean my file") ||
    text.includes("clean the file")
  ) {
    return { type: "clean" };
  }

  return { type: "unknown", heard };
}

export const COMMAND_HELP = [
  "clean my file",
  "remove duplicates",
  "what's wrong with it",
  "which column has the most missing values",
  "undo",
  "download",
  "fail if nulls are over five percent",
  "show me the command",
];
