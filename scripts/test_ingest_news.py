"""Tests for grouping reports into stories and placing outlets. Run: npm run test:data"""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

from ingest_news import clean_title, cluster_articles, fetch_gdelt_body, is_relevant_article, outlet_stance

REPO_ROOT = Path(__file__).resolve().parent.parent
REPRINT = "US chip curbs on China set to become law , risking renewed trade tensions"
# The four reports of one chip bill that the run of 2 January 2027 split into three events.
CHIP_BILL = (
    (REPRINT, "aol.com"),
    (REPRINT.replace(" ,", ","), "internazionale.it"),
    ("Donald Trump says he will not sign US export controls bill on chips that will ban China access to US chip", "timesofindia.indiatimes.com"),
    ("Inside the new US chip bill : What it targets , how China might retaliate , and what next", "thestar.com.my"),
)


def article(title: str, domain: str) -> dict:
    return {
        "title": clean_title(title), "url": f"https://{domain}/{len(title)}", "source": domain,
        "stance": outlet_stance(domain), "publishedAt": "2027-01-01T00:00:00Z", "summary": "", "tone": 0.0,
    }


def clusters(*reports: tuple[str, str]) -> list[dict]:
    return cluster_articles([article(*r) for r in reports])


class Stories(unittest.TestCase):
    def test_one_bill_is_one_story_and_reprints_are_one_report(self) -> None:
        [story] = clusters(*CHIP_BILL)
        self.assertEqual(len(story["articles"]), 4)
        self.assertEqual(story["sourceCount"], 3)
        [reprint] = clusters(*CHIP_BILL[:2])
        self.assertEqual((reprint["sourceCount"], reprint["estimatedCredibility"]), (1, 0.55))

    def test_different_stories_stay_apart(self) -> None:
        pairs = (
            ("US tightens chip export controls on China", "China bans rare earth exports to US"),
            ("US bans rare earth magnets from China", "China restricts rare earth exports to US"),
            ("US raises tariffs on Chinese cars", "US tightens chip curbs on China"),
            ("TSMC chip plant shows Taiwan is distinct from China", "US chip curbs on China set to become law"),
        )
        for first, second in pairs:
            with self.subTest(first=first):
                self.assertEqual(len(clusters((first, "aol.com"), (second, "scmp.com"))), 2)

    def test_unscored_until_in_force(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            raw, out = Path(tmp) / "raw.json", Path(tmp) / "out.json"

            def run(*reports: tuple[str, str]) -> dict:
                raw.write_text(json.dumps({"mode": "live", "clusters": clusters(*reports)}), encoding="utf-8")
                cmd = [sys.executable, "scripts/score_news_events.py", "--force-heuristic", "--clusters", str(raw), "--out", str(out)]
                subprocess.run(cmd, cwd=REPO_ROOT, check=True, capture_output=True)
                return json.loads(out.read_text(encoding="utf-8"))

            pending = run(*CHIP_BILL)
            self.assertEqual((pending["candidateCount"], len(pending["watchlist"])), (0, 1))
            self.assertEqual(len(pending["watchlist"][0]["articleUrls"]), 4)
            signed = run(*CHIP_BILL, ("Trump signs chip bill restricting sales to China", "scmp.com"))
            self.assertEqual((signed["candidateCount"], signed["watchlist"]), (1, []))


class Selection(unittest.TestCase):
    def test_headline_must_be_about_the_rivalry(self) -> None:
        # Summaries mention everything needed, so only the headline can decide.
        summary = "Washington and Taiwan discussed chips."
        cases = {
            "Trump signs NASA act into law; expands space cooperation with Taiwan": True,
            "PLA showcases amphibious ‘tank killer’ in Taiwan landing force video": True,
            "Beyond US’ Golden Dome: what China’s reported orbital test means for the space arms race": True,
            "Middle East offices to step up assistance after U.S., Israel bomb Iran: MOFA": False,
            "Taiwan dollar slumps almost 5% against U.S. dollar in 2026": False,
            "US tightens chip export rules": False,
        }
        for title, expected in cases.items():
            with self.subTest(title=title):
                self.assertEqual(is_relevant_article({"title": title, "summary": summary}), expected)
        self.assertTrue(is_relevant_article({"title": "US tightens chip export rules", "summary": "China objected."}))

    def test_clear_and_signed_events_come_first(self) -> None:
        reports = [
            ("How Taiwan ties shape US-China rivalry", "scmp.com"),
            ("Golden Dome and China’s orbital test explained for the US", "aol.com"),
            ("Trump signs NASA act into law; expands space cooperation with Taiwan", "focustaiwan.tw"),
            ("US bans Chinese drones", "scmp.com"),
        ]
        with tempfile.TemporaryDirectory() as tmp:
            raw, out = Path(tmp) / "raw.json", Path(tmp) / "out.json"
            raw.write_text(json.dumps({"mode": "live", "clusters": clusters(*reports)}), encoding="utf-8")
            cmd = [sys.executable, "scripts/score_news_events.py", "--force-heuristic", "--max-candidates", "2", "--clusters", str(raw), "--out", str(out)]
            subprocess.run(cmd, cwd=REPO_ROOT, check=True, capture_output=True)
            titles = [c["event"]["title"] for c in json.loads(out.read_text(encoding="utf-8"))["candidates"]]
        self.assertEqual([t.removeprefix("[自動擷取] ") for t in titles], [reports[3][0], reports[2][0]])

    def test_gdelt_retries_with_growing_pauses(self) -> None:
        limited = urllib.error.HTTPError("https://example.org", 429, "Too Many Requests", None, None)  # type: ignore[arg-type]
        with mock.patch("urllib.request.urlopen", side_effect=limited) as opened, mock.patch("time.sleep") as slept:
            with self.assertRaises(urllib.error.HTTPError):
                fetch_gdelt_body(mock.Mock())
        self.assertEqual(opened.call_count, 4)
        self.assertEqual([c.args[0] for c in slept.call_args_list], [10.0, 30.0, 60.0])


class Outlets(unittest.TestCase):
    def test_stance_follows_country_then_domain(self) -> None:
        cases = {
            ("aol.com", ""): "western",
            ("www.internazionale.it", ""): "western",
            ("timesofindia.indiatimes.com", ""): "asia_pacific",
            ("thestar.com.my", ""): "asia_pacific",
            ("example.com", "Malaysia"): "asia_pacific",
            ("example.com", "Brazil"): "other_region",
            ("rt.com", ""): "other_region",
            ("example.com", ""): "unknown",
            ("notreuters.com", ""): "unknown",
        }
        for (domain, country), expected in cases.items():
            with self.subTest(domain=domain, country=country):
                self.assertEqual(outlet_stance(domain, country), expected)

    def test_unknown_outlet_adds_no_viewpoint(self) -> None:
        [story] = clusters(("US chip curbs on China take effect", "aol.com"), ("New US chip curbs on China take effect today", "example.com"))
        self.assertEqual(story["stanceCoverage"], ["unknown", "western"])
        self.assertEqual(story["estimatedCredibility"], 0.72)


if __name__ == "__main__":
    unittest.main()
