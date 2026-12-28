"""csvdoctor: fast, zero-dependency CSV profiling, cleaning, and data-quality checks."""

from csvdoctor.cleaner import CleanOptions, CleanResult, clean_rows, normalize_headers
from csvdoctor.io import read_csv, write_csv
from csvdoctor.profiler import ColumnProfile, DatasetProfile, infer_type, profile_rows

__all__ = [
    "CleanOptions",
    "CleanResult",
    "ColumnProfile",
    "DatasetProfile",
    "clean_rows",
    "infer_type",
    "normalize_headers",
    "profile_rows",
    "read_csv",
    "write_csv",
]
__version__ = "0.1.0"
