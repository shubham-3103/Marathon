"""Find each race's own official website, so "Register now" can open it.

Step 1 (free): website links the organiser put in the race's own listing description.
Step 2: Tavily web search, with Gemini picking the official site from the results (a strict
        "address is the race name" rule if Gemini is unavailable), for races step 1 didn't settle.

A wrong link on a button people use to pay is worse than no link, so a link is only used if:
  1. (searches) the URL is one of the search results, chosen by number, so the AI can't invent one;
  2. it is not a ticketing platform, listing site, news site or social network;
  3. we fetch the page (obeying robots.txt) and it names the race and its year.
A race is searched when first seen. If nothing was found, it gets one final search FINAL_SEARCH_DAYS
before race day (organisers often put their site up late); after that, never again. Failed calls (quota, network)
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
from google.genai import types

from marathon_scraper.ai_extract import MODEL, html_to_text
from marathon_scraper.fetcher import Fetcher, RobotsDisallowed

log = logging.getLogger(__name__)

SEARCH_DELAY_S = 1.0
FINAL_SEARCH_DAYS = 21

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
    "racesindia.com", "asiaruncalendar.com", "runnersduniya.com", "mynextbib.com", "nextlap.in",
    "uksportsfoundation.in", "itra.run", "d-u-v.org", "runsignup.com", "jaipur2go.in",
    "mychiptime.com", "running.pictures", "alpharacingsolution.com", "activbharat.com", "ndurox.in",
    "endorfin.run", "18thkilometer.com", "sportstimingsolutions.in", "ifinish.in", "runningdates.in", "racedirector.in",
    # weather, coupons, misc noise
    "meteoprog.com", "couponswala.com", "accuweather.com",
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

PICK_SYSTEM = """You pick the official website of an Indian running event from web search results.

The official website is the race's own site, or the race's page on its organiser's own site.
It is NOT: a registration, ticketing or timing platform; a race calendar or listing site; a news article;
a blog post; a photo site; a social media page; or the site of a DIFFERENT race with a similar name
(for example "SBI Green Marathon" is not "India Green Run"). The result must clearly be about this exact event.

Reply with only the number of the official website's result, or NONE if no result is clearly it."""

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


def verify(url: str, page_html: str, name: str, date: str | None, strict: bool = False) -> Verdict:
    """Does this page look like the race's own page? (Pure function: easy to test.)
    strict (search results): every name word must appear; organiser-provided links need 60%."""
    if blocked(url):
        return Verdict(False, f"{host_of(url)} is a platform/listing/social/news site")
    text = (html_to_text(page_html) + " " + url).lower()
    squashed = re.sub(r"[^a-z0-9]", "", text)
    toks = name_tokens(name)
    if toks:
        hits = sum(1 for t in toks if t in squashed)
        need = len(toks) if strict else max(1, math.ceil(0.6 * len(toks)))
        if hits < need:
            return Verdict(False, f"page doesn't name the race ({hits}/{len(toks)} name words)")
    if date and date[:4] not in text:
        return Verdict(False, f"page doesn't mention {date[:4]}")
    return Verdict(True, "names the race and its year")


def search_query(name: str, date: str | None, city: str | None) -> str:
    core = re.sub(r"\s*[-–|:]\s*\d+(st|nd|rd|th)?\s+edition.*$", "", name, flags=re.I)
    core = re.sub(r"\b(20\d\d|2k\d\d)\b", " ", core, flags=re.I)
    core = re.sub(r"\s+", " ", core).strip(" -–|:")
    return " ".join(filter(None, [f'"{core}"', (date or "")[:4], city]))


def dedicated(url: str, name: str) -> bool:
    """Is this the race's own domain (e.g. indiagreenrun.com for India Green Run)?"""
    joined = "".join(name_tokens(name))
    return len(joined) >= 6 and joined in re.sub(r"[^a-z0-9]", "", host_of(url))


def clean_link(url: str, name: str) -> str:
    """On the race's own domain, link its home page rather than e.g. /about-us."""
    if dedicated(url, name):
        p = urlparse(url)
        return f"{p.scheme}://{p.netloc}/"
    return url


