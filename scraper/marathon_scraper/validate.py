"""Checks applied to every AI answer before anything from it is published.

The AI is never trusted on its own word:
  1. Proof check - each price must come with text quoted from the page; that quote must really be on
     the page, and the price must literally appear in it (a price of 0 needs the word "free").
  2. Sanity rules - prices and distances must be in believable ranges, offer < regular price.
  3. Hold-back   - if no price survives, the AI answer is not used at all.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date, timedelta

from .ai_extract import ExtractedCategory, ExtractedEvent

MAX_PRICE = 25_000        # INR; above this is almost certainly a misread (prize money, sponsorship...)
MIN_KM, MAX_KM = 0.03, 250


@dataclass
class Checked:
    categories: list[ExtractedCategory]
    issues: list[str] = field(default_factory=list)
    date_ok: bool = False

    @property
    def has_verified_price(self) -> bool:
        return any(c.price_inr is not None or c.discounted_price_inr is not None for c in self.categories)


def _squash(text: str) -> str:
    """Lowercase letters and digits only, so spacing/punctuation/₹ vs Rs differences don't matter."""
    return re.sub(r"[^a-z0-9]", "", text.lower())


def _numbers(text: str) -> list[float]:
    return [float(n) for n in re.findall(r"\d+(?:\.\d+)?", re.sub(r"(?<=\d),(?=\d)", "", text))]


def _price_proven(price: float, evidence: str | None, squashed_page: str) -> tuple[bool, str]:
    if not evidence or not evidence.strip():
        return False, "no quote given"
    if _squash(evidence) not in squashed_page:
        return False, "quote is not on the page"
    if price == 0:
        return ("free" in evidence.lower()), "price 0 but quote doesn't say free"
    if not any(abs(n - price) < 0.01 for n in _numbers(evidence)):
        return False, "price is not in the quote"
    return True, ""


def check(result: ExtractedEvent, page_text: str, today: date | None = None) -> Checked:
    today = today or date.today()
    squashed_page = _squash(page_text)
    out: list[ExtractedCategory] = []
    issues: list[str] = []

    for c in result.categories:
        c = c.model_copy()
        name = c.title or "?"
        # 1. proof check, per price
        for field_name in ("price_inr", "discounted_price_inr"):
            p = getattr(c, field_name)
            if p is None:
                continue
            ok, why = _price_proven(p, c.evidence, squashed_page)
            if not ok:
                issues.append(f"{name}: dropped ₹{p:g} ({why})")
                setattr(c, field_name, None)
                continue
            # 2. sanity: range
            if not (0 <= p <= MAX_PRICE):
                issues.append(f"{name}: dropped ₹{p:g} (outside ₹0-{MAX_PRICE})")
                setattr(c, field_name, None)
        # 2. sanity: offer must be below the regular price
        if c.price_inr is not None and c.discounted_price_inr is not None \
                and c.discounted_price_inr >= c.price_inr:
            issues.append(f"{name}: dropped offer ₹{c.discounted_price_inr:g} (not below ₹{c.price_inr:g})")
            c.discounted_price_inr = None
        if c.price_inr is None and c.discounted_price_inr is not None:
            c.price_inr, c.discounted_price_inr = c.discounted_price_inr, None
        if c.distance_km is not None and not (MIN_KM <= c.distance_km <= MAX_KM):
            issues.append(f"{name}: dropped distance {c.distance_km:g} km")
            c.distance_km = None
        out.append(c)

    return Checked(categories=out, issues=issues, date_ok=_date_ok(result.date, page_text, today))


def _date_ok(iso: str | None, page_text: str, today: date) -> bool:
    """Only needed when the AI is the only source of the date: it must be real, upcoming,
    and its year and day must be written on the page."""
    try:
        d = date.fromisoformat(iso or "")
    except ValueError:
        return False
    if not (today <= d <= today + timedelta(days=730)):
        return False
    nums = {int(n) for n in re.findall(r"\d+", page_text)}
    return d.year in nums and d.day in nums
