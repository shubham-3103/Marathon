# Marathon Finder India

Pick a city → see upcoming marathons → open one to see every category (5K, 10K, 21K, 42K, fun runs, ultras) with its price.
Filter by distance, month and entry price, sort by date or price (low → high, high → low), find races near any
town, and register on the race's own website when it has one.
Data is collected automatically every day. Nothing is entered by hand.

```
GitHub Actions cron schedule "17 0 * * *" (daily 05:47 IST, with an 08:47 IST backup run; runs on GitHub's servers)
  └─ scraper/run.py
       1. discover   sitemap.xml of each source → event URLs
       2. fetch      polite: obeys robots.txt, 1.5 s between requests, retries
       3. extract    structured page data first; Gemini reads the page if prices are missing
       4. normalize  Gurugram/Noida/… → "Delhi NCR"; "Half Marathon" → 21K; cycling etc. dropped
       5. dedupe     same race listed twice → keep the one with more price data
       6. save       data/marathons.db (SQLite)
       7. websites   find each new race's official website (Tavily search + Gemini pick)
       8. export     web/data/marathons.json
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

Gemini is also used to pick official race websites (see below).

Without a key the scraper still works; it just skips those pages. Note: on Google's free tier, the prompts you send may be used to
improve Google's products; that's fine for public event pages.

## Duplicate races

The same race can be listed twice: on two sites, or twice on one site by its organiser (e.g.
"Kranti Jyoti Women's Run" and "KrantiJyoti Women's Run"). `marathon_scraper/dedupe.py` hides the extra one:

- **Two sites:** same date, same city and a near-identical name.
- **Same site:** also needs the same venue (within ~1 km), because hiding a listing from its own site needs
  stronger proof. Names are compared with and without spaces.
- Kept: the listing with more prices; on a tie, the newest one (organisers re-list to fix mistakes).

## Races near any town

Searching a town with no race of its own (e.g. Jaitaran) offers "Races near Jaitaran": `/near?town=…`
lists races by straight-line distance, or from the visitor's own location (kept in the browser only).

- Race locations: venue coordinates from the source page; if missing, the town's coordinates.
- Town list: `web/public/towns.json`, ~7,000 Indian places with 1,000+ people, from
  [GeoNames](https://www.geonames.org/) (CC BY 4.0; credited here and in the `source` field of `towns.json`). Rebuild rarely with
  `python scraper/build_towns.py`.

## Official race websites

"Register now" opens the race's own website when one was found and checked; otherwise it opens the race's
IndiaRunning page. The button looks the same either way. Done in `marathon_scraper/website_finder.py`, results
in the `websites` table, exported as `officialUrl`.

**How a website is found**

1. **Free first:** website links the organiser wrote in the race's own description are checked.
2. **Search:** a [Tavily](https://tavily.com) web search for the race name, year and city. Ticketing, listing,
   news and social sites are excluded.
3. **Pick:** Gemini chooses the official site from those results *by number*, so it can't invent an address.
   It must skip other races with similar names. If Gemini is unavailable, only a site whose address is the
   race's name (e.g. `indiagreenrun.com`) is accepted.
4. **Check:** the scraper opens the page (obeying robots.txt). It's used only if the page names the race (every
   name word) and the race year. On a race's own domain, the home page is linked.

**When races are searched** (keeps Tavily within its free plan)

| Race | Searched |
|---|---|
| New race | once, when it first appears |
| Website found | never again |
| Nothing found | one final search 3 weeks before race day, then never again |
| Added less than 3 weeks before race day | once only (that search is the final one) |

So each race uses at most 2 searches. At most `MARATHON_SITE_SEARCH_LIMIT` searches run a day (default 40).

**Setup:** get a free key at [tavily.com](https://tavily.com) (~1,000 searches a month, no card).
- Locally: add `TAVILY_API_KEY=your-key` to `marathon-finder/.env`.
- GitHub: add a `TAVILY_API_KEY` repository secret (the workflow passes it to the scraper).

Without the key, or when the month's free searches run out, the search is skipped for that day and races that
weren't searched are tried on a later run. The site keeps working, with the IndiaRunning link for those races.

To block another site from being picked (e.g. a new ticketing platform), add its domain to `BLOCKED` in
`website_finder.py`.

## Deploy (fully automated)

1. Push this folder to a GitHub repository.
2. Import the repo on [Vercel](https://vercel.com) with **Root Directory = `web`**.
3. (Optional) Add the `GEMINI_API_KEY` and `TAVILY_API_KEY` secrets in GitHub → Settings → Secrets → Actions.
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
