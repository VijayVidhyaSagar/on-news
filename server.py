#!/usr/bin/env python3
"""ON News - a tiny, dependency-free news + RSS server.

The frontend is a static site. This process does two jobs:

1. Serves the static files in this directory.
2. Fetches and normalises the RSS feeds listed in feeds.json at /api/news.

Run it with:  python3 server.py
"""

from __future__ import annotations

import hashlib
import html
import json
import os
import re
import socket
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from html.parser import HTMLParser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
CONFIG_PATH = ROOT / "feeds.json"

CACHE_TTL = 150  # seconds
FETCH_TIMEOUT = 12
MAX_FEED_BYTES = 3_500_000
PER_SOURCE_LIMIT = 14
TOTAL_LIMIT = 80

USER_AGENT = (
    "Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 "
    "Firefox/132.0 ONNews/1.0 (+local RSS reader)"
)

_cache: dict[str, dict] = {}
_cache_lock = threading.Lock()


# ---------------------------------------------------------------------------
# Text helpers
# ---------------------------------------------------------------------------


class _TextExtractor(HTMLParser):
    """Turn an RSS HTML fragment into readable, TTS-friendly plain text."""

    BLOCK_TAGS = {
        "p", "div", "br", "li", "ul", "ol", "h1", "h2", "h3", "h4", "h5",
        "h6", "blockquote", "section", "article", "tr", "td", "th", "figcaption",
    }

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self._skip = 0

    def handle_starttag(self, tag: str, attrs) -> None:  # noqa: ANN001
        tag = tag.lower()
        if tag in {"script", "style", "noscript", "iframe", "svg"}:
            self._skip += 1
        elif tag in self.BLOCK_TAGS:
            self.parts.append(" ")

    def handle_endtag(self, tag: str) -> None:
        tag = tag.lower()
        if tag in {"script", "style", "noscript", "iframe", "svg"}:
            self._skip = max(0, self._skip - 1)
        elif tag in self.BLOCK_TAGS:
            self.parts.append(" ")

    def handle_data(self, data: str) -> None:
        if not self._skip:
            self.parts.append(data)

    def text(self) -> str:
        return " ".join("".join(self.parts).split())


def clean_text(value: str | None, limit: int = 720) -> str:
    if not value:
        return ""
    value = html.unescape(value)
    value = re.sub(r"<!\[CDATA\[|\]\]>", " ", value)
    extractor = _TextExtractor()
    try:
        extractor.feed(value)
        value = extractor.text()
    except Exception:
        value = re.sub(r"<[^>]+>", " ", value)
    value = re.sub(r"\s+", " ", value).strip()
    if len(value) > limit:
        value = value[:limit].rsplit(" ", 1)[0].rstrip(".,;:") + "…"
    return value


def normalise_title(value: str) -> str:
    return re.sub(r"[^\w\u0B80-\u0BFF]+", " ", value.lower()).strip()


def extract_image(raw_html: str) -> str:
    if not raw_html:
        return ""
    match = re.search(
        r"""<img[^>]+src=["']([^"']+)["']""", raw_html, flags=re.IGNORECASE
    )
    if not match:
        return ""
    url = html.unescape(match.group(1)).strip()
    if not url.startswith(("http://", "https://")):
        return ""
    if any(token in url.lower() for token in ("pixel", "tracker", "1x1", "spacer")):
        return ""
    return url


# ---------------------------------------------------------------------------
# Feed parsing
# ---------------------------------------------------------------------------


def _local_name(tag: str) -> str:
    return tag.rsplit("}", 1)[-1].lower()


def _direct_text(element: ET.Element, names: set[str]) -> str:
    for child in element:
        if _local_name(child.tag) in names:
            text = "".join(child.itertext()).strip()
            if text:
                return text
    return ""


