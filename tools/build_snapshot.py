#!/usr/bin/env python3
"""Build static news snapshots for GitHub Pages.

Fetches every configured feed, normalises the stories with the same parser the
live server uses, and writes data/news-<lang>.json. The scheduled GitHub
Actions workflow runs this every 30 minutes and commits the result.

Usage:
    python3 tools/build_snapshot.py
"""

from __future__ import annotations

import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import server  # noqa: E402  (import after sys.path setup)


def main() -> None:
    config = server.load_config()
    data_dir = ROOT / "data"
    data_dir.mkdir(exist_ok=True)

    written = 0
    skipped: list[tuple[str, str]] = []

    for language in config["languages"]:
        try:
            payload = server.build_briefing(language)
        except Exception as exc:  # one bad language must not block the rest
            skipped.append((language, f"{type(exc).__name__}: {exc}"))
            print(
                f"{language}: ERROR {type(exc).__name__}: {exc} — keeping previous snapshot",
                file=sys.stderr,
            )
            continue

        # Keep the previous snapshot rather than publishing an empty briefing.
        if not payload["articles"] or payload["okSourceCount"] == 0:
            skipped.append((language, "no source returned usable stories"))
            print(
                f"{language}: SKIPPED (no usable stories) — keeping previous snapshot",
                file=sys.stderr,
            )
            continue

        payload["staticSnapshot"] = True
        payload["snapshotGeneratedAt"] = payload["generatedAt"]

        target = data_dir / f"news-{language}.json"
        with target.open("w", encoding="utf-8") as handle:
            json.dump(payload, handle, ensure_ascii=False, separators=(",", ":"))

        print(
            f"{language}: {payload['articleCount']} stories, "
            f"{payload['okSourceCount']}/{payload['sourceCount']} sources -> {target.name}"
        )
        written += 1

    if written == 0:
        raise SystemExit("No language produced a usable snapshot; nothing committed")

    if skipped:
        details = ", ".join(f"{code} ({reason})" for code, reason in skipped)
        print(f"warning: kept previous snapshots for {len(skipped)} language(s): {details}")


if __name__ == "__main__":
    main()
