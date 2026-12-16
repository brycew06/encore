#!/usr/bin/env python3
"""Copy kworb.net's Spotify monthly-listener chart (top 2,500 artists) into data/listeners.json.

Runs once a day from GitHub Actions. kworb's robots.txt allows all crawlers.
Output: {"updated": "...", "source": "...", "cutoff": <lowest listed>, "artists": {name: listeners}}
"""
import html, json, re, sys, urllib.request
from datetime import datetime, timezone
from pathlib import Path

URL = "https://kworb.net/spotify/listeners.html"
OUT = Path(__file__).resolve().parent.parent / "data" / "listeners.json"

req = urllib.request.Request(URL, headers={"User-Agent": "encore-listeners-bot/1.0 (daily, GitHub Actions)"})
page = urllib.request.urlopen(req, timeout=60).read().decode("utf-8", "replace")

body = page.split("<tbody>", 1)[1].split("</tbody>", 1)[0]
artists = {}
for row in re.findall(r"<tr>(.*?)</tr>", body, re.S):
    cells = re.findall(r"<td[^>]*>(.*?)</td>", row, re.S)
    if len(cells) < 3:
        continue
    name = html.unescape(re.sub(r"<[^>]+>", "", cells[1])).strip()
    listeners = int(re.sub(r"[^0-9]", "", cells[2]) or 0)
    if name and listeners:
        artists[name] = listeners

if len(artists) < 1000:
    sys.exit(f"Only parsed {len(artists)} artists; kworb layout may have changed. Keeping the old file.")

OUT.parent.mkdir(exist_ok=True)
OUT.write_text(json.dumps({
    "updated": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
    "source": URL,
    "cutoff": min(artists.values()),
    "artists": artists,
}, ensure_ascii=False, separators=(",", ":")))
print(f"Saved {len(artists)} artists (cutoff {min(artists.values()):,}) to {OUT}")
