"""Each source module exposes NAME, crawl(fetcher, limit) -> (url, html) pairs, and parse(url, html).

To add a source: create a module with those three, then list it in SOURCES.
A parse() that returns an event with no categories triggers the AI fallback automatically,
so a new site can start with a minimal parse() (name/date/city) and let AI read the prices.
"""
from . import indiarunning

SOURCES = [indiarunning]
