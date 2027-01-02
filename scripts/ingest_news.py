#!/usr/bin/env python3
"""Real-Time News Ingestor, Multi-Perspective Clusterer & Deduplicator (v2.1).

Zero third-party dependencies (Python 3.10+ stdlib only).

Fetches US-China geopolitical, technology, supply-chain, energy, space, and
military news from:
  1. GDELT 2.0 Doc API (keyless, near real-time global index)
  2. Multi-perspective RSS/Atom feeds (Western, Asia-Pacific, Global Tech/Energy)

Then clusters overlapping reports within the lookback window, deduplicates against
existing events in `scenarios/us_cn_2022_2026.json`, computes cross-perspective
credibility (`cred`), and emits clustered candidate records ready for
`scripts/score_news_events.py`.

Usage:
  python3 scripts/ingest_news.py --offline-demo --out data/news/raw_clusters.json
  python3 scripts/ingest_news.py --live --lookback-hours 36 --out data/news/raw_clusters.json
"""

from __future__ import annotations

import argparse
import email.utils
import hashlib
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from news_direction import headline_action

USER_AGENT = "CompetitionSimulatorGeopoliticworld/2.1 (+https://github.com/Galen-Chu/CompetitionSimulatorGeopoliticworld)"

# Curated multi-perspective keyless RSS feeds
RSS_FEEDS: list[dict[str, str]] = [
    {"id": "bbc_asia", "name": "BBC News Asia", "stance": "western", "url": "https://feeds.bbci.co.uk/news/world/asia/rss.xml"},
    {"id": "spacenews", "name": "SpaceNews", "stance": "global_tech", "url": "https://spacenews.com/feed/"},
    {"id": "scmp_china", "name": "SCMP China", "stance": "asia_pacific", "url": "https://www.scmp.com/rss/4/feed"},
    {"id": "focus_taiwan", "name": "Focus Taiwan / CNA", "stance": "asia_pacific", "url": "https://feeds.feedburner.com/rsscna/engnews"},
]

# GDELT syntax: a space means AND, and OR groups cannot be nested. Long queries are
# rejected with a plain-text error, so keep this short; is_relevant_article() refines.
GDELT_QUERY = (
    '("United States" OR Washington OR Trump) (China OR Beijing) '
    '(semiconductor OR chips OR satellite OR tariff OR sanctions OR Taiwan '
    'OR Philippines OR drone OR nuclear OR "rare earth") sourcelang:english'
)

# Outlet viewpoint by country. Agreement across viewpoints raises credibility, so an outlet
# that cannot be placed is "unknown" and never counts as another viewpoint.
WESTERN_COUNTRIES = {
    "united states", "canada", "united kingdom", "ireland", "australia", "new zealand", "germany", "france",
    "italy", "spain", "portugal", "netherlands", "belgium", "luxembourg", "switzerland", "austria", "denmark",
    "sweden", "norway", "finland", "iceland", "poland", "czech republic", "greece", "estonia", "latvia", "lithuania",
}
ASIA_PACIFIC_COUNTRIES = {
    "china", "hong kong", "macau", "taiwan", "japan", "south korea", "singapore", "malaysia", "indonesia",
    "philippines", "thailand", "vietnam", "cambodia", "laos", "myanmar", "brunei", "india", "pakistan",
    "bangladesh", "sri lanka", "nepal",
}
COUNTRY_TLDS = {
    "us": "united states", "ca": "canada", "uk": "united kingdom", "ie": "ireland", "au": "australia",
    "nz": "new zealand", "de": "germany", "fr": "france", "it": "italy", "es": "spain", "pt": "portugal",
    "nl": "netherlands", "be": "belgium", "ch": "switzerland", "at": "austria", "dk": "denmark", "se": "sweden",
    "no": "norway", "fi": "finland", "pl": "poland", "gr": "greece", "cn": "china", "hk": "hong kong",
    "tw": "taiwan", "jp": "japan", "kr": "south korea", "sg": "singapore", "my": "malaysia", "id": "indonesia",
    "ph": "philippines", "th": "thailand", "vn": "vietnam", "in": "india", "pk": "pakistan", "bd": "bangladesh",
    "lk": "sri lanka", "np": "nepal", "ru": "russia", "ir": "iran", "tr": "turkey", "za": "south africa",
    "ng": "nigeria", "ke": "kenya", "br": "brazil", "mx": "mexico", "ar": "argentina", "ae": "united arab emirates",
    "sa": "saudi arabia", "qa": "qatar", "il": "israel", "eg": "egypt",
}
# Generic domains whose country the address does not show.
DOMAIN_COUNTRIES = {
    "aol.com": "united states", "yahoo.com": "united states", "reuters.com": "united kingdom",
    "apnews.com": "united states", "bloomberg.com": "united states", "cnbc.com": "united states",
    "cnn.com": "united states", "nytimes.com": "united states", "washingtonpost.com": "united states",
    "wsj.com": "united states", "foxnews.com": "united states", "politico.com": "united states",
    "bbc.com": "united kingdom", "ft.com": "united kingdom", "theguardian.com": "united kingdom",
    "scmp.com": "hong kong", "chinadaily.com": "china", "globaltimes.cn": "china", "xinhuanet.com": "china",
    "cgtn.com": "china", "nikkei.com": "japan", "japantimes.co.jp": "japan", "straitstimes.com": "singapore",
    "channelnewsasia.com": "singapore", "taipeitimes.com": "taiwan", "indiatimes.com": "india",
    "thehindu.com": "india", "hindustantimes.com": "india", "ndtv.com": "india", "indianexpress.com": "india",
    "dawn.com": "pakistan", "rt.com": "russia", "aljazeera.com": "qatar",
}

