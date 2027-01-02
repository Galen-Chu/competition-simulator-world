#!/usr/bin/env python3
"""Fetch the monthly Geopolitical Risk (GPR) index behind the news-pressure benchmark.

Source: Caldara, Dario and Matteo Iacoviello (2022), "Measuring Geopolitical Risk",
American Economic Review 112(4), 1194-1225. Data from https://www.matteoiacoviello.com/gpr.htm,
published under a Creative Commons BY license.

The US-Japan scenario is left out: the index measures war risk, not trade friction.
Reading the official .xls file needs one extra package: pip install xlrd

Usage:
  python3 scripts/fetch_tension.py && npm run build:web
"""

from __future__ import annotations

import json
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fetch_benchmark import USER_AGENT

URL = "https://www.matteoiacoviello.com/gpr_files/data_gpr_export.xls"
OUT_DIR = Path("data/benchmarks")
# The recent index (10 newspapers) starts in 1985, the historical one (3 newspapers) in 1900.
SERIES = {
    "us_cn_2022_2026": ("GPRC_CHN", "GPR 中國指數", "2022-01", "2030-12"),
    "cold_war_1947_1991": ("GPRHC_RUS", "GPR 俄羅斯（蘇聯）歷史指數", "1946-09", "1992-12"),
}


def extract(rows: list[list[Any]], series: str, first: str, last: str) -> dict[str, float]:
    """Rows are the sheet as-is: a header, then one row per month from January 1900."""
    col = rows[0].index(series)
    out: dict[str, float] = {}
    for i, row in enumerate(rows[1:]):
        month = f"{1900 + i // 12}-{i % 12 + 1:02d}"
        if first <= month <= last and isinstance(row[col], float):
            out[month] = round(row[col], 4)
    if first not in out:
        raise ValueError(f"{series}: no value for {first}")
    return out


def check_dates(serials: list[Any]) -> None:
    """Excel day numbers must match one row per month since January 1900."""
    for i, serial in enumerate(serials[12:], start=12):
        expected = (datetime(1900 + i // 12, i % 12 + 1, 1) - datetime(1899, 12, 30)).days
        if int(serial) != expected:
            raise ValueError(f"unexpected date in row {i + 2}: {serial}")


def main() -> int:
    try:
        import xlrd
    except ImportError:
        print("[ERROR] Reading the GPR file needs xlrd: pip install xlrd", file=sys.stderr)
        return 1
    try:
        req = urllib.request.Request(URL, headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(req, timeout=60) as resp:
            sheet = xlrd.open_workbook(file_contents=resp.read()).sheet_by_index(0)
        rows = [sheet.row_values(i) for i in range(sheet.nrows)]
        check_dates([r[0] for r in rows[1:]])
        values = {sid: extract(rows, col, first, last) for sid, (col, _, first, last) in SERIES.items()}
    except (OSError, ValueError, xlrd.XLRDError) as exc:
        print(f"[ERROR] Tension data not updated: {exc}", file=sys.stderr)
        return 1

    today = datetime.now(timezone.utc).date().isoformat()
    for sid, (col, label, _, _) in SERIES.items():
        data = {
            "scenarioId": sid,
            "label": label,
            "series": col,
            "unit": "% of newspaper articles",
            "source": 'Caldara, Dario and Matteo Iacoviello (2022), "Measuring Geopolitical Risk", '
            f"American Economic Review 112(4), 1194-1225. Data downloaded from https://www.matteoiacoviello.com/gpr.htm on {today}",
            "sourceUrl": "https://www.matteoiacoviello.com/gpr.htm",
            "license": "CC BY",
            "retrievedAt": today,
            "values": values[sid],
        }
        path = OUT_DIR / f"tension_{sid}.json"
        path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        months = list(values[sid])
        print(f"{path}: {months[0]} to {months[-1]} ({len(months)} months)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
