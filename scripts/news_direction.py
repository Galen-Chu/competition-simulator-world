"""Decide who acted, and how, from news headlines (used by the keyless scorer).

Deliberately conservative: a headline that is hedged, passive, led by a third
country, or has both powers in the subject yields None. A wrong direction moves the
simulation the wrong way, while an undetermined one only asks for a human decision.
"""

from __future__ import annotations

import re

SIDE_A_RE = re.compile(
    r"\bUS\b(?!\$)|\bU\.S\.|\b(?i:united states|americans?|washington|trump|pentagon|white house|nasa)\b"
)
SIDE_B_RE = re.compile(r"\bPLA\b|\b(?i:china|chinese|beijing|xi jinping)\b")
THIRD_RE = re.compile(
    r"\b(?i:taiwan(?:ese)?|taipei|philippines?|manila|japan(?:ese)?|tokyo|(?:south |north )?korean?|seoul|"
    r"india|australia|canada|mexico|russia|moscow|iran|eu|europe|germany|netherlands|dutch|asean|nato)\b"
)

RESTRICT = (
    r"(?:bans?|banned|banning|tightens?|tightened|curbs?|curbed|restricts?|restricted|restrictions?|"
    r"sanctions?|sanctioned|blacklists?|blacklisted|tariffs?|targets|targeted|targeting|"
    r"export controls?|embargo|probes?|investigations?)"
)
EASE = (
    r"(?:eases?|eased|lifts?|lifted|relax(?:es|ed)?|resumes?|resumed|truce|exempts?|exemptions?|"
    r"agree|agreed|reach(?:es|ed)? (?:a |an )?(?:trade )?(?:deal|agreement))"
)
# Showing or testing something strengthens the actor without directly costing the rival.
DISPLAY = r"(?:showcases?|showcased|unveils?|unveiled|tests|tested|parades|shows off|develops?|developed|commissions?|commissioned)"
ADVANCE = (
    r"(?:deploys?|deployed|expands?|expanded|launch(?:es|ed)?|stages?|staged|conducts?|conducted|"
    r"sends?|sent|builds|built|approves?|approved|sails?|sailed|patrols)"
)
ACTION_RE = re.compile(
    rf"\b(?:(?P<restrict>{RESTRICT})|(?P<ease>{EASE})|(?P<display>{DISPLAY})|(?P<advance>{ADVANCE}))\b", re.IGNORECASE
)
# Anything here before the action means it is hypothetical, reversed, passive, or only a reaction.
BLOCKER_RE = re.compile(
    r"\b(?:may|might|could|would|should|considers?|considering|plans?|planned|vows?|threatens?|urges?|calls?|"
    r"warns?|says?|said|claims?|if|mulls?|weighs?|proposes?|proposed|not|no|never|fails?|refuses?|rejects?|"
    r"denies|slams?|condemns?|opposes?|criticis?zes?|criticises?|delays?|delayed|cancels?|halts?|halted|"
    r"suspends?|pauses?|scraps?|blocks?|hit|faces?|facing|under|by|against|despite|over)\b",
    re.IGNORECASE,
)
CLAUSE_SPLIT_RE = re.compile(r"[,;:]\s+|\s+[–—-]\s+|\s+(?:as|after|amid|while|despite|but|before)\s+", re.IGNORECASE)
# Without one of these, "may" or "plans to" is talk rather than a measure.
MEASURE_RE = re.compile(rf"\b(?:{RESTRICT}|bills?|legislation|laws?|curbs?|rules?)\b", re.IGNORECASE)
AMPLIFIER_RE = re.compile(r"^(?:expand|launch)", re.IGNORECASE)

