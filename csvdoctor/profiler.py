"""Column type inference and statistical profiling."""

from __future__ import annotations

import math
import statistics
from collections import Counter
from dataclasses import asdict, dataclass, field
from datetime import datetime
from typing import Any, Sequence

NULL_TOKENS = frozenset({"", "na", "n/a", "null", "none", "nan", "-", "--", "?"})
BOOL_TOKENS = frozenset({"true", "false", "yes", "no", "t", "f", "y", "n"})
DATE_FORMATS = (
    "%Y-%m-%d",
    "%Y/%m/%d",
    "%m/%d/%Y",
    "%d.%m.%Y",
    "%Y-%m-%dT%H:%M:%S",
    "%Y-%m-%d %H:%M:%S",
)


def is_null(value: str) -> bool:
    """Return True when a cell is empty or a common null token (NA, null, -, ...)."""
    return value.strip().lower() in NULL_TOKENS


def _to_int(value: str) -> int | None:
    try:
        return int(value.strip())
    except ValueError:
        return None


def _to_float(value: str) -> float | None:
    try:
        number = float(value.strip())
    except ValueError:
        return None
    return number if math.isfinite(number) else None


def _is_date(value: str) -> bool:
    text = value.strip()
    for fmt in DATE_FORMATS:
        try:
            datetime.strptime(text, fmt)
            return True
        except ValueError:
            continue
    return False


def infer_type(values: Sequence[str]) -> str:
    """Infer a column type: empty, boolean, integer, float, date, or string."""
    present = [v for v in values if not is_null(v)]
    if not present:
        return "empty"
    if all(v.strip().lower() in BOOL_TOKENS for v in present):
        return "boolean"
    if all(_to_int(v) is not None for v in present):
        return "integer"
    if all(_to_float(v) is not None for v in present):
        return "float"
    if all(_is_date(v) for v in present):
        return "date"
    return "string"


@dataclass
class ColumnProfile:
    name: str
    inferred_type: str
    count: int
    null_count: int
    null_pct: float
    unique_count: int
    min_length: int
    max_length: int
    top_values: list[tuple[str, int]] = field(default_factory=list)
    min: float | str | None = None
    max: float | str | None = None
    mean: float | None = None
    median: float | None = None
    stdev: float | None = None
    outliers: int = 0


@dataclass
class DatasetProfile:
    row_count: int
    column_count: int
    duplicate_rows: int
    ragged_rows: int
    columns: list[ColumnProfile]

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    def column(self, name: str) -> ColumnProfile:
        for col in self.columns:
            if col.name == name:
                return col
        raise KeyError(name)


def count_iqr_outliers(numbers: Sequence[float]) -> int:
    """Count values outside the 1.5 * IQR fences (Tukey's rule)."""
    if len(numbers) < 4:
        return 0
    q1, _, q3 = statistics.quantiles(numbers, n=4, method="inclusive")
    iqr = q3 - q1
    low, high = q1 - 1.5 * iqr, q3 + 1.5 * iqr
    return sum(1 for n in numbers if n < low or n > high)


def profile_column(name: str, values: Sequence[str], top: int = 5) -> ColumnProfile:
    """Profile a single column of raw string values."""
    count = len(values)
    present = [v.strip() for v in values if not is_null(v)]
    nulls = count - len(present)
    kind = infer_type(values)
    lengths = [len(v) for v in present]
    profile = ColumnProfile(
        name=name,
        inferred_type=kind,
        count=count,
        null_count=nulls,
        null_pct=round(100.0 * nulls / count, 2) if count else 0.0,
        unique_count=len(set(present)),
        min_length=min(lengths, default=0),
        max_length=max(lengths, default=0),
        top_values=Counter(present).most_common(top),
    )
    if kind in ("integer", "float"):
        numbers = [float(v) for v in present]
        profile.min = min(numbers)
        profile.max = max(numbers)
        profile.mean = round(statistics.fmean(numbers), 4)
        profile.median = round(statistics.median(numbers), 4)
        profile.stdev = round(statistics.stdev(numbers), 4) if len(numbers) > 1 else 0.0
        profile.outliers = count_iqr_outliers(numbers)
    elif kind in ("date", "string") and present:
        profile.min = min(present)
        profile.max = max(present)
    return profile


def profile_rows(header: Sequence[str], rows: Sequence[Sequence[str]], top: int = 5) -> DatasetProfile:
    """Profile a table. Short rows are padded and long rows truncated (and counted as ragged)."""
    width = len(header)
    ragged = 0
    fixed: list[list[str]] = []
    for row in rows:
        if len(row) != width:
            ragged += 1
        fixed.append((list(row) + [""] * width)[:width])
    seen: set[tuple[str, ...]] = set()
    duplicates = 0
    for row in fixed:
        key = tuple(row)
        if key in seen:
            duplicates += 1
        seen.add(key)
    columns = [profile_column(name, [r[i] for r in fixed], top) for i, name in enumerate(header)]
    return DatasetProfile(
        row_count=len(fixed),
        column_count=width,
        duplicate_rows=duplicates,
        ragged_rows=ragged,
        columns=columns,
    )
