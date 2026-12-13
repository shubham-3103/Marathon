"""Offline tests: python -m unittest test_pipeline   (no network, no API key needed)"""
import sqlite3
import tempfile
import unittest
from pathlib import Path

import run
from marathon_scraper import db
from marathon_scraper.ai_extract import ExtractedCategory, ExtractedEvent
from marathon_scraper.models import RawEvent
from marathon_scraper import validate
from marathon_scraper.normalize import category_label, distance_km, merge_price_rows, region_for


class Normalize(unittest.TestCase):
    def test_distances(self):
        cases = {
            ("10k", "Chase 10K Timed BIB Run"): "10K",
            ("half-marathon", "Half Marathon"): "21K",
            (None, "Half Marathon 21 km"): "21K",
            (None, "21.1 KM Run"): "21K",
            ("marathon", "Full Marathon"): "42K",
            (None, "3 Km Fun Run"): "3K",
            (None, "10.5 K Timed"): "10.5K",
            (None, "50K Ultra"): "50K",
            (None, "200 MTS (6 to 7 years) Panther Pounce Run"): "200m",
            (None, "500 Meters"): "500m",
            (None, "PRE KG - 30 METER RUN"): "30m",
            (None, "Run Only Pass"): "Run Only Pass",
        }
        for (dist, title), label in cases.items():
            self.assertEqual(category_label(distance_km(dist, title), title), label, (dist, title))

    def test_regions(self):
        self.assertEqual(region_for("Gurugram"), "Delhi NCR")
        self.assertEqual(region_for("Noida", "Uttar Pradesh"), "Delhi NCR")
        self.assertEqual(region_for("jaipur"), "Jaipur")
        self.assertEqual(region_for("Bengaluru"), "Bengaluru")
        self.assertIsNone(region_for("undefined"))


class FakeAI:
    enabled = True
    calls = 0
    last_answered = False
    fail = False

    def extract(self, text, url):
        self.calls += 1
        self.last_answered = not self.fail
        if self.fail:
            return None  # e.g. quota exceeded
        return ExtractedEvent(
            name="Pink City Run", date="2027-02-07", city="Jaipur", venue="Albert Hall",
            is_running_event=True,
            categories=[
                ExtractedCategory(title="Half Marathon", distance_km=21.1, price_inr=1500, discounted_price_inr=1200,
                                  evidence="Half Marathon Rs 1500 (early bird 1200)"),
                ExtractedCategory(title="5K Fun Run", distance_km=5, price_inr=600, discounted_price_inr=None,
                                  evidence="5K Rs 600"),
            ],
        )


PAGE = ("Pink City Run, 7 Feb 2027, Albert Hall, Jaipur. Registration fees: Half Marathon: ₹1,500 "
        "(Early Bird ₹1,200). 10K: ₹900. 5K: ₹600. Kids Run: Free for children under 12.")


def cat(title, km, price, disc=None, evidence=None):
    return ExtractedCategory(title=title, distance_km=km, price_inr=price, discounted_price_inr=disc,
                             evidence=evidence)


def event(*cats, date="2027-02-07"):
    return ExtractedEvent(name="Pink City Run", date=date, city="Jaipur", venue=None,
                          is_running_event=True, categories=list(cats))


