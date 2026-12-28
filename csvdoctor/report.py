"""Render profiles as Markdown or JSON."""

from __future__ import annotations

import json

from csvdoctor.profiler import DatasetProfile


def _fmt(value: object) -> str:
    if value is None:
        return ""
    if isinstance(value, float):
        return f"{value:g}"
    return str(value).replace("|", "\\|")


def to_json(profile: DatasetProfile, indent: int = 2) -> str:
    return json.dumps(profile.to_dict(), indent=indent, default=str)


def to_markdown(profile: DatasetProfile, title: str = "CSV profile") -> str:
    lines = [
        f"# {title}",
        "",
        f"- Rows: **{profile.row_count}**",
        f"- Columns: **{profile.column_count}**",
        f"- Duplicate rows: **{profile.duplicate_rows}**",
        f"- Ragged rows: **{profile.ragged_rows}**",
        "",
        "| Column | Type | Nulls | Null % | Unique | Min | Max | Mean | Outliers | Top value |",
        "|---|---|---:|---:|---:|---|---|---:|---:|---|",
    ]
    for c in profile.columns:
        top = f"{_fmt(c.top_values[0][0])} ({c.top_values[0][1]})" if c.top_values else ""
        lines.append(
            f"| {_fmt(c.name)} | {c.inferred_type} | {c.null_count} | {c.null_pct:g} | {c.unique_count} "
            f"| {_fmt(c.min)} | {_fmt(c.max)} | {_fmt(c.mean)} | {c.outliers} | {top} |"
        )
    return "\n".join(lines) + "\n"