def _item_link(item: ET.Element) -> str:
    fallback = ""
    for child in item:
        if _local_name(child.tag) != "link":
            continue
        href = (child.attrib.get("href") or "").strip()
        rel = child.attrib.get("rel", "alternate")
        if href and rel in {"alternate", ""}:
            return href
        text = "".join(child.itertext()).strip()
        if text.startswith(("http://", "https://")):
            return text
        if href and not fallback:
            fallback = href
    for child in item:
        if _local_name(child.tag) in {"guid", "id"}:
            text = "".join(child.itertext()).strip()
            if text.startswith(("http://", "https://")):
                return text
    return fallback


def _item_image(item: ET.Element, raw_description: str, raw_content: str) -> str:
    for descendant in item.iter():
        name = _local_name(descendant.tag)
        if name in {"content", "thumbnail"}:
            url = (descendant.attrib.get("url") or "").strip()
            medium = descendant.attrib.get("medium", "").lower()
            mime = descendant.attrib.get("type", "").lower()
            if url.startswith(("http://", "https://")) and (
                medium == "image" or mime.startswith("image/") or name == "thumbnail"
            ):
                return url
        if name == "enclosure":
            url = (descendant.attrib.get("url") or "").strip()
            mime = descendant.attrib.get("type", "").lower()
            if url.startswith(("http://", "https://")) and mime.startswith("image/"):
                return url
    return extract_image(raw_content) or extract_image(raw_description)


def _parse_date(value: str) -> str | None:
    value = value.strip()
    if not value:
        return None
    try:
        parsed = parsedate_to_datetime(value)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        return parsed.astimezone(timezone.utc).isoformat(timespec="seconds")
    except (TypeError, ValueError, OverflowError):
        pass
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        return parsed.astimezone(timezone.utc).isoformat(timespec="seconds")
    except (TypeError, ValueError):
        return None


def parse_feed(xml_payload: bytes, feed: dict) -> list[dict]:
    root = ET.fromstring(xml_payload)
    items = [
        element
        for element in root.iter()
        if _local_name(element.tag) in {"item", "entry"}
    ]
    articles: list[dict] = []

    for item in items:
        raw_title = _direct_text(item, {"title"})
        title = clean_text(raw_title, limit=300)
        link = _item_link(item)
        if not title or not link:
            continue
        if sum(character.isalpha() for character in title) < 3:
            continue

        description = clean_text(
            _direct_text(item, {"description", "summary"}), limit=720
        )
        raw_content = _direct_text(item, {"encoded", "content"})
        if len(description) < 40:
            longer = clean_text(raw_content, limit=720)
            if len(longer) > len(description):
                description = longer
        if feed.get("useDescription") is False:
            description = ""

        if description and normalise_title(description) == normalise_title(title):
            description = ""

        source_name = feed["name"]
        source_home = feed.get("homepage", "")
        source_tag = _direct_text(item, {"source"})
        if feed.get("useDescription") is False and source_tag:
            source_name = clean_text(source_tag, limit=80)
            # Google News appends " - Publication" to every headline.
            suffix = re.escape(source_name) + r"\s*$"
            title = re.sub(r"\s+[-–—]\s+" + suffix, "", title).strip()

        published = _parse_date(
            _direct_text(item, {"pubdate", "published", "updated", "date"})
        )
        image = _item_image(item, description, raw_content)
        guid = _direct_text(item, {"guid", "id"}) or link
        article_id = hashlib.sha1(
            f"{guid}|{link}|{title}".encode("utf-8", "ignore")
        ).hexdigest()[:16]

        articles.append(
            {
                "id": article_id,
                "title": title,
                "description": description,
                "link": link,
                "image": image,
                "publishedAt": published,
                "source": source_name,
                "sourceId": feed["id"],
                "sourceHomepage": source_home,
                "accent": feed.get("accent", "#e05a2b"),
            }
        )

    articles.sort(key=lambda a: a.get("publishedAt") or "", reverse=True)
    return articles[:PER_SOURCE_LIMIT]


