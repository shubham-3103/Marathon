"""AI fallback: read an event page's text and return structured categories + prices.

Uses Google Gemini. Used only when a source has no clean structured data (or it has no prices).
Needs a Gemini API key in GEMINI_API_KEY (or GOOGLE_API_KEY). Without a key it is skipped.
"""
from __future__ import annotations

import hashlib
import html
import logging
import os
import re

from google import genai
from google.genai import errors, types
from pydantic import BaseModel, Field, ValidationError

log = logging.getLogger(__name__)

# gemini-3.5-flash-lite: Google's low-cost model for simple data extraction (has a free tier).
# Switch to e.g. gemini-3.8-flash with MARATHON_AI_MODEL if extraction quality needs a boost.
MODEL = os.environ.get("MARATHON_AI_MODEL", "gemini-3.5-flash-lite")
MAX_INPUT_CHARS = 60_000


class ExtractedCategory(BaseModel):
    title: str = Field(description="Category name as written on the page, e.g. 'Half Marathon (21.1K)'")
    distance_km: float | None = Field(description="Race distance in km; null if not stated")
    price_inr: float | None = Field(description="Regular registration price in INR; null if not stated")
    discounted_price_inr: float | None = Field(
        description="Current early-bird/discounted price in INR if the page states one, else null")
    evidence: str | None = Field(
        default=None,
        description="The exact text copied character-for-character from the page that states this "
                    "category's price(s). Null if the page gives no price for it.")


class ExtractedEvent(BaseModel):
    name: str | None
    date: str | None = Field(description="Race date as YYYY-MM-DD, or null")
    city: str | None
    venue: str | None
    is_running_event: bool = Field(description="False if this page is not a running race")
    categories: list[ExtractedCategory]


SYSTEM = (
    "You extract running-race registration details from Indian event web pages. "
    "Report only what the page states; never guess prices or distances. "
    "Prices are per participant in INR. Include every race category (5K, 10K, half, full, "
    "fun runs, ultras, kids runs). If the page lists both a regular and an early-bird price for a "
    "category, return ONE entry for it: the regular price in price_inr and the early-bird one in "
    "discounted_price_inr. Never calculate a price (e.g. from '40% off'); only copy stated amounts. "
    "For every price, copy the exact page text that states it into evidence."
)

# Bump when the answer format changes, so answers cached in the old format are extracted again.
SCHEMA_VERSION = 2


def html_to_text(raw_html: str) -> str:
    text = re.sub(r"(?is)<(script|style|noscript)[^>]*>.*?</\1>", " ", raw_html)
    text = re.sub(r"(?i)<br\s*/?>|</p>|</li>|</tr>|</h\d>", "\n", text)
    text = re.sub(r"<[^>]+>", " ", text)
    text = html.unescape(text)
    text = re.sub(r"[ \t\r\f\v]+", " ", text)
    return re.sub(r"\n\s*\n+", "\n", text).strip()


def content_hash(text: str) -> str:
    # includes the model name, so switching models re-extracts instead of reusing old answers
    return hashlib.sha256(f"{MODEL}\nv{SCHEMA_VERSION}\n{text}".encode()).hexdigest()


class AIExtractor:
    def __init__(self):
        self.client: genai.Client | None = None
        self.enabled = os.environ.get("MARATHON_AI_DISABLED") != "1" and bool(
            os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY"))
        if not self.enabled:
            log.info("AI extraction off (set GEMINI_API_KEY to enable)")
        self.calls = 0
        self.last_answered = False

    def _get_client(self) -> genai.Client | None:
        if self.client is None and self.enabled:
            try:
                self.client = genai.Client()
            except Exception as e:
                log.warning("AI extraction disabled: %s", e)
                self.enabled = False
        return self.client

    def extract(self, page_text: str, url: str) -> ExtractedEvent | None:
        """Returns the extraction, or None. last_answered is True only when Gemini gave a valid
        answer, so temporary failures (quota, network) are not cached and get retried next run."""
        self.last_answered = False
        client = self._get_client()
        if client is None:
            return None
        if len(page_text) > MAX_INPUT_CHARS:
            log.warning("page %s is %d chars; sending first %d", url, len(page_text), MAX_INPUT_CHARS)
            page_text = page_text[:MAX_INPUT_CHARS]
        try:
            resp = client.models.generate_content(
                model=MODEL,
                contents=f"Source URL: {url}\n\n<page>\n{page_text}\n</page>",
                config=types.GenerateContentConfig(
                    system_instruction=SYSTEM,
                    response_mime_type="application/json",
                    response_json_schema=ExtractedEvent.model_json_schema(),
                ),
            )
        except errors.ClientError as e:
            # Gemini reports a bad key as 400 INVALID_ARGUMENT "API key not valid", not 401
            if e.code in (401, 403) or "api key" in (e.message or "").lower():
                log.error("AI extraction disabled: Gemini rejected the API key (%s)", e.message)
                self.enabled = False
            elif e.code == 429:
                log.warning("Gemini rate limit/quota hit on %s; will retry next run", url)
            elif e.code == 404:
                log.error("AI extraction disabled: model %r not found - set MARATHON_AI_MODEL", MODEL)
                self.enabled = False
            else:
                log.warning("Gemini error %s on %s: %s", e.code, url, e.message)
            return None
        except errors.ServerError as e:
            log.warning("Gemini server error %s on %s; will retry next run", e.code, url)
            return None
        except Exception as e:  # network errors (the SDK's own HTTP client), timeouts, etc.
            log.warning("Gemini call failed on %s: %s: %s", url, type(e).__name__, e)
            return None
        self.calls += 1
        if not resp.text:
            reason = resp.candidates[0].finish_reason if resp.candidates else resp.prompt_feedback
            log.warning("Gemini returned no answer for %s (%s)", url, reason)
            return None
        try:
            result = ExtractedEvent.model_validate_json(resp.text)
            self.last_answered = True
            return result
        except ValidationError as e:
            log.warning("Gemini returned invalid JSON for %s: %s", url, e.errors()[:2])
            return None
