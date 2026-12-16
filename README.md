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

## Two modes
- **Deep Dive** (`index.html`): your year as a scrolling 3D story, plus friend comparisons through invite links.
- **Game Night** (`game.html`): live party games. One person hosts and friends join with a 5-letter code
  on their own phones. It uses PeerJS (WebRTC): the host's browser runs the game and players connect to it
  directly, with no server of our own. If the host closes the tab, the room ends.

### Games
- **Deep Cut:** type an artist that fits the prompt. Rarer artists (fewer Deezer fans) score more, and duplicate answers split the points.
- **Whose Wrapped?:** clues about a mystery card appear one at a time. Guess whose it is.
- **Cover Zoom:** a blurred, zoomed-in album cover from someone's top tracks. Name the song.
- **Higher or Lower:** which artist has more fans, or which did your friend play more?
- **Rank 'Em:** put a friend's top 5 artists back in order.

## Photos, covers and fan counts
- Artist photos and fan counts come from Deezer's public API (JSONP, no key needed).
  Spotify doesn't make monthly listener counts available, so Deezer fans stand in as the "how niche" measure.
- Album covers come from the iTunes Search API.
- Results are cached in localStorage. The fictional demo artists get generated art and made-up fan counts.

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
- `js/media.js`: artist photos, fan counts, album covers
- `js/game/`: Game Night (`net.js` rooms, `games.js` rules and scoring, `game.js` engine and UI)
