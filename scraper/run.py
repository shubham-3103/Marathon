"""Run the whole pipeline: crawl every source -> extract -> normalize -> dedupe -> save -> export JSON.

    python run.py                 # full run
    python run.py --limit 10      # first 10 pages per source (quick test)
    python run.py --export-only   # just rewrite the JSON from the database

Exits non-zero when a source returns nothing, so a scheduled run (GitHub Actions) fails
loudly and emails you instead of silently publishing an empty site.
"""
from __future__ import annotations

import argparse
import json
import os
import logging
import sys
from pathlib import Path

from dotenv import load_dotenv

# Load credentials (GEMINI_API_KEY, ...) from marathon-finder/.env before anything reads them.
# override=False: a variable already set in the environment (e.g. a GitHub Actions secret) wins.
load_dotenv(Path(__file__).resolve().parent.parent / ".env", override=False)

from marathon_scraper import geo, db  # noqa: E402  (must come after load_dotenv)
from marathon_scraper.ai_extract import AIExtractor, ExtractedEvent, content_hash, html_to_text  # noqa: E402
from marathon_scraper.dedupe import mark_duplicates  # noqa: E402
from marathon_scraper import website_finder  # noqa: E402
from marathon_scraper.fetcher import Fetcher  # noqa: E402
from marathon_scraper.models import RawCategory, RawEvent  # noqa: E402
from marathon_scraper import validate  # noqa: E402
from marathon_scraper.normalize import category_label, distance_km, merge_price_rows, region_for, slugify  # noqa: E402
from marathon_scraper.sources import SOURCES  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
DB_PATH = ROOT / "data" / "marathons.db"
EXPORT_PATH = ROOT / "web" / "data" / "marathons.json"

log = logging.getLogger("run")

# Pages whose AI answer failed the checks in this run (reported at the end of the run).
held: list[str] = []


def ai_fill(conn, ai: AIExtractor, raw: RawEvent | None, url: str, page_html: str, source: str) -> RawEvent | None:
    """Use AI when structured data is missing or has no prices. Results are cached by page content."""
    text = html_to_text(raw.description_html if raw and raw.description_html else page_html)
    if len(text) < 80:
        return raw
    h = content_hash(text)
    cached = db.ai_cache_get(conn, h)
    if cached is not None:
        result = ExtractedEvent.model_validate_json(cached) if cached != "null" else None
    else:
        result = ai.extract(text, url)
        if not ai.last_answered:
            return raw  # no key or a temporary failure: keep what we have, retry on a later run
        db.ai_cache_put(conn, h, result.model_dump_json())
    if not result or not result.is_running_event or not result.categories:
        return raw

    checked = validate.check(result, text)
    for issue in checked.issues:
        log.warning("AI check, %s: %s", url, issue)
    if not checked.has_verified_price:
        log.warning("HELD %s: no AI price passed the checks; not using the AI answer", url)
        held.append(url)
        return raw
    if raw is None and not (result.name and result.city and checked.date_ok):
        log.warning("HELD %s: name/city/date from AI not verifiable (date %s)", url, result.date)
        held.append(url)
        return None

    cats = [RawCategory(title=c.title, distance_text=f"{c.distance_km}k" if c.distance_km else None,
                        price=c.price_inr, discounted_price=c.discounted_price_inr)
            for c in checked.categories]
    if raw is None:
        raw = RawEvent(source=source, source_id=url, url=url, name=result.name,
                       start_date=result.date, city=result.city, venue=result.venue)
    raw.categories = cats
    raw.extracted_by = "ai"
    return raw


