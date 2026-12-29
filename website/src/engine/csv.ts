export type Table = { header: string[]; rows: string[][] };

export type Dialect = {
  delimiter: string;
  skipInitialSpace: boolean;
  quoteChar: string;
};

const DELIMITERS = [",", ";", "\t", "|"] as const;

function isWordChar(char: string): boolean {
  return /[\p{L}\p{N}_]/u.test(char);
}

function guessQuoteAndDelimiter(data: string, delimiters: readonly string[]): {
  quoteChar: string;
  delimiter: string | null;
  skipInitialSpace: boolean;
} {
  const patterns: Array<{ re: RegExp; hasDelim: boolean; hasSpace: boolean }> = [
    { re: /(?<delim>[^\w\n"'])(?<space> ?)(?<quote>["'])[\s\S]*?\k<quote>\k<delim>/gu, hasDelim: true, hasSpace: true },
    { re: /(?:^|\n)(?<quote>["'])[\s\S]*?\k<quote>(?<delim>[^\w\n"'])(?<space> ?)/gu, hasDelim: true, hasSpace: true },
    { re: /(?<delim>[^\w\n"'])(?<space> ?)(?<quote>["'])[\s\S]*?\k<quote>(?:$|\n)/gu, hasDelim: true, hasSpace: true },
    { re: /(?:^|\n)(?<quote>["'])[\s\S]*?\k<quote>(?:$|\n)/gu, hasDelim: false, hasSpace: false },
  ];

  // Python's \w is Unicode letters, digits, and underscore. The JS \w above is ASCII.
  // Rebuild with a Unicode-aware class so the port stays close to CPython.
  const unicodePatterns = patterns.map((pattern) => ({
    ...pattern,
    re: new RegExp(pattern.re.source.replaceAll("[^\\w\\n\"']", "[^\\p{L}\\p{N}_\\n\"']"), "gu"),
  }));

  let matches: RegExpExecArray[] = [];
  let chosen = unicodePatterns[0]!;
  for (const pattern of unicodePatterns) {
    const found: RegExpExecArray[] = [];
    pattern.re.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.re.exec(data))) {
      found.push(match);
      if (match[0].length === 0) pattern.re.lastIndex += 1;
    }
    if (found.length) {
      matches = found;
      chosen = pattern;
      break;
    }
  }

  if (!matches.length) return { quoteChar: "", delimiter: null, skipInitialSpace: false };

  const quotes = new Map<string, number>();
  const delims = new Map<string, number>();
  let spaces = 0;
  for (const match of matches) {
    const groups = match.groups ?? {};
    const quote = groups.quote ?? "";
    if (quote) quotes.set(quote, (quotes.get(quote) ?? 0) + 1);
    if (chosen.hasDelim) {
      const delim = groups.delim ?? "";
      if (delim && delimiters.includes(delim)) delims.set(delim, (delims.get(delim) ?? 0) + 1);
    }
    if (chosen.hasSpace && groups.space) spaces += 1;
  }

  let quoteChar = '"';
  let quoteBest = -1;
  for (const [key, count] of quotes) {
    if (count > quoteBest) {
      quoteBest = count;
      quoteChar = key;
    }
  }

  if (delims.size) {
    let delim = "";
    let best = -1;
    for (const [key, count] of delims) {
      if (count > best) {
        best = count;
        delim = key;
      }
    }
    const skipInitialSpace = (delims.get(delim) ?? 0) === spaces;
    if (delim === "\n") delim = "";
    return { quoteChar, delimiter: delim, skipInitialSpace };
  }

  return { quoteChar, delimiter: "", skipInitialSpace: false };
}

function guessDelimiter(data: string, delimiters: readonly string[]): { delimiter: string; skipInitialSpace: boolean } {
  const lines = data.split("\n").filter((line) => line.length > 0);
  const ascii: string[] = [];
  for (let code = 0; code < 127; code += 1) ascii.push(String.fromCharCode(code));

  const chunkLength = Math.min(10, lines.length);
  let iteration = 0;
  const charFrequency = new Map<string, Map<number, number>>();
  const modes = new Map<string, [number, number]>();
  let delims = new Map<string, [number, number]>();
  let start = 0;
  let end = chunkLength;

  while (start < lines.length) {
    iteration += 1;
    for (const line of lines.slice(start, end)) {
      for (const char of ascii) {
        const meta = charFrequency.get(char) ?? new Map<number, number>();
        const freq = line.split(char).length - 1;
        meta.set(freq, (meta.get(freq) ?? 0) + 1);
        charFrequency.set(char, meta);
      }
    }

    for (const [char, freqMap] of charFrequency) {
      const items = [...freqMap.entries()];
      if (items.length === 1 && items[0]?.[0] === 0) continue;
      if (items.length > 1) {
        let mode = items[0]!;
        for (const item of items) if (item[1] > mode[1]) mode = item;
        const others = items.filter((item) => item !== mode).reduce((sum, item) => sum + item[1], 0);
        modes.set(char, [mode[0], mode[1] - others]);
      } else if (items[0]) {
        modes.set(char, items[0]);
      }
    }

    const total = Math.min(chunkLength * iteration, lines.length);
    let consistency = 1;
    const threshold = 0.9;
    delims = new Map();
    while (delims.size === 0 && consistency >= threshold) {
      for (const [key, value] of modes) {
        if (value[0] > 0 && value[1] > 0 && value[1] / total >= consistency && delimiters.includes(key)) {
          delims.set(key, value);
        }
      }
      consistency -= 0.01;
    }

    if (delims.size === 1) {
      const delim = [...delims.keys()][0] ?? ",";
      const first = lines[0] ?? "";
      const skip = countChar(first, delim) === countPair(first, delim);
      return { delimiter: delim, skipInitialSpace: skip };
    }

    start = end;
    end += chunkLength;
  }

  if (delims.size === 0) return { delimiter: "", skipInitialSpace: false };

  if (delims.size > 1) {
    const preferred = [",", "\t", ";", " ", ":"];
    for (const candidate of preferred) {
      if (delims.has(candidate)) {
        const first = lines[0] ?? "";
        const skip = countChar(first, candidate) === countPair(first, candidate);
        return { delimiter: candidate, skipInitialSpace: skip };
      }
    }
  }

  const ranked = [...delims.entries()].map(([key, value]) => ({ key, value }));
  ranked.sort((a, b) => a.value[1] - b.value[1] || a.value[0] - b.value[0]);
  const delim = ranked[ranked.length - 1]?.key ?? ",";
  const first = lines[0] ?? "";
  return { delimiter: delim, skipInitialSpace: countChar(first, delim) === countPair(first, delim) };
}

function countChar(text: string, char: string): number {
  let count = 0;
  for (const current of text) if (current === char) count += 1;
  return count;
}

function countPair(text: string, delim: string): number {
  let count = 0;
  for (let i = 0; i < text.length - 1; i += 1) {
    if (text[i] === delim && text[i + 1] === " ") count += 1;
  }
  return count;
}

export function sniffDelimiter(sample: string): Dialect {
  try {
    const quoted = guessQuoteAndDelimiter(sample, DELIMITERS);
    let delimiter = quoted.delimiter;
    let skipInitialSpace = quoted.skipInitialSpace;
    if (!delimiter) {
      const guessed = guessDelimiter(sample, DELIMITERS);
      delimiter = guessed.delimiter;
      skipInitialSpace = guessed.skipInitialSpace;
    }
    if (!delimiter) throw new Error("Could not determine delimiter");
    return {
      delimiter,
      skipInitialSpace,
      quoteChar: quoted.quoteChar || '"',
    };
  } catch {
    return { delimiter: ",", skipInitialSpace: false, quoteChar: '"' };
  }
}

export function parseCsv(text: string, delimiter?: string | null): Table & { dialect: Dialect } {
  text = stripBom(text);
  if (!text.trim()) throw new Error("CSV input is empty");
  // csvdoctor's CLI keeps only the sniffed delimiter. It does not apply the
  // sniffer's skipinitialspace flag, so a space after a comma stays in the cell
  // until cleaning trims it.
  const dialect = delimiter
    ? { delimiter, skipInitialSpace: false, quoteChar: '"' }
    : { ...sniffDelimiter(text.slice(0, 65536)), skipInitialSpace: false };
  const rows = readRows(text, dialect);
  if (!rows.length) throw new Error("CSV input is empty");
  const header = rows[0] ?? [];
  return { header, rows: rows.slice(1), dialect };
}

export function readRows(text: string, dialect: Dialect): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let fieldStarted = false;
  let i = 0;
  const { delimiter, quoteChar, skipInitialSpace } = dialect;

  const endField = () => {
    row.push(field);
    field = "";
    fieldStarted = false;
  };

  const endRow = (blankLine: boolean) => {
    if (blankLine && row.length === 0 && !fieldStarted && field === "" && !inQuotes) {
      rows.push([]);
    } else {
      endField();
      rows.push(row);
    }
    row = [];
    field = "";
    fieldStarted = false;
    inQuotes = false;
  };

  while (i < text.length) {
    const char = text[i] ?? "";

    if (inQuotes) {
      if (char === quoteChar) {
        if (text[i + 1] === quoteChar) {
          field += quoteChar;
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      field += char;
      i += 1;
      continue;
    }

    if (!fieldStarted && skipInitialSpace && char === " ") {
      i += 1;
      continue;
    }

    if (!fieldStarted && char === quoteChar) {
      inQuotes = true;
      fieldStarted = true;
      i += 1;
      continue;
    }

    if (char === delimiter) {
      endField();
      i += 1;
      continue;
    }

    if (char === "\n" || char === "\r") {
      const blank = row.length === 0 && !fieldStarted && field === "";
      endRow(blank);
      if (char === "\r" && text[i + 1] === "\n") i += 2;
      else i += 1;
      continue;
    }

    // A quote that appears after the field has started is a literal character
    // in Python's default dialect, except that a closing quote ends quoted mode.
    field += char;
    fieldStarted = true;
    i += 1;
  }

  if (inQuotes || fieldStarted || field.length > 0 || row.length > 0) {
    endRow(false);
  }
  return rows;
}

function needsQuotes(field: string, delimiter: string): boolean {
  return field.includes(delimiter) || field.includes('"') || field.includes("\n") || field.includes("\r");
}

export function writeCsv(header: string[], rows: string[][], delimiter = ","): string {
  const lines = [header, ...rows].map((row) =>
    row
      .map((field) => {
        if (!needsQuotes(field, delimiter)) return field;
        return `"${field.replaceAll('"', '""')}"`;
      })
      .join(delimiter),
  );
  return lines.map((line) => `${line}\r\n`).join("");
}

export function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

export function delimiterLabel(delimiter: string): string {
  if (delimiter === "\t") return "tab";
  if (delimiter === ",") return "comma";
  if (delimiter === ";") return "semicolon";
  if (delimiter === "|") return "pipe";
  return delimiter;
}
