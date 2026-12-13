# Marathon Finder India

Pick a city → see upcoming marathons → open one to see every category (5K, 10K, 21K, 42K, fun runs, ultras) with its price.
Data is collected automatically every day. Nothing is entered by hand.

```
GitHub Actions cron schedule "30 0 * * *" (daily 06:00 IST, runs on GitHub's servers)
  └─ scraper/run.py
       1. discover   sitemap.xml of each source → event URLs
       2. fetch      polite: obeys robots.txt, 1.5 s between requests, retries
       3. extract    structured page data first; Gemini reads the page if prices are missing
       4. normalize  Gurugram/Noida/… → "Delhi NCR"; "Half Marathon" → 21K; cycling etc. dropped
       5. dedupe     same race on two sites → keep the one with more price data
       6. save       data/marathons.db (SQLite)
       7. export     web/data/marathons.json
  └─ commits the data → Vercel redeploys the site
web/  Next.js 16 + Tailwind, every page pre-rendered from the JSON (fast, free hosting)
```

## Run it locally

Scraper (Python 3.12):

```powershell
cd scraper
py -3.12 -m venv .venv
.venv\Scripts\pip install -r requirements.txt
.venv\Scripts\python run.py            # full crawl, ~4 min
.venv\Scripts\python run.py --limit 10 # quick test
.venv\Scripts\python -m unittest test_pipeline
```

Website:

```powershell
cd web
npm install
npm run dev     # http://localhost:3000
```

## AI fallback (optional)

When a page has no structured prices, the scraper sends the page text to Google Gemini
(`gemini-3.5-flash-lite` by default) and gets back categories and prices as JSON matching a fixed
schema, which is validated before use. Answers are cached by page content, so unchanged pages are
never sent twice; failed calls (quota, network) are not cached and are retried on the next run.
Choose another model with `MARATHON_AI_MODEL`, e.g. `gemini-3.8-flash` for harder pages.

Every AI answer is checked before use (`scraper/marathon_scraper/validate.py`):
- **Proof check:** for each price Gemini must quote the page text that states it. The quote must really
  be on the page and contain that exact number (₹0 needs the word "free"); otherwise the price is dropped.
- **Sanity rules:** prices ₹0–25,000, offer price below the regular price, distances 30 m–250 km.
- **Hold-back:** if no price survives, the AI answer isn't used, and the run log lists the page as held.
  For an event known only from AI, the date must also be upcoming and written on the page.

Regular and early-bird rows for the same race (from any source) are merged into one row.

Key: create one in [Google AI Studio](https://aistudio.google.com/apikey).
- **Locally:** put it in `marathon-finder/.env` as `GEMINI_API_KEY=your-key` (create the file with
  that one line if it's missing). `run.py` loads this file automatically. `.env` is in `.gitignore`,
  so it is never committed.
- **GitHub (daily run):** add a `GEMINI_API_KEY` repository secret. There is no `.env` on GitHub; a real
  environment variable always takes priority over `.env`.

Without a key the scraper still works; it just skips those pages. Note: on Google's free tier, the prompts you send may be used to
improve Google's products; that's fine for public event pages.

## Races near any town

Searching a town with no race of its own (e.g. Jaitaran) offers "Races near Jaitaran": `/near?town=…`
lists races by straight-line distance, or from the visitor's own location (kept in the browser only).

- Race locations: venue coordinates from the source page; if missing, the town's coordinates.
- Town list: `web/public/towns.json`, ~7,000 Indian places with 1,000+ people, from
  [GeoNames](https://www.geonames.org/) (CC BY 4.0, credited in the site footer). Rebuild rarely with
  `python scraper/build_towns.py`.

## Official race websites

"Register now" opens the race's own website when one is found and checked, otherwise its IndiaRunning page.
The daily run (`marathon_scraper/website_finder.py`) looks for one per race:

1. Free: website links the organiser wrote in the race description.
2. For the rest (up to `MARATHON_SITE_SEARCH_LIMIT`, default 40 a day): a Tavily web search
   (`TAVILY_API_KEY`, free plan ~1,000 searches a month), then Gemini picks the official site from those
   results by number. Without Gemini, only a site whose address is the race's name is accepted.

A link is only used if it is one of the search results (the AI picks a number, so it can't invent an address), isn't a ticketing,
listing, news or social site, and the page itself names the race and its year. Results are stored in the
`websites` table. A race is searched when it first appears. If no website was found, it gets one final
search 3 weeks before race day (organisers often put their site up late), then never again. Races with a
website found are never searched again.

## Deploy (fully automated)

1. Push this folder to a GitHub repository.
2. Import the repo on [Vercel](https://vercel.com) with **Root Directory = `web`**.
3. (Optional) Add the `GEMINI_API_KEY` secret in GitHub → Settings → Secrets → Actions.
4. The workflow in `.github/workflows/scrape.yml` runs daily, commits new data, and Vercel rebuilds.
   If a source suddenly returns nothing, the run fails and GitHub emails you; the site keeps the last good data.

## Sources

| Source | Status | How |
|---|---|---|
| indiarunning.com | ✅ active | sitemap + event-page JSON; robots.txt allows `/events/*` |
| allevents.in | ⏳ not added | forbids scraping; has an official API (needs a key) |
| ahotu.com | ❌ skipped | blocks automated access |
| townscript.com | ❌ shut down | |

Add a source: create `scraper/marathon_scraper/sources/<name>.py` with `NAME`, `crawl()` and `parse()`,
then add it to `SOURCES`. A `parse()` that returns no categories triggers the AI fallback automatically.

Before adding any site, check its robots.txt and terms of service. Don't add sites that forbid
scraping or that block bots.
