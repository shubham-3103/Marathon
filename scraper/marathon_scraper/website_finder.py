"""Find each race's own official website, so "Register now" can open it.

Step 1 (free): website links the organiser put in the race's own listing description.
Step 2: Gemini + Google Search, for races step 1 didn't settle.

A wrong link on a button people use to pay is worse than no link, so a link is only used if:
  1. (AI answers) the URL came from Google's actual search results (grounding), never typed by the model;
  2. it is not a ticketing platform, listing site, news site or social network;
  3. we fetch the page (obeying robots.txt) and it names the race and its year.
Each race is searched once; results are re-checked after RECHECK_DAYS. Failed calls (quota, network)
are not stored, so they are retried next run.
"""
from __future__ import annotations

import logging
import math
import os
import re
import sqlite3
import time
from dataclasses import dataclass
from urllib.parse import urlparse

import httpx
from google.genai import errors, types

from marathon_scraper.ai_extract import MODEL, html_to_text
from marathon_scraper.fetcher import Fetcher, RobotsDisallowed

log = logging.getLogger(__name__)

RECHECK_DAYS = 30
SEARCH_DELAY_S = 4.0  # stay well under free-tier requests-per-minute

# Not an organiser's own site. Matched on the host and its parent domains.
BLOCKED = {
    # registration / ticketing platforms
    "indiarunning.com", "townscript.com", "sportifiindia.com", "sportifi.in", "district.in", "bookmyshow.com",
    "insider.in", "ifinish.in", "racemart.in", "meraevents.com", "eventbrite.com", "eventbrite.co.in",
    "konfhub.com", "yoactiv.com", "allevents.in", "ticket9.com", "racesregistrations.com", "zomato.com",
    "paytm.com", "skillboxes.com", "explara.com", "makemytrip.com", "yepdesk.com", "townscript.in",
    # race calendars / listings / timing
    "ahotu.com", "marathonmitra.com", "fatmarathoner.com", "runningcalendar.in", "worldsmarathons.com",
    "raceraves.com", "findarace.com", "myraceindia.com", "timingindia.com", "mysamay.in", "runizen.com",
    # social, video, chat, link hubs
    "facebook.com", "instagram.com", "twitter.com", "x.com", "youtube.com", "youtu.be", "linkedin.com",
    "whatsapp.com", "wa.me", "t.me", "linktr.ee", "strava.com", "strava.app.link", "threads.net",
    # news, encyclopedias, directories, blogs
    "wikipedia.org", "timesofindia.indiatimes.com", "indiatimes.com", "hindustantimes.com", "ndtv.com",
    "indianexpress.com", "thehindu.com", "news18.com", "deccanherald.com", "tribuneindia.com",
    "thestatesman.com", "livemint.com", "business-standard.com", "economictimes.com", "dnaindia.com",
    "freepressjournal.in", "bhaskar.com", "jagran.com", "amarujala.com", "patrika.com", "justdial.com",
    "medium.com", "quora.com", "reddit.com",
    # search / shorteners / maps
    "google.com", "goo.gl", "bit.ly", "tinyurl.com", "maps.app.goo.gl",
}

SYSTEM = """You find the official website of an Indian running event, using Google Search.

The official website is the race's own site or a page on the organiser's own site.
It is NOT: a registration or ticketing platform (IndiaRunning, Townscript, Sportifi, District, BookMyShow,
iFinish, RaceMart, MeraEvents, Eventbrite), a race calendar or listing site, a news article, a blog post,
or a social media page.

Reply with exactly one line: the URL of the official website as it appears in your search results,
or NONE if the event has no official website of its own. Never guess or construct a URL."""

_NAME_STOP = re.compile(
    r"\b(20\d\d|2k\d\d|edition|the|run|runs|race|marathon|half|full|ultra|season|and|for|of|by|walk|"
    r"walkathon|km|k|\d+(st|nd|rd|th)?)\b")


def blocked(url: str) -> bool:
    host = (urlparse(url).hostname or "").lower().removeprefix("www.")
    parts = host.split(".")
    return any(".".join(parts[i:]) in BLOCKED for i in range(len(parts)))


def host_of(url: str) -> str:
    return (urlparse(url).hostname or "").lower().removeprefix("www.")


def name_tokens(name: str) -> list[str]:
    words = _NAME_STOP.sub(" ", re.sub(r"[^a-z0-9 ]", " ", name.lower())).split()
    return list(dict.fromkeys(w for w in words if len(w) >= 3))


@dataclass
class Verdict:
    ok: bool
    reason: str


def verify(url: str, page_html: str, name: str, date: str | None) -> Verdict:
    """Does this page look like the race's own page? (Pure function: easy to test.)"""
    if blocked(url):
        return Verdict(False, f"{host_of(url)} is a platform/listing/social/news site")
    text = (html_to_text(page_html) + " " + url).lower()
    squashed = re.sub(r"[^a-z0-9]", "", text)
    toks = name_tokens(name)
    if toks:
        hits = sum(1 for t in toks if t in squashed)
        need = max(1, math.ceil(0.6 * len(toks)))
        if hits < need:
            return Verdict(False, f"page doesn't name the race ({hits}/{len(toks)} name words)")
    if date and date[:4] not in text:
        return Verdict(False, f"page doesn't mention {date[:4]}")
    return Verdict(True, "names the race and its year")