def fetch_source(feed: dict, language: str | None = None) -> dict:
    started = time.monotonic()
    accept_language = (
        f"{language}-IN,{language};q=0.9,en;q=0.5" if language else "en,ta;q=0.9"
    )
    request = urllib.request.Request(
        feed["feed"],
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml, */*",
            "Accept-Language": accept_language,
            "Accept-Encoding": "identity",
            "Cache-Control": "no-cache",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=FETCH_TIMEOUT) as response:
            payload = response.read(MAX_FEED_BYTES + 1)
        if len(payload) > MAX_FEED_BYTES:
            raise ValueError("feed is larger than the 3.5 MB limit")
        articles = parse_feed(payload, feed)
        if not articles:
            raise ValueError("the feed contained no readable stories")
        return {
            "id": feed["id"],
            "name": feed["name"],
            "homepage": feed.get("homepage", ""),
            "accent": feed.get("accent", "#e05a2b"),
            "ok": True,
            "count": len(articles),
            "latencyMs": round((time.monotonic() - started) * 1000),
            "error": None,
            "articles": articles,
        }
    except (urllib.error.URLError, urllib.error.HTTPError, socket.timeout) as exc:
        reason = getattr(exc, "reason", None) or exc
        message = str(reason).replace("timed out", "request timed out")
    except (ET.ParseError, ValueError) as exc:
        message = str(exc)
    except Exception as exc:  # a broken feed must never take down the page
        message = f"{type(exc).__name__}: {exc}"
    return {
        "id": feed["id"],
        "name": feed["name"],
        "homepage": feed.get("homepage", ""),
        "accent": feed.get("accent", "#e05a2b"),
        "ok": False,
        "count": 0,
        "latencyMs": round((time.monotonic() - started) * 1000),
        "error": message,
        "articles": [],
    }


def load_config() -> dict:
    with CONFIG_PATH.open("r", encoding="utf-8") as handle:
        return json.load(handle)


def build_briefing(language: str) -> dict:
    config = load_config()
    language_config = config.get("languages", {}).get(language)
    if not language_config:
        raise KeyError(language)

    sources_config = language_config.get("feeds", [])
    results: list[dict] = []
    if sources_config:
        workers = min(8, len(sources_config))
        with ThreadPoolExecutor(max_workers=workers) as pool:
            futures = {pool.submit(fetch_source, feed, language): feed for feed in sources_config}
            for future in as_completed(futures):
                results.append(future.result())

    order = {feed["id"]: index for index, feed in enumerate(sources_config)}
    results.sort(key=lambda source: order.get(source["id"], 999))

    seen_links: set[str] = set()
    seen_titles: set[str] = set()
    source_articles: list[list[dict]] = []
    for source in results:
        articles_for_source: list[dict] = []
        for article in source["articles"]:
            link_key = article["link"].split("#", 1)[0].rstrip("/")
            title_key = normalise_title(article["title"])
            if link_key in seen_links or (title_key and title_key in seen_titles):
                continue
            seen_links.add(link_key)
            if title_key:
                seen_titles.add(title_key)
            articles_for_source.append(article)
        if articles_for_source:
            source_articles.append(articles_for_source)

    # Build a source-aware, recency-sorted briefing: round one has a story from
    # each publisher, then round two, and so on. This keeps the front page from
    # being dominated by whichever feed happens to publish most frequently.
    articles: list[dict] = []
    for round_index in range(PER_SOURCE_LIMIT):
        round_articles = [
            per_source[round_index]
            for per_source in source_articles
            if round_index < len(per_source)
        ]
        round_articles.sort(
            key=lambda article: article.get("publishedAt") or "", reverse=True
        )
        articles.extend(round_articles)

    articles = articles[:TOTAL_LIMIT]

    ok_sources = sum(1 for source in results if source["ok"])
    return {
        "language": language,
        "locale": language_config.get("locale", language),
        "label": language_config.get("label", language),
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "articleCount": len(articles),
        "sourceCount": len(results),
        "okSourceCount": ok_sources,
        "stale": False,
        "articles": articles,
        "sources": [
            {key: value for key, value in source.items() if key != "articles"}
            for source in results
        ],
    }


def get_briefing(language: str, force: bool = False) -> dict:
    now = time.time()
    with _cache_lock:
        cached = _cache.get(language)

    if cached and not force and now - cached["cachedAt"] < CACHE_TTL:
        payload = json.loads(json.dumps(cached["payload"]))
        payload["cache"] = "hit"
        payload["cacheAgeSeconds"] = round(now - cached["cachedAt"])
        return payload

    try:
        payload = build_briefing(language)
    except Exception as exc:
        if cached:
            payload = json.loads(json.dumps(cached["payload"]))
            payload["stale"] = True
            payload["cache"] = "stale"
            payload["cacheAgeSeconds"] = round(now - cached["cachedAt"])
            payload["error"] = f"{type(exc).__name__}: {exc}"
            return payload
        raise

    with _cache_lock:
        _cache[language] = {"cachedAt": now, "payload": payload}

    response = json.loads(json.dumps(payload))
    response["cache"] = "miss"
    response["cacheAgeSeconds"] = 0
    return response


# ---------------------------------------------------------------------------
# HTTP server
# ---------------------------------------------------------------------------


class ONHandler(SimpleHTTPRequestHandler):
    server_version = "ONNews/1.0"

    def __init__(self, *args, **kwargs):  # noqa: ANN002, ANN003
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self) -> None:
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        self.send_header("X-Frame-Options", "DENY")
        if self.path.startswith("/api/"):
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Cache-Control", "no-store")
            self.send_header(
                "Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'"
            )
        else:
            self.send_header("Cache-Control", "no-cache")
            self.send_header(
                "Content-Security-Policy",
                "default-src 'self'; img-src 'self' data: https:; "
                "style-src 'self' 'unsafe-inline'; "
                "script-src 'self' 'wasm-unsafe-eval' https://cdn.jsdelivr.net; "
                "connect-src 'self' blob: https://cdn.jsdelivr.net https://huggingface.co "
                "https://*.huggingface.co https://*.hf.co https://ipwho.is; "
                "worker-src 'self' blob:; font-src 'self'; media-src 'self' blob:; "
                "base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
            )
        super().end_headers()

    def send_json(self, payload: dict, status: int = 200) -> None:
        body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode(
            "utf-8"
        )
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:  # noqa: N802
        if self.path.startswith("/api/"):
            self.send_response(204)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Content-Length", "0")
            self.end_headers()
        else:
            self.send_error(404)

    def do_GET(self) -> None:  # noqa: N802
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/news":
            query = urllib.parse.parse_qs(parsed.query)
            language = (query.get("lang", ["en"])[0] or "en").lower()
            supported = load_config().get("languages", {})
            if language not in supported:
                self.send_json(
                    {
                        "error": "Unsupported language.",
                        "supported": sorted(supported),
                    },
                    400,
                )
                return
            force = query.get("refresh", ["0"])[0].lower() in {"1", "true", "yes"}
            try:
                self.send_json(get_briefing(language, force=force))
            except KeyError:
                self.send_json({"error": f"Unknown language: {language}"}, 404)
            except Exception as exc:
                self.send_json(
                    {"error": "Could not build the news briefing.", "detail": str(exc)},
                    502,
                )
            return

        if parsed.path == "/api/health":
            self.send_json(
                {
                    "ok": True,
                    "service": "on-news",
                    "time": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                    "cache": {
                        key: round(time.time() - value["cachedAt"])
                        for key, value in list(_cache.items())
                    },
                }
            )
            return

        if parsed.path == "/":
            self.path = "/index.html"
        super().do_GET()

    def log_message(self, fmt: str, *args) -> None:  # noqa: ANN002
        sys.stderr.write(
            f"[{self.log_date_time_string()}] {self.address_string()} {fmt % args}\n"
        )


def main() -> None:
    port = int(os.environ.get("PORT", "8080"))
    host = os.environ.get("HOST", "0.0.0.0")
    server = ThreadingHTTPServer((host, port), ONHandler)
    server.daemon_threads = True
    print("\n  ON · Open News Network")
    print(f"  Serving http://localhost:{port}")
    print("  Press Ctrl+C to stop\n")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n  Stopped.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