STOPWORDS = {
    "the", "and", "for", "with", "that", "from", "into", "over", "after", "amid",
    "says", "said", "will", "have", "has", "are", "was", "were", "new", "more",
    "than", "about", "this", "their", "its", "us", "u.s.", "china", "chinese",
    "american", "beijing", "washington", "report", "reports", "news",
}

HIGH_SIGNAL_ENTITIES = {
    "semiconductor", "chip", "chips", "euv", "asml", "tsmc", "nvidia", "huawei",
    "deepseek", "quantum", "photonics", "optical", "starlink", "starshield", "qianfan",
    "satellite", "spacex", "tiangong", "tariff", "tariffs", "sanction", "sanctions",
    "export", "control", "biotech", "biosecure", "pharma", "drone", "drones",
    "shipbuilding", "rare", "earth", "lithium", "nuclear", "smr", "grid",
    "taiwan", "philippines", "edca", "malacca", "panama", "arctic", "asean",
    "tiktok", "bytedance", "ai", "compute", "nato", "aukus", "quad", "brics",
}

# Different words for one thing count once, so "chip" and "chips" are not two shared topics.
CANONICAL_ENTITIES = {
    "chips": "chip", "semiconductor": "chip", "semiconductors": "chip", "tariffs": "tariff", "sanctions": "sanction",
    "drones": "drone", "satellites": "satellite", "earths": "rare earth", "rare": "rare earth", "earth": "rare earth",
    "export": "export control", "control": "export control", "controls": "export control",
}

# Two headlines on the same topic and the same kind of measure are one story, whatever the wording.
STORY_TOPICS = {
    "chip": r"chips?|semiconductors?|nvidia|huawei|tsmc|asml|euv",
    "space": r"nasa|space|satellites?|starlink|spacex",
    "drone": r"drones?",
    "car": r"cars?|vehicles?|evs?|automakers?",
    "minerals": r"rare earths?|lithium|critical minerals|gallium|germanium",
    "biotech": r"biotech|biosecure|pharma\w*",
    "tiktok": r"tiktok|bytedance",
    "ships": r"ships?|shipbuilding|port fees",
    "nuclear": r"nuclear",
}
STORY_MEASURES = {
    "tariff": r"tariffs?|duties|levies",
    "restriction": r"bills?|laws?|legislation|curbs?|bans?|banned|export controls?|export restrictions?|restrictions?|sanctions?|blacklists?",
}


def _matching(patterns: dict[str, str], text: str) -> set[str]:
    return {name for name, pattern in patterns.items() if re.search(rf"\b(?:{pattern})\b", text, re.IGNORECASE)}


