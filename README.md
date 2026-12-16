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

## Two pages
- **The Encore** (`index.html`, the home page): the party game. One person hosts and friends join with a 5-letter code
  on their own phones. "Play the Encore" runs a whole night (Quick ≈5 min, Standard ≈10, Long ≈15+): a recap of
  everyone's year, then a few rounds each of several games. Each round gives placement points (one for every player
  you beat), and the standings between rounds are a galaxy race toward the core. It ends with the winner reaching
  the core and a Music Match of who has the most similar taste. Single games can still be played on their own.
  It uses PeerJS (WebRTC): the host's browser runs the game and players connect to it
  directly, with no server of our own. If the host closes the tab, the room ends.
- **Your stats** (`recap.html`): your year as a scrolling 3D story, plus friend comparisons through invite links.
  `game.html` only forwards old invite links to the home page.

### Games
- **Minutes Guess:** slide to guess how many minutes a friend listened this year. Closest wins.
- **Who Listened More?:** two friends head to head, on total minutes or who has a shared artist higher.
- **Common Ground:** one artist; tap everyone in the room you think has them in their Wrapped.
- **Deep Cut:** eight artist tiles, mostly from one friend's Wrapped (top 5 artists plus everyone on their top songs) and a few decoys. Tap the most niche real one: fewer monthly listeners score more, decoys score zero, and the same pick splits the points.
- **Whose Wrapped?:** clues about a mystery card appear one at a time. Guess whose it is.
- **Cover Zoom:** a blurred, zoomed-in album cover from someone's top tracks. Name the song.
- **Higher or Lower:** which artist has more monthly listeners, or which did your friend play more?
- **Rank 'Em:** put a friend's top 5 artists back in order.

## Getting your year in
- **Scan my Wrapped** (quickest): screenshot the Wrapped summary card, plus your "Your Top Songs" playlist if you want better games.
  Tesseract.js reads the text in the browser (nothing is uploaded), artist names are checked against Deezer
  (fixing misreads and names Spotify cut off), and you review everything before it's saved.
  Spotify playlist and Wrapped links can't be read by other sites, which is why this uses screenshots.
- **Data export:** the full streaming history zip, for the complete Deep Dive.

## Monthly listeners, photos and covers
- Monthly listeners come from kworb.net's chart of the top 2,500 artists. A GitHub Action
  (`.github/workflows/listeners.yml`) copies it into `data/listeners.json` once a day. Artists below the chart
  (about 6M) show as "Under 6M", and Deezer fan counts only break ties among them.
- Artist photos come from Deezer's public API (JSONP, no key needed). Album covers come from the iTunes Search API.
- Results are cached in localStorage. The fictional demo artists get generated art and made-up numbers.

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
- `js/media.js`: artist photos, monthly listeners, album covers, name checks
- `js/ocr.js`, `js/scan.js`: screenshot reading and the review screen
- `scripts/fetch_listeners.py`: the daily kworb copy
- `js/game/`: Game Night (`net.js` rooms, `games.js` rules and scoring, `game.js` engine and UI)

## Publishing updates
Run `python3 scripts/stamp.py` before committing a change to any JS file. It fingerprints every module in the
import maps of `index.html` and `recap.html`, so visitors never get a mix of old and new files from their cache.
