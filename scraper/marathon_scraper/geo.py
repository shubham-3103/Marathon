"""Coordinates for a town name, from web/public/towns.json (built by build_towns.py from GeoNames).

Used when a source gives no venue coordinates, so the race can still appear in "races near you".
"""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

TOWNS = Path(__file__).resolve().parents[2] / "web" / "public" / "towns.json"

# Older or alternative names a source may use.
ALIASES = {
    "gurgaon": "gurugram", "bangalore": "bengaluru", "bombay": "mumbai", "calcutta": "kolkata",
    "madras": "chennai", "poona": "pune", "trivandrum": "thiruvananthapuram", "cochin": "kochi",
    "mysore": "mysuru", "baroda": "vadodara", "allahabad": "prayagraj", "pondicherry": "puducherry",
}


def _key(s: str) -> str:
    k = " ".join(s.lower().replace(".", " ").split())
    return ALIASES.get(k, k)


@lru_cache(maxsize=1)
def _index() -> dict[str, list[tuple[str, float, float]]]:
    if not TOWNS.exists():
        return {}
    data = json.loads(TOWNS.read_text(encoding="utf-8"))
    states = data["states"]
    idx: dict[str, list[tuple[str, float, float]]] = {}
    for name, s, lat, lon in data["towns"]:  # biggest town first, so [0] is the likeliest match
        idx.setdefault(_key(name), []).append((states[s], lat, lon))
    return idx


def locate(city: str | None, state: str | None) -> tuple[float | None, float | None]:
    if not city:
        return None, None
    matches = _index().get(_key(city), [])
    if state:
        in_state = [m for m in matches if m[0].lower() == state.strip().lower()]
        matches = in_state or matches
    if not matches:
        return None, None
    _, lat, lon = matches[0]
    return lat, lon
