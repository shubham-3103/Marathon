"""IndiaRunning (indiarunning.com).

Discovery: the public sitemap.xml lists every event page.
Extraction: each event page embeds its data as JSON (Next.js __NEXT_DATA__), including
every race category with its price, so no AI is needed unless that data is incomplete.
robots.txt allows /events/<slug> for general crawlers; we never touch /api or registration pages.
"""
from __future__ import annotations

import json
import logging
import re
from typing import Iterator

from ..fetcher import Fetcher
from ..models import RawCategory, RawEvent

log = logging.getLogger(__name__)

NAME = "indiarunning"
BASE = "https://www.indiarunning.com"
SITEMAP = BASE + "/sitemap.xml"
RUNNING_SPORTS = {"running", "walking", "run", "walk", "marathon", "trail running", "walkathon"}
EVENT_URL_RE =re.compile(r"<loc>\s*(https://www\.indiarunning\.com/events/[^<\s]+)\s*</loc>")


def discover(fetcher: Fetcher) -> list[str]:
    xml = fetcher.get(SITEMAP)
    urls = sorted(set(EVENT_URL_RE.findall(xml)))
    return [u for u in urls if fetcher.allowed(u)]


def _next_data(page_html: str) -> dict | None:
    m = re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', page_html, re.S)
    if not m:
        return None
    try:
        return json.loads(m.group(1))
    except json.JSONDecodeError:
        return None


def _coords(lat, lon) -> tuple[float | None, float | None]:
    """Venue coordinates, only if they are numbers inside India (organisers sometimes leave 0,0)."""
    try:
        la, lo = float(lat), float(lon)
    except (TypeError, ValueError):
        return None, None
    if 6 <= la <= 37.5 and 68 <= lo <= 97.5:
        return la, lo
    return None, None


def parse(url: str, page_html: str) -> RawEvent | None:
    data = _next_data(page_html)
    info = (data or {}).get("props", {}).get("pageProps", {}).get("eventInfo")
    if not info or not info.get("title"):
        return None

    loc = info.get("location") or {}
    all_cats = info.get("categories") or []
    # The site also lists cycling, swimming, etc. Keep only running/walking categories.
    cats_json = [c for c in all_cats
                 if (c.get("sportName") or "running").strip().lower() in RUNNING_SPORTS]
    categories: list[RawCategory] = []
    for c in cats_json:
        price = c.get("price") or {}
        dist = c.get("distance") or {}
        full = price.get("value")
        disc = price.get("discountedPrice")
        categories.append(RawCategory(
            title=(c.get("title") or "").strip(),
            distance_text=" ".join(filter(None, [dist.get("distance"), dist.get("description")])) or None,
            price=float(full) if isinstance(full, (int, float)) else None,
            discounted_price=float(disc) if isinstance(disc, (int, float)) and disc != full else None,
            currency=price.get("currency") or "INR",
        ))

    types = {(c.get("type") or "").lower() for c in cats_json}
    is_virtual = bool(types) and all("virtual" in t for t in types)

    banners = info.get("bannerImageUrl") or []
    about = "\n".join((a or {}).get("content") or "" for a in (info.get("aboutRace") or []))
    date = (info.get("eventDate") or "")[:10] or None

    lat, lon = _coords(loc.get("latitude"), loc.get("longitude"))
    return RawEvent(
        source=NAME,
        source_id=str(info.get("id") or info.get("slug")),
        url=url,
        name=info["title"].strip(),
        start_date=date,
        city=loc.get("city"),
        state=loc.get("state"),
        venue=", ".join(dict.fromkeys(filter(None, [loc.get("area"), loc.get("city")]))) or loc.get("line1"),
        image_url=banners[0] if banners else None,
        lat=lat,
        lon=lon,
        description_html=about or None,
        is_virtual=is_virtual,
        is_running=not all_cats or bool(cats_json),
        categories=categories,
    )


def crawl(fetcher: Fetcher, limit: int | None = None) -> Iterator[tuple[str, str]]:
    """Yield (url, html) for each event page."""
    urls = discover(fetcher)
    log.info("%s: %d event URLs in sitemap", NAME, len(urls))
    for url in urls[:limit] if limit else urls:
        try:
            yield url, fetcher.get(url)
        except Exception as e:
            log.warning("%s: failed %s: %s", NAME, url, e)
