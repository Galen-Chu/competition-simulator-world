"""Tests for headline direction and keyless scoring. Run: npm run test:data"""

from __future__ import annotations

import unittest

from news_direction import cluster_action, headline_action, is_pending_measure
from score_news_events import score_with_heuristic

ISOS = {"USA", "CHN", "TWN", "PHL", "NLD", "JPN"}


def score(*titles: str, summary: str = "") -> dict:
    cluster = {
        "clusterId": "T", "date": "2027-01-01", "leadTitle": titles[0], "sourceCount": 1,
        "sources": ["Test"], "stanceCoverage": ["western"], "estimatedCredibility": 0.55,
        "articles": [{"title": t, "summary": summary} for t in titles],
    }
    return score_with_heuristic(cluster, ISOS)


def directions(item: dict) -> dict[str, tuple[int, int]]:
    return {imp["dim"]: (imp["dirA"], imp["dirB"]) for imp in item["event"]["impacts"]}


class HeadlineAction(unittest.TestCase):
    CASES = {
        "US tightens chip export controls on China": ("A", "restrict"),
        "US expands chip export curbs on China": ("A", "restrict"),
        "China bans rare earth exports to US": ("B", "restrict"),
        "China launches probe into Nvidia": ("B", "restrict"),
        "China slams move after US bans chip sales": ("A", "restrict"),
        "Trump signs car ban, Nasa space bill targeting China, as Beijing condemns move": ("A", "restrict"),
        "Philippines and US expand joint drone patrols in South China Sea": ("A", "advance"),
        "PLA showcases missile-bristled amphibious ‘tank killer’ in Taiwan landing force video": ("B", "display"),
        "China launches new quantum satellite": ("B", "advance"),
        "US eases chip curbs on China": ("AB", "ease"),
        "US and China agree to extend trade truce": ("AB", "ease"),
        # Unclear, hedged, passive, contested or third-party headlines stay undetermined.
        "Trump’s repeated Taiwan assertions stoke island’s concerns over US defence: analysts": None,
        "Taiwan says US$14B arms package on track despite Trump's China remarks": None,
        "US may ban Chinese drones": None,
        "US delays tariffs on Chinese goods": None,
        "US extends China tariff truce": None,
        "US approves Nvidia chip sales to China": None,
        "Chinese firms sanctioned by US": None,
        "China hit by new tariffs": None,
        "Taiwan deploys missiles near Chinese coast": None,
        "China coast guard stages counter-drills as US deploys drones": None,
        "Will the US ban Chinese chips?": None,
        "Join us in Taiwan as team launches app": None,
    }

    def test_cases(self) -> None:
        for title, expected in self.CASES.items():
            with self.subTest(title=title):
                self.assertEqual(headline_action(title), expected)

    def test_contradicting_headlines_are_undetermined(self) -> None:
        self.assertIsNone(cluster_action(["US deploys warships", "China deploys warships"]))


class PendingMeasures(unittest.TestCase):
    PENDING = (
        "US chip curbs on China set to become law, risking renewed trade tensions",
        "Donald Trump says he will not sign US export controls bill on chips that will ban China access to US chip",
        "Inside the new US chip bill: What it targets, how China might retaliate, and what next",
        "House passes bill banning Chinese drones",
        "Trump has not yet signed chip bill",
        "China vows response if US chip bill becomes law",
        "China says US chip bill will backfire",
        "New US tariffs on China to take effect Feb 1",
        "China drafts rules to restrict rare earth exports",
    )
    REAL = (
        "Trump signs car ban, Nasa space bill targeting China, as Beijing condemns move",
        "Trump signs NASA act into law; expands space cooperation with Taiwan",
        "China sanctions US firms over Taiwan arms bill",
        "US tariffs on China take effect as Congress weighs chip bill",
        "US bans Chinese drones, lawmakers want more",
        "Chip export bill signed by Trump",
        # Talk about the future that is not a measure.
        "Trump will visit Beijing in April",
    )

    def test_only_measures_in_force_are_events(self) -> None:
        for expected, titles in ((True, self.PENDING), (False, self.REAL)):
            for title in titles:
                with self.subTest(title=title):
                    self.assertEqual(is_pending_measure([title]), expected)

    def test_pending_measures_have_no_direction(self) -> None:
        for title in self.PENDING:
            with self.subTest(title=title):
                self.assertIsNone(headline_action(title))

    def test_a_signing_report_makes_the_story_real(self) -> None:
        self.assertFalse(is_pending_measure([self.PENDING[0], "Trump signs chip bill"]))


class HeuristicScoring(unittest.TestCase):
    def test_directions_mirror_when_the_actor_swaps(self) -> None:
        for template in ("{} deploys warships near Taiwan", "{} bans chip exports", "{} launches satellite", "{} imposes tariffs"):
            with self.subTest(template=template):
                us, cn = (score(template.format(side))["event"]["impacts"] for side in ("US", "China"))
                mirrored = [
                    {**i, "dirA": i["dirB"], "sigA": i["sigB"], "dirB": i["dirA"], "sigB": i["sigA"]} for i in cn
                ]
                self.assertEqual(us, mirrored)
                self.assertTrue(any(i["dirA"] or i["dirB"] for i in us))

    def test_chinese_military_display_does_not_help_the_us(self) -> None:
        item = score("PLA showcases amphibious ‘tank killer’ in Taiwan landing force video")
        self.assertEqual(directions(item), {"D4": (0, 1)})
        self.assertEqual(item["event"]["origin"], "CHN")
        self.assertEqual(item["event"]["proxyShifts"], [])

    def test_undetermined_news_has_no_effect_and_is_flagged(self) -> None:
        item = score(
            "Trump’s repeated Taiwan assertions stoke island’s concerns over US defence: analysts",
            summary="Analysts also discussed AI chips.",
        )
        self.assertEqual(item["event"]["category"], "military_proxy")
        self.assertEqual(directions(item), {"D4": (0, 0)})
        self.assertEqual(item["event"]["proxyShifts"], [])
        self.assertEqual(item["directionStatus"], "undetermined")
        self.assertTrue(item["requiresManualReview"])


if __name__ == "__main__":
    unittest.main()
