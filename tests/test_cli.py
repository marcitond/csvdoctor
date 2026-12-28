import json
import subprocess
import sys

import pytest

from csvdoctor.cli import main
from csvdoctor.io import parse_csv, read_csv, sniff_delimiter

SAMPLE = "Customer ID,City,Amount\n1,NYC,10\n2, LA ,NA\n2, LA ,NA\n3,,1000\n"


@pytest.fixture
def sample(tmp_path):
    path = tmp_path / "sales.csv"
    path.write_text(SAMPLE, encoding="utf-8")
    return path


def test_sniff_delimiter():
    assert sniff_delimiter("a;b;c\n1;2;3\n") == ";"
    assert sniff_delimiter("single") == ","


def test_parse_csv_quoted_multiline_and_empty():
    header, rows = parse_csv('a,b\n"line1\nline2",2\n')
    assert header == ["a", "b"]
    assert rows == [["line1\nline2", "2"]]
    with pytest.raises(ValueError):
        parse_csv("   ")


def test_read_csv_strips_bom(tmp_path):
    path = tmp_path / "bom.csv"
    path.write_bytes("\ufeffx,y\n1,2\n".encode("utf-8"))
    header, _ = read_csv(path)
    assert header == ["x", "y"]


def test_profile_markdown(sample, capsys):
    assert main(["profile", str(sample)]) == 0
    out = capsys.readouterr().out
    assert "# sales.csv" in out
    assert "| Amount | integer |" in out
    assert "Duplicate rows: **1**" in out


def test_profile_json_to_file(sample, tmp_path):
    out = tmp_path / "report.json"
    assert main(["profile", str(sample), "--format", "json", "-o", str(out)]) == 0
    data = json.loads(out.read_text())
    assert data["row_count"] == 4
    assert [c["name"] for c in data["columns"]] == ["Customer ID", "City", "Amount"]


def test_clean_writes_file(sample, tmp_path, capsys):
    out = tmp_path / "clean.csv"
    assert main(["clean", str(sample), "-o", str(out)]) == 0
    assert out.read_text().splitlines() == [
        "customer_id,city,amount",
        "1,NYC,10",
        "2,LA,",
        "3,,1000",
    ]
    assert "duplicate_rows_dropped=1" in capsys.readouterr().err


def test_clean_keep_flags(sample, tmp_path):
    out = tmp_path / "clean.csv"
    args = ["clean", str(sample), "-o", str(out), "--keep-headers", "--keep-duplicates", "--null-value", "N/A"]
    assert main(args) == 0
    lines = out.read_text().splitlines()
    assert lines[0] == "Customer ID,City,Amount"
    assert lines.count("2,LA,N/A") == 2


def test_check_passes(sample, capsys):
    assert main(["check", str(sample), "--require", "City", "--min-rows", "2"]) == 0
    assert capsys.readouterr().out.startswith("OK:")


def test_check_fails(sample, capsys):
    code = main(["check", str(sample), "--max-null-pct", "10", "--no-duplicates", "--require", "Email", "--min-rows", "99"])
    out = capsys.readouterr().out
    assert code == 1
    assert "missing required column 'Email'" in out
    assert "column 'Amount' is 50% null" in out
    assert "1 duplicate row(s) found" in out
    assert "expected at least 99" in out


def test_missing_file_returns_2(tmp_path, capsys):
    assert main(["profile", str(tmp_path / "nope.csv")]) == 2
    assert "error" in capsys.readouterr().err


def test_forced_delimiter(tmp_path, capsys):
    path = tmp_path / "pipe.csv"
    path.write_text("a|b\n1|2\n", encoding="utf-8")
    assert main(["--delimiter", "|", "profile", str(path), "--format", "json"]) == 0
    assert json.loads(capsys.readouterr().out)["column_count"] == 2


def test_module_entrypoint(sample):
    proc = subprocess.run([sys.executable, "-m", "csvdoctor", "check", str(sample)], capture_output=True, text=True)
    assert proc.returncode == 0
    assert "passed all checks" in proc.stdout
