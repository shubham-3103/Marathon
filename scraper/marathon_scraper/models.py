"""Common shape every source produces, before normalization."""
from __future__ import annotations

from dataclasses import dataclass, field


@dataclass
class RawCategory:
    title: str                      # e.g. "Chase 10K Timed BIB Run"
    distance_text: str | None       # e.g. "10k", "half-marathon", "21.1 KM"
    price: float | None             # full price
    discounted_price: float | None = None
    currency: str = "INR"


@dataclass
class RawEvent:
    source: str                     # "indiarunning"
    source_id: str                  # id unique within the source
    url: str
    name: str
    start_date: str | None          # ISO date "2027-01-31"
    city: str | None
    state: str | None = None
    venue: str | None = None
    image_url: str | None = None
    lat: float | None = None          # venue coordinates, when the source gives them
    lon: float | None = None
    description_html: str | None = None
    is_virtual: bool = False
    is_running: bool = True           # False for cycling/swimming/etc. -> skipped
    categories: list[RawCategory] = field(default_factory=list)
    extracted_by: str = "structured"  # "structured" | "ai"
