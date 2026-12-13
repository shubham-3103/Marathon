"""Mark the same race listed twice as a duplicate (keep the one with most price data).

Across sites: same date + region + similar name.
On one site (an organiser created two listings): also needs the same venue, since it's stronger evidence
we need before hiding a listing from its own platform.
"""
from __future__ import annotations

import re
import sqlite3
from difflib import SequenceMatcher

_STOP = re.compile(r"\b(20\d\d|edition|the|run|race|marathon|half|season|\d+(st|nd|rd|th))\b")


def _norm(name: str) -> str:
    return re.sub(r"\s+", " ", _STOP.sub(" ", re.sub(r"[^a-z0-9 ]", " ", name.lower()))).strip()


def _similar(a: str, b: str) -> float:
    # Compare without spaces too: "KrantiJyoti" vs "Kranti Jyoti".
    na, nb = _norm(a), _norm(b)
    return max(SequenceMatcher(None, na, nb).ratio(),
               SequenceMatcher(None, na.replace(" ", ""), nb.replace(" ", "")).ratio())


def _same_venue(a, b) -> bool:
    if a["lat"] is not None and b["lat"] is not None:
        return abs(a["lat"] - b["lat"]) < 0.01 and abs(a["lon"] - b["lon"]) < 0.01  # within ~1 km
    return bool(a["venue"]) and (a["venue"] or "").strip().lower() == (b["venue"] or "").strip().lower()


def mark_duplicates(conn: sqlite3.Connection, threshold: float = 0.85) -> int:
    conn.execute("UPDATE events SET duplicate_of = NULL")
    rows = conn.execute(
        """SELECT e.id, e.name, e.start_date, e.region, e.source, e.venue, e.lat, e.lon,
                  (SELECT COUNT(*) FROM categories c WHERE c.event_id = e.id AND c.price IS NOT NULL) AS priced
           FROM events e WHERE e.start_date IS NOT NULL AND e.region IS NOT NULL"""
    ).fetchall()
    groups: dict[tuple, list] = {}
    for r in rows:
        groups.setdefault((r["start_date"], r["region"]), []).append(r)
    marked = 0
    for candidates in groups.values():
        if len(candidates) < 2:
            continue
        # Most price data first; on a tie keep the newest listing (organisers re-list to fix mistakes).
        candidates.sort(key=lambda r: (-r["priced"], -r["id"]))
        kept: list = []
        for r in candidates:
            for k in kept:
                if _similar(k["name"], r["name"]) >= threshold and \
                        (k["source"] != r["source"] or _same_venue(k, r)):
                    conn.execute("UPDATE events SET duplicate_of = ? WHERE id = ?", (k["id"], r["id"]))
                    marked += 1
                    break
            else:
                kept.append(r)
    return marked