class Checks(unittest.TestCase):
    TODAY = __import__("datetime").date(2026, 12, 13)

    def run_check(self, *cats, date="2027-02-07"):
        return validate.check(event(*cats, date=date), PAGE, today=self.TODAY)

    def test_exact_quote_passes_despite_spacing_differences(self):
        r = self.run_check(cat("Half Marathon", 21.1, 1500, 1200, "Half Marathon:  ₹1,500 (Early Bird ₹1,200)"))
        self.assertEqual((r.categories[0].price_inr, r.categories[0].discounted_price_inr), (1500, 1200))
        self.assertEqual(r.issues, [])

    def test_made_up_price_is_dropped_and_event_held(self):
        # page says 5K is ₹600; AI claims ₹650 and quotes something that isn't on the page
        r = self.run_check(cat("5K", 5, 650, None, "5K: ₹650"))
        self.assertIsNone(r.categories[0].price_inr)
        self.assertFalse(r.has_verified_price)

    def test_real_quote_but_wrong_price_is_dropped(self):
        r = self.run_check(cat("5K", 5, 650, None, "5K: ₹600"))
        self.assertIsNone(r.categories[0].price_inr)

    def test_price_without_quote_is_dropped(self):
        r = self.run_check(cat("10K", 10, 900, None, None))
        self.assertFalse(r.has_verified_price)

    def test_free_needs_the_word_free(self):
        ok = self.run_check(cat("Kids Run", 1, 0, None, "Kids Run: Free for children under 12"))
        self.assertEqual(ok.categories[0].price_inr, 0)
        bad = self.run_check(cat("10K", 10, 0, None, "10K: ₹900"))
        self.assertIsNone(bad.categories[0].price_inr)

    def test_offer_not_below_regular_is_dropped(self):
        r = self.run_check(cat("Half", 21.1, 1200, 1500, "Half Marathon: ₹1,500 (Early Bird ₹1,200)"))
        self.assertEqual((r.categories[0].price_inr, r.categories[0].discounted_price_inr), (1200, None))

    def test_out_of_range_values_are_dropped(self):
        page_note = "Prize money ₹50000 for the winner"
        r = validate.check(event(cat("Half", 21.1, 50000, None, page_note), cat("Ultra", 999, 600, None, "5K: ₹600")),
                           PAGE + " " + page_note, today=self.TODAY)
        self.assertIsNone(r.categories[0].price_inr)
        self.assertIsNone(r.categories[1].distance_km)

    def test_date_must_be_upcoming_and_on_page(self):
        good = cat("5K", 5, 600, None, "5K: ₹600")
        self.assertTrue(self.run_check(good).date_ok)
        self.assertFalse(self.run_check(good, date="2026-01-07").date_ok)   # in the past
        self.assertFalse(self.run_check(good, date="2027-03-21").date_ok)   # day 21 not on page
        self.assertFalse(self.run_check(good, date=None).date_ok)


class MergeRows(unittest.TestCase):
    def row(self, title, km, price, disc=None):
        return {"title": title, "distance_km": km, "price": price, "discounted_price": disc, "currency": "INR"}

    def test_early_bird_and_regular_rows_merge(self):
        rows = [self.row("3K Run - Early Bird", 3, 719.2), self.row("3K Run - Regular", 3, 899),
                self.row("10K Run", 10, 1399), self.row("10K Run", 10, 1119.2)]
        out = merge_price_rows(rows)
        self.assertEqual([(r["title"], r["price"], r["discounted_price"]) for r in out],
                         [("3K Run", 899, 719.2), ("10K Run", 1399, 1119.2)])

    def test_different_tiers_stay_separate(self):
        rows = [self.row("5 KM Green Run (GROVE)", 5, 249), self.row("5 KM Green Run (FOREST)", 5, 799)]
        self.assertEqual(len(merge_price_rows(rows)), 2)

    def test_three_prices_are_not_guessed(self):
        rows = [self.row("5K Early Bird", 5, 500), self.row("5K Regular", 5, 700), self.row("5K Late", 5, 900)]
        self.assertEqual(len(merge_price_rows(rows)), 3)

    def test_identical_duplicates_collapse(self):
        rows = [self.row("India Green Run - 3K", 3, 500), self.row("India Green Run - 3K", 3, 500)]
        self.assertEqual([(r["price"], r["discounted_price"]) for r in merge_price_rows(rows)], [(500, None)])


