/** Helpers that follow CPython behavior the csvdoctor CLI depends on. */

export function pyRound(value: number, digits: number): number {
  if (!Number.isFinite(value)) return value;
  const factor = 10 ** digits;
  const scaled = value * factor;
  const sign = scaled < 0 ? -1 : 1;
  const abs = Math.abs(scaled);
  const floor = Math.floor(abs);
  const frac = abs - floor;
  let rounded: number;
  if (frac > 0.5 + 1e-12) rounded = floor + 1;
  else if (frac < 0.5 - 1e-12) rounded = floor;
  else rounded = floor % 2 === 0 ? floor : floor + 1;
  const result = (sign * rounded) / factor;
  return Object.is(result, -0) ? 0 : result;
}

export function formatG(value: number): string {
  if (!Number.isFinite(value)) return String(value);
  if (Object.is(value, -0) || value === 0) return "0";
  const abs = Math.abs(value);
  if (abs >= 1e6 || abs < 1e-4) {
    return value.toExponential().replace(/e\+?(-?)(\d+)/, (_, sign: string, digits: string) => {
      const exp = digits.padStart(2, "0");
      return `e${sign || "+"}${exp}`;
    });
  }
  let text = value.toPrecision(6);
  if (text.includes("e") || text.includes("E")) {
    return formatG(Number(text));
  }
  if (text.includes(".")) text = text.replace(/\.?0+$/, "");
  return text;
}

const INT_RE = /^[+-]?(?:[0-9]+(?:_[0-9]+)*)$/;

export function parsePyInt(raw: string): number | null {
  const text = raw.trim();
  if (!INT_RE.test(text)) return null;
  const normalized = text.replace(/_/g, "");
  const value = Number(normalized);
  if (!Number.isSafeInteger(value)) {
    // Fall back for values outside the safe integer range by rejecting,
    // matching the practical CSV case. Python would accept them.
    const asBig = normalized.replace(/^[+-]/, "");
    if (asBig.length > 15) return null;
  }
  return Number.parseInt(normalized, 10);
}

const FLOAT_RE = /^[+-]?(?:(?:[0-9]+(?:_[0-9]+)*(?:\.(?:[0-9]+(?:_[0-9]+)*)?)?|\.[0-9]+(?:_[0-9]+)*)(?:[eE][+-]?[0-9]+(?:_[0-9]+)*)?|inf(?:inity)?|nan)$/i;

export function parsePyFloat(raw: string): number | null {
  const text = raw.trim();
  if (!FLOAT_RE.test(text)) return null;
  const normalized = text.replace(/_/g, "");
  const value = Number(normalized);
  if (!Number.isFinite(value)) return null;
  return value;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function validDate(year: number, month: number, day: number, hour = 0, minute = 0, second = 0): boolean {
  if (year < 1 || year > 9999) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > daysInMonth(year, month)) return false;
  if (hour < 0 || hour > 23) return false;
  if (minute < 0 || minute > 59) return false;
  if (second < 0 || second > 59) return false;
  return true;
}

function matchDate(text: string, pattern: RegExp, order: Array<"y" | "m" | "d" | "H" | "M" | "S">): boolean {
  const match = pattern.exec(text);
  if (!match) return false;
  const parts: Record<string, number> = {};
  order.forEach((key, index) => {
    parts[key] = Number(match[index + 1]);
  });
  return validDate(parts.y ?? 1, parts.m ?? 1, parts.d ?? 1, parts.H ?? 0, parts.M ?? 0, parts.S ?? 0);
}

const DATE_PATTERNS: Array<[RegExp, Array<"y" | "m" | "d" | "H" | "M" | "S">]> = [
  [/^(\d{4})-(\d{1,2})-(\d{1,2})$/, ["y", "m", "d"]],
  [/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/, ["y", "m", "d"]],
  [/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, ["m", "d", "y"]],
  [/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/, ["d", "m", "y"]],
  [/^(\d{4})-(\d{1,2})-(\d{1,2})T(\d{1,2}):(\d{1,2}):(\d{1,2})$/, ["y", "m", "d", "H", "M", "S"]],
  [/^(\d{4})-(\d{1,2})-(\d{1,2}) (\d{1,2}):(\d{1,2}):(\d{1,2})$/, ["y", "m", "d", "H", "M", "S"]],
];

