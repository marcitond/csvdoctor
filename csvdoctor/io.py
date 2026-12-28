"""Reading and writing CSV files with delimiter sniffing."""

from __future__ import annotations

import csv
import io
from pathlib import Path

Table = tuple[list[str], list[list[str]]]


def sniff_delimiter(sample: str) -> str:
    """Guess the delimiter of a CSV sample, falling back to a comma."""
    try:
        return csv.Sniffer().sniff(sample, delimiters=",;\t|").delimiter
    except csv.Error:
        return ","


def parse_csv(text: str, delimiter: str | None = None) -> Table:
    """Parse CSV text into a header and a list of rows."""
    if not text.strip():
        raise ValueError("CSV input is empty")
    delim = delimiter or sniff_delimiter(text[:65536])
    reader = csv.reader(io.StringIO(text, newline=""), delimiter=delim)
    rows = list(reader)
    header, body = rows[0], rows[1:]
    return header, body


def read_csv(path: str | Path, delimiter: str | None = None, encoding: str = "utf-8-sig") -> Table:
    """Read a CSV file from disk. A UTF-8 BOM is stripped automatically."""
    text = Path(path).read_text(encoding=encoding)
    return parse_csv(text, delimiter)


def write_csv(path: str | Path, header: list[str], rows: list[list[str]], delimiter: str = ",") -> None:
    """Write a header and rows to a CSV file."""
    with Path(path).open("w", newline="", encoding="utf-8") as fh:
        writer = csv.writer(fh, delimiter=delimiter)
        writer.writerow(header)
        writer.writerows(rows)