# A measure that is announced or moving through the legislature, but not in force.
NOT_YET = r"set to|poised to|about to|to become law|to take effect|awaits?|awaiting"
NOT_YET_RE = re.compile(rf"\b(?:{NOT_YET})\b", re.IGNORECASE)
PENDING_RE = re.compile(
    rf"\b(?:{NOT_YET}|bills?|legislation|draft(?:s|ed)?|proposals?|proposes?|proposed|veto|threatens?|plans? to|"
    r"(?:will|would|may|might|could)(?: not)?|considers?|considering|mulls?|weighs?)\b",
    re.IGNORECASE,
)
ENACTED_RE = re.compile(
    r"\b(?:signs|signed|enacts|enacted|bec(?:omes|ame) law|(?:takes?|took|goes|went|comes?|came) (?:in(?:to)? )?(?:effect|force))\b",
    re.IGNORECASE,
)
# Before one of the above, these mean it has not happened: "if the bill becomes law".
HYPOTHETICAL_RE = re.compile(
    r"\b(?:if|unless|until|once|when|whether|not|never|yet|to|will|would|may|might|could|should)\b|n't\b", re.IGNORECASE
)

Action = tuple[str, str]


def _is_enacted(title: str) -> bool:
    return any(
        (m := ENACTED_RE.search(clause)) and not HYPOTHETICAL_RE.search(clause[: m.start()])
        for clause in CLAUSE_SPLIT_RE.split(title)
    )


def _clause_action(clause: str) -> Action | None:
    act = ACTION_RE.search(clause)
    if not act:
        return None
    before = clause[: act.start()]
    a, b = SIDE_A_RE.search(before), SIDE_B_RE.search(before)
    kind = act.lastgroup or ""
    if BLOCKER_RE.search(before):
        return None
    if not _is_enacted(clause) and (PENDING_RE.search(before) or NOT_YET_RE.search(clause)):
        return None
    if kind == "ease":
        # Easing helps both sides, so it only needs both of them to be involved.
        return ("AB", "ease") if SIDE_A_RE.search(clause) and SIDE_B_RE.search(clause) else None
    if bool(a) == bool(b):
        return None

    side, subject, rival_re = ("A", a, SIDE_B_RE) if a else ("B", b, SIDE_A_RE)
    third = THIRD_RE.search(before)
    if third and third.start() < subject.start():
        # "Philippines and US expand ..." is joint action; "Taiwan tracks Chinese ..." is not.
        if not re.fullmatch(r"\s*(?:and|&|-)\s*", before[third.end() : subject.start()]):
            return None

    after = clause[act.end() :]
    later = {m.lastgroup for m in ACTION_RE.finditer(after)}
    if "ease" in later:
        return None
    if kind != "restrict" and "restrict" in later:
        return (side, "restrict") if AMPLIFIER_RE.match(act.group()) else None
    rival = rival_re.search(after)
    link = after[: rival.start()] if rival else ""
    if kind != "restrict" and re.search(r"\b(?:to|with|for|in)\s+(?:the\s+)?$", link):
        return None  # e.g. "US approves chip sales to China"
    if re.search(r"\bby\s+(?:the\s+)?$", link):
        return None  # e.g. "Chinese firms sanctioned by US"
    return (side, kind)


def headline_action(title: str) -> Action | None:
    """Return (side, kind) for one headline, or None when it is unclear or contested."""
    text = title.replace("’", "'").strip()
    if text.endswith("?"):
        return None
    found = {act for clause in CLAUSE_SPLIT_RE.split(text) if (act := _clause_action(clause))}
    return _consensus(found)


def is_enacted(titles: list[str]) -> bool:
    """True when a headline says that a measure was signed or took effect."""
    return any(_is_enacted(t.replace("’", "'")) for t in titles)


def is_pending_measure(titles: list[str]) -> bool:
    """True when the story is a bill or plan that is not in force yet.

    One headline saying that it was signed, or reporting a move already made, is enough
    to treat the story as real.
    """
    if is_enacted(titles) or any(headline_action(t) for t in titles):
        return False
    return any(PENDING_RE.search(t) and MEASURE_RE.search(t) for t in titles)


def _consensus(found: set[Action]) -> Action | None:
    if len(found) == 1:
        return next(iter(found))
    if {side for side, _ in found} in ({"A"}, {"B"}):
        kinds = {kind for _, kind in found}
        if "restrict" not in kinds:
            return (next(iter(found))[0], "advance")
    return None


def cluster_action(titles: list[str]) -> Action | None:
    """Combine every headline in a cluster; contradicting headlines yield None."""
    return _consensus({act for t in titles if (act := headline_action(t))})