class WebsiteFinder:
    def __init__(self, client, fetcher: Fetcher, http: httpx.Client | None = None):
        self.client = client
        self.fetcher = fetcher
        self.http = http or httpx.Client(timeout=20, headers={"User-Agent": "MarathonFinderBot/0.1"})
        self.calls = 0
        self.stopped = False  # quota or key problem: stop searching this run

    def _search(self, name: str, date: str | None, city: str | None, state: str | None
                ) -> tuple[bool, str | None, list[str]]:
        """(answered, picked_url_or_None, grounded_urls)."""
        prompt = f"Event: {name}\nDate: {date or 'unknown'}\nPlace: {', '.join(filter(None, [city, state]))}, India"
        try:
            resp = self.client.models.generate_content(
                model=MODEL,
                contents=prompt,
                config=types.GenerateContentConfig(
                    system_instruction=SYSTEM,
                    tools=[types.Tool(google_search=types.GoogleSearch())],
                ),
            )
        except errors.ClientError as e:
            if e.code == 429:
                log.warning("website search: Gemini quota/rate limit hit; continuing next run")
            else:
                log.warning("website search: Gemini error %s: %s; stopping for this run", e.code, e.message)
            self.stopped = True
            return False, None, []
        except Exception as e:  # server errors, network
            log.warning("website search failed for %s: %s: %s", name, type(e).__name__, e)
            return False, None, []
        self.calls += 1
        meta = resp.candidates[0].grounding_metadata if resp.candidates else None
        chunks = (meta.grounding_chunks if meta else None) or []
        grounded = [self._resolve(c.web.uri) for c in chunks if c.web and c.web.uri]
        answer = (resp.text or "").strip()
        m = re.search(r"https?://[^\s<>\"')\]]+", answer)
        pick = m.group(0).rstrip(".,;") if m else None
        if not answer:
            return False, None, []
        return True, pick, [g for g in grounded if g]

    def _resolve(self, uri: str) -> str | None:
        """Grounding links are Google redirects; read where they point without visiting the site."""
        if "grounding-api-redirect" not in uri:
            return uri
        try:
            r = self.http.head(uri, follow_redirects=False)
            return r.headers.get("location")
        except httpx.HTTPError:
            return None

    def from_listing(self, description_html: str | None, name: str, date: str | None
                     ) -> tuple[str, str] | None:
        """Free first try: a website link the organiser wrote in the race description."""
        links = re.findall(r"https?://[^\s\"'<>)\]]+", description_html or "")
        for url in dict.fromkeys(l.rstrip(".,;") for l in links):
            if blocked(url):
                continue
            try:
                page = self.fetcher.get(url, retries=1)
            except Exception:
                continue
            if verify(url, page, name, date).ok:
                return url, "linked in the race listing; page names the race and its year"
        return None

    def find(self, name: str, date: str | None, city: str | None, state: str | None
             ) -> tuple[str, str | None, str] | None:
        """(status, url, reason), or None if the search couldn't run (retry next time)."""
        answered, pick, grounded = self._search(name, date, city, state)
        if not answered:
            return None
        if not pick:
            return "none", None, "no official website found"
        if host_of(pick) not in {host_of(g) for g in grounded}:
            return "rejected", pick, "URL not in the Google results (possibly invented)"
        if blocked(pick):
            return "rejected", pick, f"{host_of(pick)} is a platform/listing/social/news site"
        try:
            page = self.fetcher.get(pick, retries=1)
        except RobotsDisallowed:
            return "rejected", pick, "site's robots.txt doesn't allow checking it"
        except Exception as e:
            return "rejected", pick, f"page didn't open ({type(e).__name__})"
        v = verify(pick, page, name, date)
        return ("found" if v.ok else "rejected"), pick, v.reason


def run(conn: sqlite3.Connection, finder: WebsiteFinder, limit: int) -> dict:
    """Search races with no recent result, soonest first, at most `limit` searches."""
    rows = conn.execute(
        """SELECT e.id, e.name, e.start_date, e.city, e.state, e.description_html FROM events e
           LEFT JOIN websites w ON w.event_id = e.id
           WHERE e.duplicate_of IS NULL AND e.region IS NOT NULL
             AND (e.start_date IS NULL OR e.start_date >= date('now'))
             AND (w.event_id IS NULL OR julianday('now') - julianday(w.checked_at) > ?)
           ORDER BY e.start_date""",
        (RECHECK_DAYS,),
    ).fetchall()
    stats = {"from_listing": 0, "searched": 0, "found": 0, "none": 0, "rejected": 0, "not_searched": 0}
    for r in rows:
        hit = finder.from_listing(r["description_html"], r["name"], r["start_date"])
        if hit:
            status, (url, reason) = "found", hit
            stats["from_listing"] += 1
        elif finder.stopped or stats["searched"] >= limit:
            stats["not_searched"] += 1  # no row stored: tried again next run
            continue
        else:
            if stats["searched"]:
                time.sleep(SEARCH_DELAY_S)
            result = finder.find(r["name"], r["start_date"], r["city"], r["state"])
            if result is None:
                stats["not_searched"] += 1
                continue
            status, url, reason = result
            stats["searched"] += 1
        stats[status] += 1
        log.info("website %s for %s: %s (%s)", status, r["name"], url or "-", reason)
        conn.execute(
            "INSERT OR REPLACE INTO websites (event_id, url, status, reason, checked_at) VALUES (?,?,?,?,datetime('now'))",
            (r["id"], url, status, reason),
        )
        conn.commit()
    return stats


def search_limit() -> int:
    return int(os.environ.get("MARATHON_SITE_SEARCH_LIMIT", "40"))