export function isPyDate(raw: string): boolean {
  const text = raw.trim();
  return DATE_PATTERNS.some(([pattern, order]) => matchDate(text, pattern, order));
}

export function pyMin(values: string[]): string {
  let best = values[0] ?? "";
  for (const value of values) if (value < best) best = value;
  return best;
}

export function pyMax(values: string[]): string {
  let best = values[0] ?? "";
  for (const value of values) if (value > best) best = value;
  return best;
}

export function fmean(values: number[]): number {
  let sum = 0;
  for (const value of values) sum += value;
  return sum / values.length;
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? 0;
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

export function sampleStdev(values: number[]): number {
  if (values.length < 2) return 0;
  const mean = fmean(values);
  let sum = 0;
  for (const value of values) {
    const delta = value - mean;
    sum += delta * delta;
  }
  return Math.sqrt(sum / (values.length - 1));
}

/** Inclusive quartiles, matching statistics.quantiles(..., n=4, method="inclusive"). */
export function inclusiveQuartiles(values: number[]): [number, number, number] {
  const data = [...values].sort((a, b) => a - b);
  const n = 4;
  const m = data.length - 1;
  const cuts: number[] = [];
  for (let i = 1; i < n; i += 1) {
    const product = i * m;
    const j = Math.floor(product / n);
    const delta = product % n;
    const left = data[j] ?? 0;
    const right = data[j + 1] ?? left;
    cuts.push((left * (n - delta) + right * delta) / n);
  }
  return [cuts[0] ?? 0, cuts[1] ?? 0, cuts[2] ?? 0];
}

class PyFloat {
  constructor(readonly value: number) {}
}

export function pyFloat(value: number): PyFloat {
  return new PyFloat(value);
}

function escapeJsonString(value: string): string {
  let out = '"';
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (char === '"') out += '\\"';
    else if (char === "\\") out += "\\\\";
    else if (char === "\b") out += "\\b";
    else if (char === "\f") out += "\\f";
    else if (char === "\n") out += "\\n";
    else if (char === "\r") out += "\\r";
    else if (char === "\t") out += "\\t";
    else if (code < 0x20 || code > 0x7e) {
      if (code > 0xffff) {
        const lead = Math.floor((code - 0x10000) / 0x400) + 0xd800;
        const trail = ((code - 0x10000) % 0x400) + 0xdc00;
        out += `\\u${lead.toString(16).padStart(4, "0")}\\u${trail.toString(16).padStart(4, "0")}`;
      } else {
        out += `\\u${code.toString(16).padStart(4, "0")}`;
      }
    } else out += char;
  }
  return `${out}"`;
}

function formatJsonFloat(value: number): string {
  if (!Number.isFinite(value)) return "null";
  if (Object.is(value, -0)) return "-0.0";
  if (Number.isInteger(value) && Math.abs(value) < 1e16) return `${value}.0`;
  const text = String(value);
  if (!text.includes(".") && !text.includes("e") && !text.includes("E")) return `${text}.0`;
  return text.replace("e+", "e+").replace(/e\+(\d)$/, "e+0$1").replace(/e-(\d)$/, "e-0$1");
}

export function pythonJsonDumps(value: unknown, indent = 2): string {
  const walk = (node: unknown, level: number): string => {
    const pad = " ".repeat(indent * level);
    const inner = " ".repeat(indent * (level + 1));
    if (node === null || node === undefined) return "null";
    if (node instanceof PyFloat) return formatJsonFloat(node.value);
    if (typeof node === "number") {
      if (!Number.isFinite(node)) return "null";
      if (Number.isInteger(node)) return String(node);
      return formatJsonFloat(node);
    }
    if (typeof node === "boolean") return node ? "true" : "false";
    if (typeof node === "string") return escapeJsonString(node);
    if (Array.isArray(node)) {
      if (node.length === 0) return "[]";
      const items = node.map((item) => `${inner}${walk(item, level + 1)}`);
      return `[\n${items.join(",\n")}\n${pad}]`;
    }
    if (typeof node === "object") {
      const entries = Object.entries(node as Record<string, unknown>);
      if (entries.length === 0) return "{}";
      const items = entries.map(([key, item]) => `${inner}${escapeJsonString(key)}: ${walk(item, level + 1)}`);
      return `{\n${items.join(",\n")}\n${pad}}`;
    }
    return escapeJsonString(String(node));
  };
  return walk(value, 0);
}
