import pytest

from csvdoctor.profiler import count_iqr_outliers, infer_type, is_null, profile_column, profile_rows


@pytest.mark.parametrize("value", ["", "  ", "NA", "n/a", "NULL", "None", "nan", "-", "?"])
def test_is_null_tokens(value):
    assert is_null(value)


@pytest.mark.parametrize("value", ["0", "no", "abc", "0.0"])
def test_is_not_null(value):
    assert not is_null(value)


@pytest.mark.parametrize(
    "values, expected",
    [
        (["1", "2", "-3"], "integer"),
        (["1", "2.5", ""], "float"),
        (["yes", "No", "TRUE"], "boolean"),
        (["2026-01-02", "2025-12-31"], "date"),
        (["01/02/2026", "NA"], "date"),
        (["a", "1"], "string"),
        (["", "NA"], "empty"),
        (["inf", "1"], "string"),
    ],
)
def test_infer_type(values, expected):
    assert infer_type(values) == expected


def test_numeric_column_stats():
    col = profile_column("price", ["10", "20", "30", "", "40"])
    assert col.inferred_type == "integer"
    assert col.null_count == 1
    assert col.null_pct == 20.0
    assert col.min == 10 and col.max == 40
    assert col.mean == 25 and col.median == 25
    assert col.stdev == pytest.approx(12.9099, abs=1e-4)
    assert col.unique_count == 4


def test_string_column_stats_and_top_values():
    col = profile_column("city", ["NYC", "LA", "NYC", " NYC "], top=1)
    assert col.inferred_type == "string"
    assert col.top_values == [("NYC", 3)]
    assert col.min == "LA" and col.max == "NYC"
    assert col.min_length == 2 and col.max_length == 3
    assert col.mean is None


def test_single_value_numeric_has_zero_stdev():
    assert profile_column("x", ["5"]).stdev == 0.0


def test_iqr_outliers():
    assert count_iqr_outliers([1, 2, 3, 4, 5, 6, 100]) == 1
    assert count_iqr_outliers([1, 2, 3]) == 0


def test_profile_rows_duplicates_and_ragged():
    header = ["id", "name"]
    rows = [["1", "a"], ["1", "a"], ["2"], ["3", "c", "extra"]]
    prof = profile_rows(header, rows)
    assert prof.row_count == 4
    assert prof.column_count == 2
    assert prof.duplicate_rows == 1
    assert prof.ragged_rows == 2
    assert prof.column("name").null_count == 1
    with pytest.raises(KeyError):
        prof.column("missing")


def test_profile_to_dict_is_serializable():
    prof = profile_rows(["a"], [["1"]])
    data = prof.to_dict()
    assert data["columns"][0]["name"] == "a"
