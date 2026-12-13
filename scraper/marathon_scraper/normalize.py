"""Clean up cities and race distances so every source looks the same."""
from __future__ import annotations

import re

# Cities that should be grouped into one selectable region.
REGIONS: dict[str, list[str]] = {
    "Delhi NCR": [
        "delhi", "new delhi", "noida", "greater noida", "gurgaon", "gurugram",
        "faridabad", "ghaziabad", "sonipat", "manesar",
    ],
    "Mumbai": ["mumbai", "bombay", "navi mumbai", "thane"],
    "Bengaluru": ["bangalore", "bengaluru"],
    "Kolkata": ["kolkata", "calcutta"],
    "Chennai": ["chennai", "madras"],
    "Hyderabad": ["hyderabad", "secunderabad", "cyberabad"],
    "Pune": ["pune", "pimpri", "pimpri-chinchwad", "pimpri chinchwad"],
    "Chandigarh Tricity": ["chandigarh", "mohali", "panchkula"],
    "Goa": ["goa", "panaji", "panjim", "margao", "vasco da gama"],
}
_CITY_TO_REGION = {c: r for r, cities in REGIONS.items() for c in cities}


def region_for(city: str | None, state: str | None = None) -> str | None:
    for candidate in (city, state):
        if not candidate:
            continue
        key = re.sub(r"\s+", " ", candidate.strip().lower())
        if key in _CITY_TO_REGION:
            return _CITY_TO_REGION[key]
    for candidate in (city, state):
        # skip junk like "undefined" or an address fragment ("Lot No 126") typed into the city field
        if candidate and candidate.strip() and not re.search(r"\d", candidate) \
                and candidate.strip().lower() not in {"unknown", "undefined", "null", "india"}:
            return candidate.strip().title()
    return None


def slugify(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


_NAMED = [
    (r"\bultra\b", None),  # ultra: distance must come from the number
    (r"\bhalf[\s-]*marathon\b|\bhm\b", 21.1),
    (r"\bfull[\s-]*marathon\b|\bmarathon\b|\bfm\b", 42.2),
]


def distance_km(*texts: str | None) -> float | None:
    """Best-effort distance in km from category title / distance text."""
    joined = " ".join(t for t in texts if t).lower()
    if not joined:
        return None
    # explicit number: "10k", "10.5 km", "21.1km", "5 k"
    m = re.search(r"(\d+(?:\.\d+)?)\s*(?:k\b|km\b|kms\b|k\s|kilomet)", joined + " ")
    if m:
        return float(m.group(1))
    m = re.search(r"(\d+(?:\.\d+)?)\s*(?:mile|miler)", joined)
    if m:
        return round(float(m.group(1)) * 1.609, 1)
    # kids' races: "200 MTS", "500 Meters", "30 METER RUN", "800m"
    m = re.search(r"(\d+(?:\.\d+)?)\s*(?:m|mts|mtrs?|meters?|metres?)\b", joined)
    if m:
        return float(m.group(1)) / 1000
    for pattern, km in _NAMED:
        if re.search(pattern, joined):
            if km is not None:
                return km
    return None


_PRICE_TIER = re.compile(
    r"\b(early[\s-]*bird|earlybird|regular|standard|normal|late|offer|discounted|special)\b(\s*(price|fee|offer|entry))?",
    re.I)


def _base_title(title: str) -> str:
    """'3K Run - Early Bird' -> '3K Run' (the title without the price-tier words)."""
    t = _PRICE_TIER.sub(" ", title)
    t = re.sub(r"[(\[]\s*[)\]]", " ", t)              # empty brackets left behind
    return re.sub(r"[\s\-–|:,/]+$", "", re.sub(r"\s+", " ", t)).strip(" -–|:,/")


def merge_price_rows(cats: list[dict]) -> list[dict]:
    """Merge rows that are the same race at two price tiers into one row (regular + offer).

    Only merges when distance and base title match and there are exactly two distinct prices,
    so genuinely different categories (e.g. 'GROVE' vs 'FOREST' passes) are never combined.
    Identical duplicate rows are collapsed too.
    """
    groups: dict[tuple, list[dict]] = {}
    order: list[tuple] = []
    for c in cats:
        key = (c["distance_km"], _base_title(c["title"]).lower()) if c["distance_km"] is not None \
            else ("row", id(c))
        if key not in groups:
            groups[key] = []
            order.append(key)
        groups[key].append(c)
    merged = []
    for key in order:
        rows = groups[key]
        prices = sorted({p for r in rows for p in (r["price"], r["discounted_price"]) if p is not None})
        if len(rows) == 1 or len(prices) > 2:
            merged.extend(rows)
            continue
        row = dict(rows[0])
        row["title"] = _base_title(rows[0]["title"]) or rows[0]["title"]
        row["price"] = prices[-1] if prices else None
        row["discounted_price"] = prices[0] if len(prices) == 2 else None
        merged.append(row)
    return merged


def category_label(km: float | None, title: str) -> str:
    """Standard label: 5K / 10K / 21K / 42K, or the exact distance for anything else."""
    if km is None:
        return title.strip()[:40]
    if 20.5 <= km <= 21.5:
        return "21K"
    if 41.5 <= km <= 42.5:
        return "42K"
    if km < 1:
        return f"{round(km * 1000)}m"
    return f"{km:g}K"
