"""Polite HTTP fetcher: obeys robots.txt, rate-limits per host, retries transient errors."""
from __future__ import annotations

import logging
import time
import urllib.robotparser
from urllib.parse import urlparse

import httpx

log = logging.getLogger(__name__)

USER_AGENT = "MarathonFinderBot/0.1 (+https://github.com/your-org/marathon-finder)"


class RobotsDisallowed(Exception):
    pass


class Fetcher:
    def __init__(self, delay_seconds: float = 1.5, timeout: float = 30.0):
        self.delay = delay_seconds
        self.client = httpx.Client(
            headers={"User-Agent": USER_AGENT, "Accept-Language": "en-IN,en;q=0.9"},
            timeout=timeout,
            follow_redirects=True,
        )
        self._robots: dict[str, urllib.robotparser.RobotFileParser] = {}
        self._last_hit: dict[str, float] = {}

    def _robots_for(self, url: str) -> urllib.robotparser.RobotFileParser:
        p = urlparse(url)
        base = f"{p.scheme}://{p.netloc}"
        if base not in self._robots:
            rp = urllib.robotparser.RobotFileParser()
            try:
                r = self.client.get(base + "/robots.txt")
                rp.parse(r.text.splitlines() if r.status_code == 200 else [])
            except httpx.HTTPError:
                rp.parse([])  # unreachable robots.txt -> treat as allow-all
            self._robots[base] = rp
        return self._robots[base]

    def allowed(self, url: str) -> bool:
        return self._robots_for(url).can_fetch(USER_AGENT, url)

    def _throttle(self, url: str) -> None:
        host = urlparse(url).netloc
        crawl_delay = self._robots_for(url).crawl_delay(USER_AGENT)
        wait = max(self.delay, float(crawl_delay or 0))
        elapsed = time.monotonic() - self._last_hit.get(host, 0)
        if elapsed < wait:
            time.sleep(wait - elapsed)
        self._last_hit[host] = time.monotonic()

    def get(self, url: str, retries: int = 3) -> str:
        if not self.allowed(url):
            raise RobotsDisallowed(url)
        for attempt in range(1, retries + 1):
            self._throttle(url)
            try:
                r = self.client.get(url)
                if r.status_code in (429, 500, 502, 503, 504):
                    raise httpx.HTTPStatusError("retryable", request=r.request, response=r)
                r.raise_for_status()
                return r.text
            except httpx.HTTPError as e:
                if attempt == retries:
                    raise
                log.warning("fetch %s failed (%s), retry %d", url, e, attempt)
                time.sleep(2 ** attempt)
        raise RuntimeError("unreachable")

    def close(self) -> None:
        self.client.close()
