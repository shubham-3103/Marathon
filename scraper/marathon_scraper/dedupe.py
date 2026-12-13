"""Mark the same race listed on several sites as duplicates (keep the one with most price data)."""
from __future__ import annotations

import re
import sqlite3
from difflib import SequenceMatcher

_STOP = re.compile(r"\b(20\d\d|edition|the|run|race|marathon|half|season|\d+(st|nd|rd|th))\b")


def _norm(name: str) -> str:
    return re.sub(r"\s+", " ", _STOP.sub(" ", re.sub(r"[^a-z0-9 ]", " ", name.lower()))).strip()


def mark_duplicates(conn: sqlite3.Connection, threshold: float = 0.85) -> int:
    conn.execute("UPDATE events SET duplicate_of = NULL")
    rows = conn.execute(
        """SELECT e.id, e.name, e.start_date, e.region, e.source,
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
        candidates.sort(key=lambda r: -r["priced"])
        kept: list = []
        for r in candidates:
            for k in kept:
                if k["source"] != r["source"] and \
                        SequenceMatcher(None, _norm(k["name"]), _norm(r["name"])).ratio() >= threshold:
                    conn.execute("UPDATE events SET duplicate_of = ? WHERE id = ?", (k["id"], r["id"]))
                    marked += 1
                    break
            else:
                kept.append(r)
    return marked
