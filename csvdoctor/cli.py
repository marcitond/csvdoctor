"""Command-line interface: profile, clean, and check CSV files."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import Sequence

from csvdoctor import __version__
from csvdoctor.cleaner import CleanOptions, clean_rows
from csvdoctor.io import read_csv, write_csv
from csvdoctor.profiler import profile_rows
from csvdoctor.report import to_json, to_markdown


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="csvdoctor", description="Profile, clean, and validate CSV files.")
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    parser.add_argument("--delimiter", help="Force a delimiter instead of auto-detecting it.")
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("profile", help="Show column types, nulls, stats, and outliers.")
    p.add_argument("file")
    p.add_argument("--format", choices=["md", "json"], default="md")
    p.add_argument("-o", "--output", help="Write the report to a file instead of stdout.")
    p.add_argument("--top", type=int, default=5, help="Number of most common values to keep per column.")

    c = sub.add_parser("clean", help="Write a cleaned copy of the CSV.")
    c.add_argument("file")
    c.add_argument("-o", "--output", required=True)
    c.add_argument("--keep-headers", action="store_true", help="Do not snake_case headers.")
    c.add_argument("--keep-duplicates", action="store_true")
    c.add_argument("--keep-empty-rows", action="store_true")
    c.add_argument("--no-trim", action="store_true")
    c.add_argument("--null-value", default="", help="Replacement for NA/null/none tokens (default: empty).")

    k = sub.add_parser("check", help="Fail (exit 1) when data-quality rules are broken. Great for CI.")
    k.add_argument("file")
    k.add_argument("--max-null-pct", type=float, help="Maximum null %% allowed in any column.")
    k.add_argument("--no-duplicates", action="store_true", help="Fail if any duplicate rows exist.")
    k.add_argument("--require", nargs="+", default=[], metavar="COLUMN", help="Columns that must exist.")
    k.add_argument("--min-rows", type=int, help="Minimum number of data rows.")
    return parser


def _emit(text: str, output: str | None) -> None:
    if output:
        Path(output).write_text(text, encoding="utf-8")
    else:
        sys.stdout.write(text)


def main(argv: Sequence[str] | None = None) -> int:
    args = _build_parser().parse_args(argv)
    try:
        header, rows = read_csv(args.file, delimiter=args.delimiter)
    except (OSError, ValueError, UnicodeDecodeError) as exc:
        print(f"csvdoctor: error: {exc}", file=sys.stderr)
        return 2

    if args.command == "profile":
        profile = profile_rows(header, rows, top=args.top)
        text = to_json(profile) + "\n" if args.format == "json" else to_markdown(profile, Path(args.file).name)
        _emit(text, args.output)
        return 0

    if args.command == "clean":
        options = CleanOptions(
            trim_whitespace=not args.no_trim,
            normalize_headers=not args.keep_headers,
            null_value=args.null_value,
            drop_empty_rows=not args.keep_empty_rows,
            drop_duplicates=not args.keep_duplicates,
        )
        result = clean_rows(header, rows, options)
        write_csv(args.output, result.header, result.rows)
        summary = ", ".join(f"{k}={v}" for k, v in result.stats.items())
        print(f"Wrote {len(result.rows)} rows to {args.output} ({summary})", file=sys.stderr)
        return 0

    profile = profile_rows(header, rows)
    failures: list[str] = []
    names = {c.name for c in profile.columns}
    failures += [f"missing required column '{col}'" for col in args.require if col not in names]
    if args.max_null_pct is not None:
        failures += [
            f"column '{c.name}' is {c.null_pct:g}% null (max {args.max_null_pct:g}%)"
            for c in profile.columns
            if c.null_pct > args.max_null_pct
        ]
    if args.no_duplicates and profile.duplicate_rows:
        failures.append(f"{profile.duplicate_rows} duplicate row(s) found")
    if args.min_rows is not None and profile.row_count < args.min_rows:
        failures.append(f"only {profile.row_count} row(s), expected at least {args.min_rows}")
    for message in failures:
        print(f"FAIL: {message}")
    if failures:
        return 1
    print(f"OK: {args.file} passed all checks ({profile.row_count} rows, {profile.column_count} columns)")
    return 0