def story_keys(title: str) -> set[tuple[str, str]]:
    """(topic, kind of measure) pairs in a headline; empty when it is not about a measure."""
    return {(t, m) for t in _matching(STORY_TOPICS, title) for m in _matching(STORY_MEASURES, title)}


# Deterministic offline fixture demonstrating:
# - Cluster 1: 3-source cross-perspective L3 tech/supply-chain event (high cred)
# - Cluster 2: 2-source Asia-Pacific/Western L2 South China Sea proxy event
# - Cluster 3: 1-source L1 rhetoric item (will be filtered into L1 digest, not main timeline)
OFFLINE_ARTICLES: list[dict[str, Any]] = [
    {
        "title": "US tightens silicon photonics and advanced AI packaging export controls on China",
        "url": "https://example.org/reuters-photonics-controls",
        "source": "Reuters",
        "stance": "western",
        "publishedAt": "2026-03-20T08:15:00Z",
        "summary": "Washington expanded export restrictions covering co-packaged optical interconnects and HBM4 equipment alongside Dutch and Japanese alignment.",
        "tone": -4.2,
    },
    {
        "title": "Beijing vows countermeasures as Washington targets optical AI chip packaging supply chain",
        "url": "https://example.org/scmp-optical-packaging",
        "source": "SCMP",
        "stance": "asia_pacific",
        "publishedAt": "2026-03-20T11:30:00Z",
        "summary": "Chinese commerce officials criticized new US photonics export controls while domestic foundries accelerated sovereign optical interconnect standards.",
        "tone": -3.8,
    },
    {
        "title": "ASML and Taiwan foundry partners weigh compliance costs of new AI optical packaging export rules",
        "url": "https://example.org/ieee-photonics-compliance",
        "source": "IEEE Spectrum",
        "stance": "global_tech",
        "publishedAt": "2026-03-20T14:05:00Z",
        "summary": "Industry analysts warn US and allied toolmakers face near-term revenue headwinds even as export restrictions widen the frontier compute gap.",
        "tone": -1.5,
    },
    {
        "title": "Philippines and US expand joint maritime drone surveillance patrols in South China Sea",
        "url": "https://example.org/ap-phl-drone-patrols",
        "source": "AP News",
        "stance": "western",
        "publishedAt": "2026-03-21T04:20:00Z",
        "summary": "Manila and Washington deployed autonomous maritime surface drones near Luzon Strait to monitor gray-zone coast guard operations.",
        "tone": -2.9,
    },
    {
        "title": "China coast guard stages counter-drills as US-Philippines deploy maritime drone network",
        "url": "https://example.org/cna-scs-drones",
        "source": "Focus Taiwan / CNA",
        "stance": "asia_pacific",
        "publishedAt": "2026-03-21T07:45:00Z",
        "summary": "Regional observers note Manila deepens security alignment with Washington while ASEAN trade ties with Beijing remain resilient.",
        "tone": -2.4,
    },
    {
        "title": "Lawmakers trade sharp rhetoric ahead of upcoming bilateral trade talks",
        "url": "https://example.org/opinion-rhetoric",
        "source": "Single Opinion Outlet",
        "stance": "western",
        "publishedAt": "2026-03-21T10:00:00Z",
        "summary": "Routine political commentary and verbal warnings without binding legislation or executive action.",
        "tone": -1.0,
    },
]


def tokenize(text: str) -> set[str]:
    words = re.findall(r"[a-zA-Z0-9\u4e00-\u9fff]{2,}", text.lower())
    return {w for w in words if w not in STOPWORDS}


def extract_entities(text: str) -> set[str]:
    return {CANONICAL_ENTITIES.get(w, w) for w in tokenize(text) & HIGH_SIGNAL_ENTITIES}


CHINA_SIDE_RE = re.compile(r"\b(?:china|chinese|beijing|pla|taiwan|taiwanese)\b|中共|中國", re.IGNORECASE)
US_SIDE_RE = re.compile(r"\b(?:united states|washington|pentagon|white house)\b|\bu\.s\.|美國|美方", re.IGNORECASE)
US_ACRONYM_RE = re.compile(r"\bUS\b")  # case-sensitive so the pronoun "us" does not match


