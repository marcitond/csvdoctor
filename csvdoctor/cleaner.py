"""Safe, opt-out cleaning transforms for tabular data."""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field
from typing import Sequence

from csvdoctor.profiler import is_null


def to_snake_case(name: str) -> str:
    """Convert a header like ' Total Sales ($) ' or 'customerID' to 'total_sales' / 'customer_id'."""
    text = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    text = re.sub(r"([a-z0-9])([A-Z])", r"\1_\2", text.strip())
    text = re.sub(r"[^0-9a-zA-Z]+", "_", text).strip("_").lower()
    if text and text[0].isdigit():
        text = f"col_{text}"
    return text or "column"


def normalize_headers(header: Sequence[str]) -> list[str]:
    """Snake-case every header and de-duplicate collisions (id, id -> id, id_2)."""
    result: list[str] = []
    used: set[str] = set()
    for raw in header:
        base = to_snake_case(raw)
        name, n = base, 2
        while name in used:
            name = f"{base}_{n}"
            n += 1
        used.add(name)
        result.append(name)
    return result


@dataclass
class CleanOptions:
    trim_whitespace: bool = True
    normalize_headers: bool = True
    standardize_nulls: bool = True
    null_value: str = ""
    drop_empty_rows: bool = True
    drop_duplicates: bool = True
    fix_ragged_rows: bool = True


@dataclass
class CleanResult:
    header: list[str]
    rows: list[list[str]]
    stats: dict[str, int] = field(default_factory=dict)


def clean_rows(header: Sequence[str], rows: Sequence[Sequence[str]], options: CleanOptions | None = None) -> CleanResult:
    """Apply cleaning transforms and report how many cells/rows each one changed."""
    opts = options or CleanOptions()
    stats = {
        "cells_trimmed": 0,
        "nulls_standardized": 0,
        "empty_rows_dropped": 0,
        "duplicate_rows_dropped": 0,
        "ragged_rows_fixed": 0,
    }
    new_header = normalize_headers(header) if opts.normalize_headers else [h.strip() for h in header]
    width = len(new_header)
    seen: set[tuple[str, ...]] = set()
    out: list[list[str]] = []
    for raw in rows:
        row = list(raw)
        if opts.fix_ragged_rows and len(row) != width:
            stats["ragged_rows_fixed"] += 1
            row = (row + [""] * width)[:width]
        cells: list[str] = []
        for cell in row:
            value = cell
            if opts.trim_whitespace and value != value.strip():
                value = value.strip()
                stats["cells_trimmed"] += 1
            if opts.standardize_nulls and is_null(value) and value != opts.null_value:
                value = opts.null_value
                stats["nulls_standardized"] += 1
            cells.append(value)
        if opts.drop_empty_rows and all(is_null(c) for c in cells):
            stats["empty_rows_dropped"] += 1
            continue
        if opts.drop_duplicates:
            key = tuple(cells)
            if key in seen:
                stats["duplicate_rows_dropped"] += 1
                continue
            seen.add(key)
        out.append(cells)
    return CleanResult(header=new_header, rows=out, stats=stats)
