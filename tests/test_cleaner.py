import pytest

from csvdoctor.cleaner import CleanOptions, clean_rows, normalize_headers, to_snake_case


@pytest.mark.parametrize(
    "raw, expected",
    [
        (" Total Sales ($) ", "total_sales"),
        ("customerID", "customer_id"),
        ("First-Name", "first_name"),
        ("Café Owner", "cafe_owner"),
        ("2024 revenue", "col_2024_revenue"),
        ("$$$", "column"),
    ],
)
def test_to_snake_case(raw, expected):
    assert to_snake_case(raw) == expected


def test_normalize_headers_dedupes():
    assert normalize_headers(["ID", "id", "Id "]) == ["id", "id_2", "id_3"]


def test_clean_rows_defaults():
    header = ["Name ", "Age"]
    rows = [
        [" Ann ", "30"],
        ["Ann", "30"],
        ["", "NA"],
        ["Bob", "null"],
        ["Cy"],
    ]
    result = clean_rows(header, rows)
    assert result.header == ["name", "age"]
    assert result.rows == [["Ann", "30"], ["Bob", ""], ["Cy", ""]]
    assert result.stats == {
        "cells_trimmed": 1,
        "nulls_standardized": 2,
        "empty_rows_dropped": 1,
        "duplicate_rows_dropped": 1,
        "ragged_rows_fixed": 1,
    }


def test_clean_rows_options_disabled():
    opts = CleanOptions(
        trim_whitespace=False,
        normalize_headers=False,
        standardize_nulls=False,
        drop_empty_rows=False,
        drop_duplicates=False,
        fix_ragged_rows=False,
    )
    rows = [[" a ", "NA"], [" a ", "NA"], ["", ""]]
    result = clean_rows([" Col A ", "B"], rows, opts)
    assert result.header == ["Col A", "B"]
    assert result.rows == rows
    assert sum(result.stats.values()) == 0


def test_custom_null_value():
    result = clean_rows(["a", "b"], [["NA", "x"], ["y", "z"]], CleanOptions(null_value="NULL"))
    assert result.rows == [["NULL", "x"], ["y", "z"]]