MAINLAND_RE = re.compile(r"\b(?:china|chinese|beijing|pla|xi jinping)\b|中共|中國", re.IGNORECASE)
US_LEADER_RE = re.compile(r"\b(?:trump|nasa|congress)\b", re.IGNORECASE)
CURRENCY_RE = re.compile(r"(?:\bU\.?S\.?|\bTaiwan|\bNT)\s*(?:\$|dollars?\b)", re.IGNORECASE)


def _mentions_us(text: str) -> bool:
    return bool(US_SIDE_RE.search(text) or US_ACRONYM_RE.search(text) or US_LEADER_RE.search(text))


def is_about_us_china(title: str, summary: str = "") -> bool:
    """The headline itself must be about the rivalry, not merely the surrounding text."""
    title = CURRENCY_RE.sub(" ", title)
    if MAINLAND_RE.search(title):
        return True
    if not _mentions_us(title):
        return False
    return bool(CHINA_SIDE_RE.search(title) or (extract_entities(title) and MAINLAND_RE.search(summary)))


def is_relevant_article(article: dict[str, Any]) -> bool:
    title, summary = article.get("title", ""), article.get("summary", "")
    text = f"{title} {summary}"
    both_sides = _mentions_us(text) and bool(CHINA_SIDE_RE.search(text))
    return both_sides and bool(extract_entities(text)) and is_about_us_china(title, summary)


def outlet_stance(domain: str, country: str = "") -> str:
    """Viewpoint of an outlet from its country, its known domain, or its country-code address."""
    host = domain.lower().removeprefix("www.")
    place = country.strip().lower()
    if not place:
        known = (c for d, c in DOMAIN_COUNTRIES.items() if host == d or host.endswith("." + d))
        place = next(known, "") or COUNTRY_TLDS.get(host.rsplit(".", 1)[-1], "")
    if not place:
        return "unknown"
    if place in WESTERN_COUNTRIES:
        return "western"
    return "asia_pacific" if place in ASIA_PACIFIC_COUNTRIES else "other_region"


def clean_title(title: str) -> str:
    """GDELT puts spaces before punctuation; remove them so that reprints match."""
    return re.sub(r"\s+([,;:.?!])", r"\1", re.sub(r"\s+", " ", title)).strip()


def parse_gdelt_payload(body: str) -> dict[str, Any]:
    """Parse a GDELT response, surfacing its plain-text errors (sent with HTTP 200)."""
    try:
        payload = json.loads(body, strict=False)
    except json.JSONDecodeError:
        detail = re.sub(r"\s+", " ", body).strip()[:200] or "empty response"
        raise ValueError(f"non-JSON response: {detail}") from None
    if not isinstance(payload, dict):
        raise ValueError(f"unexpected JSON {type(payload).__name__}")
    return payload


def fetch_gdelt_body(req: urllib.request.Request, waits: tuple[float, ...] = (10.0, 30.0, 60.0)) -> str:
    """Fetch with growing pauses: GDELT limits requests per IP (HTTP 429), and CI runners share theirs."""
    for wait_seconds in (*waits, None):
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                return resp.read().decode("utf-8", errors="replace")
        except (urllib.error.URLError, ConnectionError, TimeoutError) as exc:
            permanent = isinstance(exc, urllib.error.HTTPError) and exc.code != 429 and exc.code < 500
            if permanent or wait_seconds is None:
                raise
            time.sleep(wait_seconds)
    raise AssertionError("unreachable")


def fetch_gdelt_articles(lookback_hours: int = 36, max_records: int = 40) -> list[dict[str, Any]]:
    params = urllib.parse.urlencode(
        {
            "query": GDELT_QUERY,
            "mode": "ArtList",
            "maxrecords": str(max_records),
            "format": "json",
            "timespan": f"{lookback_hours}h",
            "sort": "HybridRel",
        }
    )
    url = f"https://api.gdeltproject.org/api/v2/doc/doc?{params}"
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    payload = parse_gdelt_payload(fetch_gdelt_body(req))
    out: list[dict[str, Any]] = []
    for art in payload.get("articles", []) or []:
        title = clean_title(str(art.get("title", "")))
        if not title:
            continue
        seendate = str(art.get("seendate", ""))
        pub_iso = datetime.now(timezone.utc).isoformat()
        if re.match(r"^\d{8}T\d{6}Z$", seendate):
            pub_iso = f"{seendate[0:4]}-{seendate[4:6]}-{seendate[6:8]}T{seendate[9:11]}:{seendate[11:13]}:{seendate[13:15]}Z"
        domain = str(art.get("domain", "GDELT"))
        stance = outlet_stance(domain, str(art.get("sourcecountry") or ""))
        out.append(
            {
                "title": title,
                "url": str(art.get("url", "")),
                "source": domain,
                "stance": stance,
                "publishedAt": pub_iso,
                "summary": title,
                "tone": float(art.get("tone", 0.0) or 0.0),
            }
        )
    return out