class AIFallback(unittest.TestCase):
    def test_fills_missing_prices_and_caches(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d:
            conn = db.connect(Path(d) / "t.db")
            self.addCleanup(conn.close)
            raw = RawEvent(source="x", source_id="1", url="https://example.com/e", name="Pink City Run",
                           start_date="2027-02-07", city="Jaipur",
                           description_html="<p>Registration: Half Marathon Rs 1500 (early bird 1200), 5K Rs 600</p>" * 3)
            ai = FakeAI()
            # a temporary failure must not be cached: the next run retries
            ai.fail = True
            self.assertIs(run.ai_fill(conn, ai, raw, raw.url, "", "x"), raw)
            ai.fail, ai.calls = False, 0
            out = run.ai_fill(conn, ai, raw, raw.url, "", "x")
            self.assertEqual(out.extracted_by, "ai")
            ev, cats = run.normalize(out)
            self.assertEqual(ev["region"], "Jaipur")
            self.assertEqual([c["label"] for c in cats], ["21K", "5K"])
            self.assertEqual(cats[0]["discounted_price"], 1200)
            # same page again -> served from cache, no second API call
            raw.categories = []
            run.ai_fill(conn, ai, raw, raw.url, "", "x")
            self.assertEqual(ai.calls, 1)

    def test_made_up_prices_are_never_saved(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d:
            conn = db.connect(Path(d) / "t.db")
            self.addCleanup(conn.close)
            raw = RawEvent(source="x", source_id="2", url="https://example.com/f", name="Quiet Run",
                           start_date="2027-02-07", city="Jaipur",
                           description_html="<p>Quiet Run in Jaipur. Registration opening soon, stay tuned!</p>" * 3)
            run.held.clear()
            out = run.ai_fill(conn, FakeAI(), raw, raw.url, "", "x")  # FakeAI invents ₹1500/₹600
            self.assertIs(out, raw)
            self.assertEqual(out.categories, [])
            self.assertEqual(out.extracted_by, "structured")
            self.assertEqual(run.held, [raw.url])

    def test_new_event_from_ai_needs_a_verifiable_date(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d:
            conn = db.connect(Path(d) / "t.db")
            self.addCleanup(conn.close)
            page = ("<p>Pink City Run, Jaipur. Registration is open now for runners of all ages.</p>"
                    "<p>Half Marathon Rs 1500 (early bird 1200), 5K Rs 600</p>")  # prices proven, no date
            run.held.clear()
            self.assertIsNone(run.ai_fill(conn, FakeAI(), None, "https://example.com/g", page, "x"))
            self.assertEqual(len(run.held), 1)

    def test_export_skips_past_and_unknown_region(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d:
            conn = db.connect(Path(d) / "t.db")
            self.addCleanup(conn.close)
            base = dict(source="x", url="u", image_url=None, description_html=None, extracted_by="structured",
                        city="Jaipur", state=None, venue=None)
            db.upsert_event(conn, {**base, "source_id": "a", "slug": "a", "name": "Future", "start_date": "2099-01-01", "region": "Jaipur"}, [])
            db.upsert_event(conn, {**base, "source_id": "b", "slug": "b", "name": "Past", "start_date": "2000-01-01", "region": "Jaipur"}, [])
            db.upsert_event(conn, {**base, "source_id": "c", "slug": "c", "name": "Virtual", "start_date": "2099-01-01", "region": None}, [])
            payload = db.export_json(conn, Path(d) / "out.json")
            self.assertEqual([e["name"] for e in payload["events"]], ["Future"])


class GeminiExtractor(unittest.TestCase):
    """Runs the real AIExtractor code against a stand-in Gemini client (no network)."""

    def _extractor(self, response_text):
        from types import SimpleNamespace
        from unittest import mock
        from marathon_scraper.ai_extract import AIExtractor
        with mock.patch.dict("os.environ", {"GEMINI_API_KEY": "test"}):
            ai = AIExtractor()
        self.sent = {}

        def generate_content(**kwargs):
            self.sent = kwargs
            return SimpleNamespace(text=response_text, candidates=[], prompt_feedback=None)

        ai.client = SimpleNamespace(models=SimpleNamespace(generate_content=generate_content))
        return ai

    def test_parses_valid_json(self):
        ai = self._extractor('{"name":"Pink City Run","date":"2027-02-07","city":"Jaipur","venue":null,'
                             '"is_running_event":true,"categories":[{"title":"10K","distance_km":10,'
                             '"price_inr":800,"discounted_price_inr":null}]}')
        r = ai.extract("page text", "https://example.com")
        self.assertTrue(ai.last_answered)
        self.assertEqual(r.categories[0].price_inr, 800)
        cfg = self.sent["config"]
        self.assertEqual(cfg.response_mime_type, "application/json")
        self.assertIn("categories", cfg.response_json_schema["properties"])

    def test_invalid_json_is_not_an_answer(self):
        ai = self._extractor('{"name": "half an answer"')
        self.assertIsNone(ai.extract("page text", "https://example.com"))
        self.assertFalse(ai.last_answered)


class Duplicates(unittest.TestCase):
    def _db(self, events):
        d = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(d.cleanup)
        conn = db.connect(Path(d.name) / "t.db")
        self.addCleanup(conn.close)
        for source, sid, name, lat in events:
            raw = RawEvent(source=source, source_id=sid, url=f"https://e.com/{sid}", name=name,
                           start_date="2099-01-03", city="Pune", state="Maharashtra", lat=lat, lon=73.82)
            db.upsert_event(conn, *run.normalize(raw))
        from marathon_scraper import dedupe
        dedupe.mark_duplicates(conn)
        return [r["name"] for r in conn.execute("SELECT name FROM events WHERE duplicate_of IS NULL ORDER BY id")]

    def test_same_site_relisting_is_hidden(self):
        left = self._db([("ir", "1", "Kranti Jyoti Women's Run 2027", 18.553),
                         ("ir", "2", "KrantiJyoti Women's Run 2027", 18.553)])
        self.assertEqual(left, ["KrantiJyoti Women's Run 2027"])  # newest listing kept on a tie

    def test_same_site_needs_same_venue(self):
        left = self._db([("ir", "1", "Pune City Run", 18.55), ("ir", "2", "Pune City Run", 18.70)])
        self.assertEqual(len(left), 2)

    def test_different_races_same_venue_stay(self):
        left = self._db([("ir", "1", "Pune Women's Run", 18.553), ("ir", "2", "Pune Kids Dash", 18.553)])
        self.assertEqual(len(left), 2)


class OfficialWebsite(unittest.TestCase):
    from marathon_scraper import website_finder as wf
    from types import SimpleNamespace as N

    PAGE = "<html><title>India Green Run 2027</title><p>Register for India Green Run, 31 Jan 2027</p></html>"
    RESULTS = [
        {"url": "https://www.racesindia.com/races/india-green-run/2027", "title": "listing"},
        {"url": "https://www.greenmarathon.in", "title": "SBI Green Marathon"},
        {"url": "https://www.indiagreenrun.com/about-us", "title": "India Green Run"},
    ]

    def _finder(self, gemini_answer, results=RESULTS, page=PAGE, status=200):
        N = self.N
        http = N(post=lambda *a, **k: N(status_code=status, text="", json=lambda: {"results": results}))
        gemini = None if gemini_answer is None else N(models=N(generate_content=lambda **k: N(text=gemini_answer)))
        fetcher = N(get=lambda url, retries=1: page)
        return self.wf.WebsiteFinder("key", gemini, fetcher, http=http)

    def _find(self, *a, **k):
        return self._finder(*a, **k).find("India Green Run 2027", "2027-01-31", "Jaipur", "Rajasthan")

    def test_gemini_pick_numbers_after_blocked_removed(self):
        # racesindia is dropped, so result 2 is indiagreenrun; own domain -> home page
        self.assertEqual(self._find("2")[:2], ("found", "https://www.indiagreenrun.com/"))

    def test_gemini_none(self):
        self.assertEqual(self._find("NONE")[0], "none")

    def test_similar_race_page_rejected(self):
        page = "<p>SBI Green Marathon Jaipur 2027, run green</p>"  # lacks "india"
        self.assertEqual(self._find("1", page=page)[0], "rejected")

    def test_without_gemini_only_race_named_domain(self):
        self.assertEqual(self._find(None)[:2], ("found", "https://www.indiagreenrun.com/"))
        only_other = [{"url": "https://www.greenmarathon.in", "title": "x"}]
        self.assertEqual(self._find(None, results=only_other)[0], "none")

    def test_tavily_out_of_credits_stops_quietly(self):
        f = self._finder("1", status=432)
        self.assertIsNone(f.find("India Green Run 2027", "2027-01-31", "Jaipur", "Rajasthan"))
        self.assertTrue(f.stopped)

    def test_blocklist_and_query(self):
        self.assertTrue(self.wf.blocked("https://in.bookmyshow.com/x"))
        self.assertFalse(self.wf.blocked("https://indiagreenrun.com"))
        self.assertEqual(self.wf.search_query("Prayagraj Half Marathon 2027 - 6th Edition", "2027-02-14", "Prayagraj"),
                         '"Prayagraj Half Marathon" 2027 Prayagraj')

    def test_only_new_races_are_searched(self):
        d = tempfile.TemporaryDirectory(ignore_cleanup_errors=True); self.addCleanup(d.cleanup)
        conn = db.connect(Path(d.name) / "t.db"); self.addCleanup(conn.close)
        ids = {}
        for sid, name in [("1", "Old Found Run"), ("2", "Old Notfound Run"), ("3", "Brand New Run")]:
            raw = RawEvent(source="ir", source_id=sid, url=f"https://e.com/{sid}", name=name,
                           start_date="2099-01-03", city="Pune", state="Maharashtra")
            ids[name] = db.upsert_event(conn, *run.normalize(raw))
        # checked long ago: must still not be searched again
        conn.execute("INSERT INTO websites VALUES (?, 'https://oldfound.in', 'found', '', '2000-01-01', 0)", (ids["Old Found Run"],))
        conn.execute("INSERT INTO websites VALUES (?, NULL, 'none', '', '2000-01-01', 0)", (ids["Old Notfound Run"],))
        searched = []
        f = self.N(stopped=False, from_listing=lambda *a: None,
                   find=lambda name, *a: searched.append(name) or ("none", None, "x"))
        self.wf.run(conn, f, 40)
        self.assertEqual(searched, ["Brand New Run"])
        self.wf.run(conn, f, 40)  # next day: nothing left to search
        self.assertEqual(searched, ["Brand New Run"])

    def test_one_final_search_three_weeks_before(self):
        from datetime import date, timedelta
        d = tempfile.TemporaryDirectory(ignore_cleanup_errors=True); self.addCleanup(d.cleanup)
        conn = db.connect(Path(d.name) / "t.db"); self.addCleanup(conn.close)
        soon = (date.today() + timedelta(days=10)).isoformat()
        ids = {}
        for sid, name, day in [("1", "Soon Notfound Run", soon), ("2", "Soon Found Run", soon),
                               ("3", "Far Notfound Run", "2099-01-03"), ("4", "Soon Done Run", soon)]:
            raw = RawEvent(source="ir", source_id=sid, url=f"https://e.com/{sid}", name=name,
                           start_date=day, city="Pune", state="Maharashtra")
            ids[name] = db.upsert_event(conn, *run.normalize(raw))
        for name, status, final in [("Soon Notfound Run", "none", 0), ("Soon Found Run", "found", 0),
                                    ("Far Notfound Run", "rejected", 0), ("Soon Done Run", "none", 1)]:
            conn.execute("INSERT INTO websites VALUES (?, NULL, ?, '', '2000-01-01', ?)", (ids[name], status, final))
        searched = []
        f = self.N(stopped=False, from_listing=lambda *a: None,
                   find=lambda name, *a: searched.append(name) or ("none", None, "x"))
        self.wf.run(conn, f, 40)
        self.assertEqual(searched, ["Soon Notfound Run"])  # only the not-found race close to race day
        self.wf.run(conn, f, 40)
        self.assertEqual(searched, ["Soon Notfound Run"])  # and only once

    def test_new_race_already_close_gets_single_search(self):
        from datetime import date, timedelta
        d = tempfile.TemporaryDirectory(ignore_cleanup_errors=True); self.addCleanup(d.cleanup)
        conn = db.connect(Path(d.name) / "t.db"); self.addCleanup(conn.close)
        raw = RawEvent(source="ir", source_id="1", url="https://e.com/1", name="Late Added Run",
                       start_date=(date.today() + timedelta(days=5)).isoformat(), city="Pune", state="Maharashtra")
        db.upsert_event(conn, *run.normalize(raw))
        searched = []
        f = self.N(stopped=False, from_listing=lambda *a: None,
                   find=lambda name, *a: searched.append(name) or ("none", None, "x"))
        self.wf.run(conn, f, 40); self.wf.run(conn, f, 40)
        self.assertEqual(searched, ["Late Added Run"])

    def test_listing_link_checked_first(self):
        f = self._finder(None)
        desc = "<p>Join us! https://chat.whatsapp.com/abc and https://www.indiagreenrun.com.</p>"
        self.assertEqual(f.from_listing(desc, "India Green Run 2027", "2027-01-31")[0], "https://www.indiagreenrun.com/")
        self.assertIsNone(f.from_listing("https://bit.ly/x", "India Green Run 2027", "2027-01-31"))


class Coordinates(unittest.TestCase):
    def test_town_lookup(self):
        from marathon_scraper import geo
        lat, lon = geo.locate("Jaitaran", "Rajasthan")
        self.assertAlmostEqual(lat, 26.2, places=1)
        self.assertAlmostEqual(lon, 73.9, places=1)
        self.assertIsNotNone(geo.locate("Gurgaon", "Haryana")[0])  # old name still found
        self.assertEqual(geo.locate("Nowhereville", "Goa"), (None, None))
        self.assertEqual(geo.locate(None, None), (None, None))

    def test_source_coordinates_must_be_in_india(self):
        from marathon_scraper.sources.indiarunning import _coords
        self.assertEqual(_coords("19.14", 72.99), (19.14, 72.99))
        self.assertEqual(_coords(0, 0), (None, None))
        self.assertEqual(_coords(None, "x"), (None, None))

    def test_export_includes_coordinates_with_town_fallback(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d:
            conn = db.connect(Path(d) / "t.db")
            self.addCleanup(conn.close)
            for sid, lat in (("a", 26.45), ("b", None)):
                raw = RawEvent(source="x", source_id=sid, url=f"https://e.com/{sid}", name=f"Run {sid}",
                               start_date="2099-01-01", city="Ajmer", state="Rajasthan", lat=lat,
                               lon=74.6 if lat else None)
                ev, cats = run.normalize(raw)
                db.upsert_event(conn, ev, cats)
            out = db.export_json(conn, Path(d) / "o.json")["events"]
            by = {e["name"]: e for e in out}
            self.assertEqual((by["Run a"]["lat"], by["Run a"]["lon"]), (26.45, 74.6))  # venue wins
            self.assertAlmostEqual(by["Run b"]["lat"], 26.45, places=1)               # town fallback


if __name__ == "__main__":
    unittest.main()
