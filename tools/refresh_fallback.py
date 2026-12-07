#!/usr/bin/env python3
"""Refresh the offline fallback briefings in data/.

Fetches the live briefing for every configured language from the running
ON server and saves a trimmed copy that the front-end can use when the
live feeds are unreachable.

Usage:
    python3 tools/refresh_fallback.py [--port 8080] [--limit 60]
"""

from __future__ import annotations

import argparse
import json
import pathlib
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8080)
    parser.add_argument("--limit", type=int, default=60)
    args = parser.parse_args()

    DATA_DIR.mkdir(exist_ok=True)

    with (ROOT / "feeds.json").open("r", encoding="utf-8") as handle:
        languages = list(json.load(handle)["languages"])

    for language in languages:
        url = f"http://localhost:{args.port}/api/news?lang={language}&refresh=1"
        with urllib.request.urlopen(url, timeout=90) as response:
            payload = json.load(response)

        payload["offlineFallback"] = True
        payload["articles"] = payload["articles"][: args.limit]
        payload["articleCount"] = len(payload["articles"])

        target = DATA_DIR / f"fallback-{language}.json"
        with target.open("w", encoding="utf-8") as handle:
            json.dump(payload, handle, ensure_ascii=False, separators=(",", ":"))

        print(
            f"{language}: saved {len(payload['articles'])} articles "
            f"({payload['okSourceCount']}/{payload['sourceCount']} sources) -> {target.name}"
        )


if __name__ == "__main__":
    main()