def fetch_rss_articles(feed: dict[str, str], cutoff: datetime) -> list[dict[str, Any]]:
    req = urllib.request.Request(feed["url"], headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=12) as resp:
        xml_bytes = resp.read()
    root = ET.fromstring(xml_bytes)
    items = root.findall(".//item") or root.findall(".//{http://www.w3.org/2005/Atom}entry")
    out: list[dict[str, Any]] = []
    for item in items[:30]:
        title = (item.findtext("title") or item.findtext("{http://www.w3.org/2005/Atom}title") or "").strip()
        link = (item.findtext("link") or "").strip()
        desc = (item.findtext("description") or item.findtext("{http://www.w3.org/2005/Atom}summary") or "").strip()
        desc = re.sub(r"<[^>]+>", " ", desc)
        pub_raw = item.findtext("pubDate") or item.findtext("{http://www.w3.org/2005/Atom}updated") or ""
        pub_dt = datetime.now(timezone.utc)
        if pub_raw:
            try:
                parsed = email.utils.parsedate_to_datetime(pub_raw)
                pub_dt = parsed.astimezone(timezone.utc) if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
            except Exception:
                pass
        if pub_dt < cutoff or not title:
            continue
        art = {
            "title": title,
            "url": link,
            "source": feed["name"],
            "stance": feed["stance"],
            "publishedAt": pub_dt.isoformat().replace("+00:00", "Z"),
            "summary": desc[:320],
            "tone": 0.0,
        }
        if is_relevant_article(art):
            out.append(art)
    return out


def cluster_articles(articles: list[dict[str, Any]]) -> list[dict[str, Any]]:
    clusters: list[dict[str, Any]] = []
    for art in articles:
        toks = tokenize(art["title"])
        ents = extract_entities(f"{art['title']} {art.get('summary', '')}")
        keys = story_keys(art["title"])
        action = headline_action(art["title"])
        matched = None
        for cl in clusters:
            # A US measure and a Chinese one on the same topic are different events.
            if action and any(other[0] != action[0] for other in cl["_actions"]):
                continue
            union = toks | cl["_tokens"]
            jaccard = len(toks & cl["_tokens"]) / max(1, len(union))
            shared_ents = len(ents & cl["_entities"])
            if jaccard >= 0.24 or shared_ents >= 2 or keys & cl["_keys"]:
                matched = cl
                break
        if matched is None:
            clusters.append(
                {
                    "_tokens": set(toks),
                    "_entities": set(ents),
                    "_keys": set(keys),
                    "_actions": {action} if action else set(),
                    "articles": [art],
                }
            )
        else:
            matched["articles"].append(art)
            matched["_tokens"] |= toks
            matched["_entities"] |= ents
            matched["_keys"] |= keys
            matched["_actions"] |= {action} if action else set()

    formatted: list[dict[str, Any]] = []
    for cl in clusters:
        arts = cl["articles"]
        sources = sorted({a["source"] for a in arts})
        stances = sorted({a["stance"] for a in arts})
        # Outlets reprinting one agency story under the same headline are one report.
        reports = min(len(sources), len({clean_title(a["title"]).lower() for a in arts}))
        viewpoints = len(set(stances) - {"unknown"})
        latest_date = max(a["publishedAt"][:10] for a in arts)
        lead_title = arts[0]["title"]
        cid = "CL_" + hashlib.sha1(f"{latest_date}:{lead_title.lower()}".encode("utf-8")).hexdigest()[:8].upper()

        # Cross-perspective anti-bias credibility heuristic
        if reports >= 3 and viewpoints >= 2:
            cred = 0.90
        elif reports >= 2 and viewpoints >= 2:
            cred = 0.80
        elif reports >= 2:
            cred = 0.72
        else:
            cred = 0.55

        avg_tone = sum(float(a.get("tone", 0.0)) for a in arts) / max(1, len(arts))
        formatted.append(
            {
                "clusterId": cid,
                "date": latest_date,
                "leadTitle": lead_title,
                "entities": sorted(cl["_entities"]),
                "sourceCount": reports,
                "sources": sources,
                "stanceCoverage": stances,
                "estimatedCredibility": cred,
                "avgTone": round(avg_tone, 2),
                "articles": arts,
            }
        )

    formatted.sort(key=lambda c: (c["sourceCount"], len(c["stanceCoverage"])), reverse=True)
    return formatted


