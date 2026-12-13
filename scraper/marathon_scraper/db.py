"""SQLite storage. The website reads a JSON export of this, so no DB server is needed.
Swap for PostgreSQL later by porting these few queries."""
from __future__ import annotations

import json
import sqlite3
from datetime import date, datetime, timezone
from pathlib import Path

from marathon_scraper import geo

SCHEMA = """
CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY,
    source TEXT NOT NULL,
    source_id TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    url TEXT NOT NULL,
    name TEXT NOT NULL,
    start_date TEXT,
    region TEXT,
    city TEXT,
    state TEXT,
    venue TEXT,
    image_url TEXT,
    lat REAL,
    lon REAL,
    description_html TEXT,
    extracted_by TEXT NOT NULL,
    duplicate_of INTEGER REFERENCES events(id),
    first_seen_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    UNIQUE (source, source_id)
);
CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY,
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    title TEXT NOT NULL,
    distance_km REAL,
    price REAL,
    discounted_price REAL,
    currency TEXT NOT NULL DEFAULT 'INR',
    sort_order INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS websites (
    event_id INTEGER PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
    url TEXT,
    status TEXT NOT NULL,            -- found | none | rejected
    reason TEXT,
    checked_at TEXT NOT NULL,
    final_done INTEGER NOT NULL DEFAULT 0   -- 1 once the last search before race day has run
);
CREATE TABLE IF NOT EXISTS ai_cache (
    hash TEXT PRIMARY KEY,
    result_json TEXT,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS scrape_runs (
    id INTEGER PRIMARY KEY,
    source TEXT NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    pages INTEGER DEFAULT 0,
    events_saved INTEGER DEFAULT 0,
    ai_calls INTEGER DEFAULT 0,
    errors INTEGER DEFAULT 0
);
"""


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def connect(path: Path) -> sqlite3.Connection:
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.executescript(SCHEMA)
    cols = {r["name"] for r in conn.execute("PRAGMA table_info(events)")}
    for col in ("lat", "lon"):  # added after the first release
        if col not in cols:
            conn.execute(f"ALTER TABLE events ADD COLUMN {col} REAL")
    if "final_done" not in {r["name"] for r in conn.execute("PRAGMA table_info(websites)")}:
        conn.execute("ALTER TABLE websites ADD COLUMN final_done INTEGER NOT NULL DEFAULT 0")
        # Searches already run within 3 weeks of race day were the final one.
        conn.execute("""UPDATE websites SET final_done = 1 WHERE event_id IN (
            SELECT w.event_id FROM websites w JOIN events e ON e.id = w.event_id
            WHERE julianday(e.start_date) - julianday(date(w.checked_at)) <= 21)""")
        conn.commit()
    return conn


def upsert_event(conn: sqlite3.Connection, ev: dict, categories: list[dict]) -> int:
    ts = now()
    row = conn.execute(
        "SELECT id, slug FROM events WHERE source = ? AND source_id = ?", (ev["source"], ev["source_id"])
    ).fetchone()
    if row:
        event_id = row["id"]
        conn.execute(
            """UPDATE events SET url=?, name=?, start_date=?, region=?, city=?, state=?, venue=?,
               image_url=?, lat=?, lon=?, description_html=?, extracted_by=?, last_seen_at=? WHERE id=?""",
            (ev["url"], ev["name"], ev["start_date"], ev["region"], ev["city"], ev["state"], ev["venue"],
             ev["image_url"], ev.get("lat"), ev.get("lon"), ev["description_html"], ev["extracted_by"], ts, event_id),
        )
    else:
        slug = ev["slug"]
        n = 2
        while conn.execute("SELECT 1 FROM events WHERE slug = ?", (slug,)).fetchone():
            slug = f"{ev['slug']}-{n}"
            n += 1
        cur = conn.execute(
            """INSERT INTO events (source, source_id, slug, url, name, start_date, region, city, state,
               venue, image_url, lat, lon, description_html, extracted_by, first_seen_at, last_seen_at)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (ev["source"], ev["source_id"], slug, ev["url"], ev["name"], ev["start_date"], ev["region"],
             ev["city"], ev["state"], ev["venue"], ev["image_url"], ev.get("lat"), ev.get("lon"), ev["description_html"],
             ev["extracted_by"], ts, ts),
        )
        event_id = cur.lastrowid
    conn.execute("DELETE FROM categories WHERE event_id = ?", (event_id,))
    conn.executemany(
        """INSERT INTO categories (event_id, label, title, distance_km, price, discounted_price, currency, sort_order)
           VALUES (?,?,?,?,?,?,?,?)""",
        [(event_id, c["label"], c["title"], c["distance_km"], c["price"], c["discounted_price"],
          c["currency"], i) for i, c in enumerate(categories)],
    )
    return event_id


def delete_event(conn: sqlite3.Connection, source: str, source_id: str) -> None:
    conn.execute("DELETE FROM events WHERE source = ? AND source_id = ?", (source, source_id))


def ai_cache_get(conn: sqlite3.Connection, h: str) -> str | None:
    row = conn.execute("SELECT result_json FROM ai_cache WHERE hash = ?", (h,)).fetchone()
    return row["result_json"] if row else None


def ai_cache_put(conn: sqlite3.Connection, h: str, result_json: str | None) -> None:
    conn.execute("INSERT OR REPLACE INTO ai_cache VALUES (?,?,?)", (h, result_json, now()))


def export_json(conn: sqlite3.Connection, out: Path, stale_after_days: int = 14) -> dict:
    """Write upcoming, non-duplicate events the website shows.

    Events not seen in a recent crawl (removed from the source) are dropped after stale_after_days.
    """
    today = date.today().isoformat()
    official = {r["event_id"]: r["url"] for r in conn.execute("SELECT event_id, url FROM websites WHERE status = 'found'")}
    events = []
    for e in conn.execute(
        """SELECT * FROM events
           WHERE duplicate_of IS NULL AND region IS NOT NULL
             AND (start_date IS NULL OR start_date >= ?)
             AND julianday('now') - julianday(last_seen_at) <= ?
           ORDER BY start_date IS NULL, start_date, name""",
        (today, stale_after_days),
    ):
        cats = [dict(c) for c in conn.execute(
            """SELECT label, title, distance_km, price, discounted_price, currency
               FROM categories WHERE event_id = ? ORDER BY distance_km IS NULL, distance_km DESC, sort_order""",
            (e["id"],),
        )]
        events.append({
            "slug": e["slug"], "name": e["name"], "date": e["start_date"], "region": e["region"],
            "city": e["city"], "state": e["state"], "venue": e["venue"], "imageUrl": e["image_url"],
            **dict(zip(("lat", "lon"), (e["lat"], e["lon"]) if e["lat"] is not None
                       else geo.locate(e["city"], e["state"]))),
            "url": e["url"], "officialUrl": official.get(e["id"]), "source": e["source"], "extractedBy": e["extracted_by"],
            "descriptionHtml": e["description_html"], "lastCheckedAt": e["last_seen_at"],
            "categories": [{
                "label": c["label"], "title": c["title"], "distanceKm": c["distance_km"],
                "price": c["price"], "discountedPrice": c["discounted_price"], "currency": c["currency"],
            } for c in cats],
        })
    payload = {"generatedAt": now(), "events": events}
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(payload, ensure_ascii=False, indent=1), encoding="utf-8")
    return payload
