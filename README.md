# Encore: your Wrapped, expanded

A static site (no build step). Everything runs in the browser, and listening data never leaves the device.

## Run it
    cd Encore && python3 -m http.server 5174 --bind 127.0.0.1
Then open http://127.0.0.1:5174

## Getting your data in
- **Spotify data export (full story):** spotify.com → Account → Account privacy → Download your data →
  *Extended streaming history*. Drop the .zip on the Load panel.
- **Connect Spotify (lighter):** set `SPOTIFY_CLIENT_ID` in `js/config.js` and add the page URL as a redirect URI
  in the Spotify developer dashboard. Spotify only returns top artists and tracks, and development-mode
  apps are limited to a short list of approved users.
- **Wrapped link:** Spotify doesn't let other sites read Wrapped pages, so the link is stored on your card
  for friends to open. It isn't used as a data source.

## Crew comparisons
Each person loads their own year and copies an invite link (`#add=<code>`). The code is a gzip-compressed
summary: top 50 artists and tracks, plus listening by hour, day and month. Friends' cards are stored in localStorage.

## Files
- `js/data.js`: zip/JSON export reader
- `js/stats.js`: year summary
- `js/compare.js`: compatibility, superlatives
- `js/scene.js`: Three.js particle scenes
- `js/main.js`: UI
- `js/demo.js`: fictional demo crew