class WebsiteFinder:
    """Search with Tavily, let Gemini pick the official site from the results, then check the page."""

    TAVILY_URL = "https://api.tavily.com/search"

    def __init__(self, tavily_key: str, gemini_client, fetcher: Fetcher, http: httpx.Client | None = None):
        self.key = tavily_key
        self.gemini = gemini_client
        self.fetcher = fetcher
        self.http = http or httpx.Client(timeout=30)
        self.searches = 0
        self.stopped = False  # Tavily key/credit problem: stop searching this run

    def _tavily(self, query: str) -> list[dict] | None:
        try:
            r = self.http.post(self.TAVILY_URL, headers={"Authorization": f"Bearer {self.key}"},
                               json={"query": query, "search_depth": "basic", "max_results": 8,
                                     "exclude_domains": sorted(BLOCKED)})
        except httpx.HTTPError as e:
            log.warning("Tavily search failed (%s); will retry next run", type(e).__name__)
            return None
        if r.status_code in (401, 403, 429, 432, 433):
            log.warning("Tavily refused (%s: %s); no more website searches this run", r.status_code, r.text[:120])
            self.stopped = True
            return None
        if r.status_code != 200:
            log.warning("Tavily error %s; will retry next run", r.status_code)
            return None
        self.searches += 1
        return [x for x in r.json().get("results", []) if x.get("url") and not blocked(x["url"])]

    def _pick(self, results: list[dict], name: str, date: str | None, city: str | None) -> tuple[str | None, str]:
        if self.gemini is not None:
            listing = "\n\n".join(f"[{i}] {x['url']}\n{x.get('title') or ''}\n{(x.get('content') or '')[:300]}"
                                   for i, x in enumerate(results, 1))
            try:
                resp = self.gemini.models.generate_content(
                    model=MODEL,
                    contents=f"Event: {name}\nDate: {date or 'unknown'}\nCity: {city or 'unknown'}, India\n\n"
                             f"Search results:\n{listing}",
                    config=types.GenerateContentConfig(system_instruction=PICK_SYSTEM),
                )
                answer = (resp.text or "").strip()
                m = re.match(r"\[?(\d+)", answer)
                if m and 1 <= int(m.group(1)) <= len(results):
                    return results[int(m.group(1)) - 1]["url"], "picked by Gemini"
                if answer.upper().startswith("NONE"):
                    return None, "Gemini: none of the results is the official site"
            except Exception as e:
                log.warning("Gemini pick failed (%s); using the strict name rule", type(e).__name__)
        # Without Gemini: only accept a site whose address is the race's name.
        for x in results:
            if dedicated(x["url"], name):
                return x["url"], "address matches the race name"
        return None, "no result is clearly the race's own site"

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
                return clean_link(url, name), "linked in the race listing; page names the race and its year"
        return None

    def find(self, name: str, date: str | None, city: str | None, state: str | None
             ) -> tuple[str, str | None, str] | None:
        """(status, url, reason), or None if the search couldn't run (retry next time)."""
        results = self._tavily(search_query(name, date, city))
        if results is None:
            return None
        if not results:
            return "none", None, "no search results"
        pick, why = self._pick(results, name, date, city)
        if not pick:
            return "none", None, why
        try:
            page = self.fetcher.get(pick, retries=1)
        except RobotsDisallowed:
            return "rejected", pick, "site's robots.txt doesn't allow checking it"
        except Exception as e:
            return "rejected", pick, f"page didn't open ({type(e).__name__})"
        v = verify(pick, page, name, date, strict=True)
        return ("found", clean_link(pick, name), f"{why}; {v.reason}") if v.ok else ("rejected", pick, v.reason)


def run(conn: sqlite3.Connection, finder: WebsiteFinder, limit: int) -> dict:
    """Search new races, plus one final search ~3 weeks before race day for races with no website yet."""
    rows = conn.execute(
        """SELECT e.id, e.name, e.start_date, e.city, e.state, e.description_html,
                  w.event_id IS NOT NULL AS seen,
                  julianday(e.start_date) - julianday(date('now')) AS days_left
           FROM events e
           LEFT JOIN websites w ON w.event_id = e.id
           WHERE e.duplicate_of IS NULL AND e.region IS NOT NULL
             AND (e.start_date IS NULL OR e.start_date >= date('now'))
             AND (w.event_id IS NULL                                   -- never searched
                  OR (w.status != 'found' AND w.final_done = 0         -- or: final search before race day
                      AND julianday(e.start_date) - julianday(date('now')) <= ?))
           ORDER BY e.start_date""",
        (FINAL_SEARCH_DAYS,),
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
        # This counts as the final search if it's a retry, or if the race is already within 3 weeks.
        final = 1 if r["seen"] or (r["days_left"] is not None and r["days_left"] <= FINAL_SEARCH_DAYS) else 0
        log.info("website %s for %s%s: %s (%s)", status, r["name"], " (final search)" if r["seen"] else "",
                 url or "-", reason)
        conn.execute(
            "INSERT OR REPLACE INTO websites (event_id, url, status, reason, checked_at, final_done)"
            " VALUES (?,?,?,?,datetime('now'),?)",
            (r["id"], url, status, reason, final),
        )
        conn.commit()
    return stats


def search_limit() -> int:
    return int(os.environ.get("MARATHON_SITE_SEARCH_LIMIT", "40"))