def normalize(raw: RawEvent) -> tuple[dict, list[dict]]:
    region = None if raw.is_virtual else region_for(raw.city, raw.state)
    ev = {
        "source": raw.source, "source_id": raw.source_id, "url": raw.url, "name": raw.name,
        "slug": slugify(f"{raw.name}-{raw.start_date or ''}")[:90] or slugify(raw.source_id),
        "start_date": raw.start_date, "region": region,
        "city": raw.city.strip().title() if raw.city else None,
        "state": raw.state, "venue": raw.venue, "image_url": raw.image_url,
        **dict(zip(("lat", "lon"), (raw.lat, raw.lon) if raw.lat is not None else geo.locate(raw.city, raw.state))),
        "description_html": raw.description_html, "extracted_by": raw.extracted_by,
    }
    cats = []
    for c in raw.categories:
        km = distance_km(c.distance_text, c.title)
        cats.append({
            "title": c.title or category_label(km, ""),
            "distance_km": km, "price": c.price, "discounted_price": c.discounted_price,
            "currency": c.currency,
        })
    cats = merge_price_rows(cats)
    for c in cats:
        c["label"] = category_label(c["distance_km"], c["title"])
    return ev, cats


def run_source(conn, fetcher: Fetcher, ai: AIExtractor, source, limit: int | None) -> dict:
    run_id = conn.execute("INSERT INTO scrape_runs (source, started_at) VALUES (?, ?)",
                          (source.NAME, db.now())).lastrowid
    stats = {"pages": 0, "saved": 0, "ai_before": ai.calls, "errors": 0}
    for url, page_html in source.crawl(fetcher, limit):
        stats["pages"] += 1
        try:
            raw = source.parse(url, page_html)
            if raw is not None and not raw.is_running:
                db.delete_event(conn, raw.source, raw.source_id)
                conn.commit()
                continue
            if raw is None or not raw.categories or all(c.price is None for c in raw.categories):
                raw = ai_fill(conn, ai, raw, url, page_html, source.NAME)
            if raw is None:
                continue
            ev, cats = normalize(raw)
            db.upsert_event(conn, ev, cats)
            stats["saved"] += 1
            conn.commit()
        except Exception:
            stats["errors"] += 1
            log.exception("failed to process %s", url)
    ai_calls = ai.calls - stats["ai_before"]
    conn.execute("UPDATE scrape_runs SET finished_at=?, pages=?, events_saved=?, ai_calls=?, errors=? WHERE id=?",
                 (db.now(), stats["pages"], stats["saved"], ai_calls, stats["errors"], run_id))
    conn.commit()
    log.info("%s: %d pages, %d events saved, %d AI calls, %d errors",
             source.NAME, stats["pages"], stats["saved"], ai_calls, stats["errors"])
    return stats


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, help="max pages per source (for testing)")
    ap.add_argument("--export-only", action="store_true")
    args = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

    conn = db.connect(DB_PATH)
    failed_sources = []
    if not args.export_only:
        fetcher, ai = Fetcher(), AIExtractor()
        try:
            for source in SOURCES:
                try:
                    stats = run_source(conn, fetcher, ai, source, args.limit)
                    if stats["saved"] == 0:
                        failed_sources.append(source.NAME)
                except Exception:
                    log.exception("source %s crashed", source.NAME)
                    failed_sources.append(source.NAME)
            dupes = mark_duplicates(conn)
            conn.commit()
            log.info("marked %d cross-site duplicates", dupes)
            tavily_key = os.environ.get("TAVILY_API_KEY")
            if tavily_key and website_finder.search_limit() > 0:
                finder = website_finder.WebsiteFinder(tavily_key, ai._get_client(), fetcher)
                stats = website_finder.run(conn, finder, website_finder.search_limit())
                log.info("official websites: %s", json.dumps(stats))
            else:
                log.info("official website search off (set TAVILY_API_KEY to enable)")
        finally:
            fetcher.close()

    payload = db.export_json(conn, EXPORT_PATH)
    regions: dict[str, int] = {}
    for e in payload["events"]:
        regions[e["region"]] = regions.get(e["region"], 0) + 1
    log.info("exported %d upcoming events to %s", len(payload["events"]), EXPORT_PATH)
    log.info("by region: %s", json.dumps(dict(sorted(regions.items(), key=lambda kv: -kv[1]))))
    if held:
        log.warning("%d page(s) held back because their AI answer failed the checks:\n  %s",
                    len(held), "\n  ".join(held))
    if failed_sources:
        log.error("ALERT: no events from %s - the site layout may have changed", ", ".join(failed_sources))
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
