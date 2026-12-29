# csvdoctor

**Use it in your browser:** [marcitond.github.io/csvdoctor](https://marcitond.github.io/csvdoctor/)

[![CI](https://github.com/marcitond/csvdoctor/actions/workflows/ci.yml/badge.svg)](https://github.com/marcitond/csvdoctor/actions/workflows/ci.yml)
![Python](https://img.shields.io/badge/python-3.10%2B-blue)
![Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)
![License: MIT](https://img.shields.io/badge/license-MIT-green)

**Profile, clean, and validate CSV files in one command. Pure Python, zero dependencies, no API keys.**

Messy CSVs break dashboards, ML pipelines, and imports. `csvdoctor` tells you what's inside a file
(types, nulls, duplicates, outliers), writes a cleaned copy, and can gate your CI pipeline on data-quality rules.

## Features

- **Profile**: inferred column types (integer, float, boolean, date, string), null %, unique counts,
  min / max / mean / median / std-dev, IQR outlier counts, and top values, as Markdown or JSON.
- **Clean**: snake_case and de-duplicate headers, trim whitespace, standardize null tokens
  (`NA`, `null`, `None`, `-`, ...), fix ragged rows, drop empty and duplicate rows, with a summary of every change.
- **Check**: exit code `1` when rules fail (`--max-null-pct`, `--no-duplicates`, `--require`, `--min-rows`), so it drops into CI/CD or Airflow.
- Auto-detects `,` `;` `\t` `|` delimiters, handles UTF-8 BOMs and quoted multi-line fields.
- Fully typed library API (`py.typed`), 100% test coverage on core modules, CI on Python 3.10–3.13.

## Install

```bash
git clone https://github.com/marcitond/csvdoctor.git
cd csvdoctor
pip install -e .
```

## Usage

Given `sales.csv`:

```csv
Customer ID,City,Amount
1,NYC,10
2, LA ,NA
2, LA ,NA
3,,1000
```

### Profile

```bash
csvdoctor profile sales.csv            # Markdown report
csvdoctor profile sales.csv --format json -o report.json
```

```text
# sales.csv

- Rows: **4**
- Columns: **3**
- Duplicate rows: **1**
- Ragged rows: **0**

| Column | Type | Nulls | Null % | Unique | Min | Max | Mean | Outliers | Top value |
|---|---|---:|---:|---:|---|---|---:|---:|---|
| Customer ID | integer | 0 | 0 | 3 | 1 | 3 | 2 | 0 | 2 (2) |
| City | string | 1 | 25 | 2 | LA | NYC |  | 0 | LA (2) |
| Amount | integer | 2 | 50 | 2 | 10 | 1000 | 505 | 0 | 10 (1) |
```

### Clean

```bash
csvdoctor clean sales.csv -o sales_clean.csv
# Wrote 3 rows to sales_clean.csv (cells_trimmed=2, nulls_standardized=2, empty_rows_dropped=0, duplicate_rows_dropped=1, ragged_rows_fixed=0)
```

```csv
customer_id,city,amount
1,NYC,10
2,LA,
3,,1000
```

Opt out of any step with `--keep-headers`, `--keep-duplicates`, `--keep-empty-rows`, `--no-trim`, or set `--null-value N/A`.

### Check (data-quality gate)

```bash
csvdoctor check sales.csv --max-null-pct 10 --no-duplicates --require Email
# FAIL: missing required column 'Email'
# FAIL: column 'Amount' is 50% null (max 10%)
# FAIL: 1 duplicate row(s) found
echo $?   # 1
```

## Library API

```python
from csvdoctor import read_csv, profile_rows, clean_rows, CleanOptions

header, rows = read_csv("sales.csv")
profile = profile_rows(header, rows)
print(profile.column("Amount").null_pct)  # 50.0

result = clean_rows(header, rows, CleanOptions(null_value="N/A"))
print(result.header, result.stats)
```

## Development

```bash
pip install -e ".[dev]"
pytest --cov=csvdoctor
```

## Project layout

```text
csvdoctor/
  io.py        # CSV reading/writing, delimiter sniffing
  profiler.py  # type inference, statistics, outliers
  cleaner.py   # header normalization and cleaning transforms
  report.py    # Markdown / JSON rendering
  cli.py       # profile | clean | check commands
tests/         # pytest suite
```

## License

MIT © 2026 Marc Itond