def deduplicate_against_scenario(
    clusters: list[dict[str, Any]], scenario_path: Path
) -> list[dict[str, Any]]:
    if not scenario_path.exists():
        return clusters
    scenario = json.loads(scenario_path.read_text(encoding="utf-8"))
    existing_events = scenario.get("events", [])
    kept: list[dict[str, Any]] = []
    for cl in clusters:
        cl_tokens = tokenize(cl["leadTitle"])
        is_dup = False
        for ev in existing_events:
            ev_tokens = tokenize(ev.get("title", ""))
            overlap = len(cl_tokens & ev_tokens) / max(1, len(cl_tokens | ev_tokens))
            if overlap >= 0.45 and abs(int(cl["date"][:4]) - int(ev["date"][:4])) <= 1:
                is_dup = True
                break
        if not is_dup:
            kept.append(cl)
    return kept


def main() -> int:
    parser = argparse.ArgumentParser(description="Ingest and cluster real-time US-China geopolitical news")
    parser.add_argument("--live", action="store_true", help="Fetch live GDELT 2.0 + multi-perspective RSS")
    parser.add_argument("--offline-demo", action="store_true", help="Run deterministic offline fixture (CI-safe)")
    parser.add_argument("--lookback-hours", type=int, default=36)
    parser.add_argument("--scenario", type=Path, default=Path("scenarios/us_cn_2022_2026.json"))
    parser.add_argument("--out", type=Path, default=Path("data/news/raw_clusters.json"))
    args = parser.parse_args()

    live = bool(args.live and not args.offline_demo)
    articles: list[dict[str, Any]] = []
    fetch_errors: list[str] = []

    if live:
        cutoff = datetime.now(timezone.utc) - timedelta(hours=args.lookback_hours)
        try:
            gdelt = fetch_gdelt_articles(lookback_hours=args.lookback_hours)
            articles.extend([a for a in gdelt if is_relevant_article(a)])
        except Exception as exc:
            fetch_errors.append(f"GDELT: {exc}")
        for feed in RSS_FEEDS:
            try:
                articles.extend(fetch_rss_articles(feed, cutoff))
            except Exception as exc:
                fetch_errors.append(f"RSS({feed['id']}): {exc}")
    else:
        articles = list(OFFLINE_ARTICLES)

    # Deduplicate identical URLs before clustering
    seen_urls: set[str] = set()
    unique_articles: list[dict[str, Any]] = []
    for a in articles:
        u = a.get("url") or a["title"]
        if u in seen_urls:
            continue
        seen_urls.add(u)
        unique_articles.append(a)

    clusters = cluster_articles(unique_articles)
    deduped = deduplicate_against_scenario(clusters, args.scenario)

    payload = {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "mode": "live" if live else "offline-fixture",
        "lookbackHours": args.lookback_hours,
        "articleCount": len(unique_articles),
        "clusterCount": len(deduped),
        "fetchErrors": fetch_errors,
        "clusters": deduped,
    }

    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(
        f"[INGEST] mode={payload['mode']} articles={payload['articleCount']} "
        f"clusters={payload['clusterCount']} -> {args.out}"
    )
    if fetch_errors:
        print(f"[WARN] Non-fatal feed errors: {'; '.join(fetch_errors)}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
