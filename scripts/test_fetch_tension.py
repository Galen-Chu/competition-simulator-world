"""Tests for reading the GPR sheet. Run: npm run test:data"""

from __future__ import annotations

import unittest

from fetch_tension import check_dates, extract


class FetchTension(unittest.TestCase):
    def test_extract_maps_rows_to_months_and_skips_blanks(self) -> None:
        rows = [["month", "A", "B"]] + [[float(i), float(i), ""] for i in range(14)]
        rows[2][1] = ""
        self.assertEqual(extract(rows, "A", "1900-01", "1900-03"), {"1900-01": 0.0, "1900-03": 2.0})
        self.assertEqual(extract(rows, "A", "1901-02", "1999-12"), {"1901-02": 13.0})
        with self.assertRaises(ValueError):
            extract(rows, "B", "1900-01", "1900-03")

    def test_check_dates_detects_a_missing_month(self) -> None:
        serials = [0.0] * 12 + [367.0, 398.0, 426.0]  # January to March 1901
        check_dates(serials)
        with self.assertRaises(ValueError):
            check_dates(serials[:13] + [426.0])


if __name__ == "__main__":
    unittest.main()
