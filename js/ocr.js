// Reads Wrapped screenshots on the device (Tesseract.js, loaded on demand). Nothing is uploaded.
// Understands:
//  - the Wrapped summary card ("Top Artists / Top Songs / Minutes Listened / Top Genre")
//  - Top Songs playlist screenshots: desktop (rank · title · artist · album · time) and phone (title over artist)

const TESS = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
let workerP = null;

function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load the text reader'));
    document.head.appendChild(s);
  });
}
async function worker() {
  if (!workerP) workerP = (async () => {
    if (!window.Tesseract) await loadScript(TESS);
    const w = await window.Tesseract.createWorker('eng');
    await w.setParameters({ tessedit_pageseg_mode: '11' }); // sparse text: keeps columns apart
    return w;
  })();
  return workerP;
}

// Grayscale by brightest channel, flip dark themes to dark-on-light, add contrast, upscale small shots.
async function prep(file) {
  const bmp = await createImageBitmap(file);
  const scale = Math.max(1, 1800 / bmp.width);
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height), p = d.data;
  let sum = 0;
  for (let i = 0; i < p.length; i += 4) { const l = Math.max(p[i], p[i + 1], p[i + 2]); p[i] = l; sum += l; }
  const dark = sum / (p.length / 4) < 128;
  for (let i = 0; i < p.length; i += 4) {
    let l = dark ? 255 - p[i] : p[i];
    l = Math.max(0, Math.min(255, (l - 128) * 1.6 + 128));
    p[i] = p[i + 1] = p[i + 2] = l;
  }
  g.putImageData(d, 0, 0);
  return { canvas: c, scale };
}

/** OCR one image → words [{t, x0, y0, x1, y1, h, conf}] in original pixels */
export async function readWords(file) {
  const w = await worker();
  const { canvas, scale } = await prep(file);
  const { data } = await w.recognize(canvas);
  return data.words
    .filter(x => x.text.trim())
    .map(x => ({
      t: x.text.trim(), conf: x.confidence,
      x0: x.bbox.x0 / scale, y0: x.bbox.y0 / scale, x1: x.bbox.x1 / scale, y1: x.bbox.y1 / scale,
      h: (x.bbox.y1 - x.bbox.y0) / scale,
    }));
}

// Group words into visual rows
function rows(words) {
  const out = [];
  for (const w of [...words].sort((a, b) => a.y0 - b.y0)) {
    const yc = (w.y0 + w.y1) / 2;
    const r = out.find(r => Math.abs(r.y - yc) < Math.max(r.h, w.h) * 0.55);
    if (r) { r.ws.push(w); r.h = Math.max(r.h, w.h); } else out.push({ y: yc, h: w.h, ws: [w] });
  }
  for (const r of out) r.ws.sort((a, b) => a.x0 - b.x0);
  return out.sort((a, b) => a.y - b.y);
}

const ICON = /^(\[.*\]?|\(.*\)?|[©®@o°•*=<>|_\-–—~»«(){}\[\]]+|oe|[EeB]|\W)$/; // download/video badges, explicit "E", ticks
const isTime = t => /^\d{1,2}:\d{2}$/.test(t);
const clean = s => s.replace(/\s+/g, ' ').replace(/\s*(\.\.\.|…)$/, '…').trim();
function joinWords(ws) {
  const keep = [...ws];
  while (keep.length && ICON.test(keep[keep.length - 1].t)) keep.pop(); // trailing badges
  while (keep.length && ICON.test(keep[0].t)) keep.shift();
  return clean(keep.map(w => w.t).join(' '));
}

// ---------- Wrapped summary card ----------
function parseCard(words) {
  const R = rows(words);
  const hi = R.findIndex(r => /top/i.test(r.ws.map(w => w.t).join(' ')) && /artists/i.test(r.ws.map(w => w.t).join(' ')) && /songs/i.test(r.ws.map(w => w.t).join(' ')));
  if (hi < 0) return null;
  const head = R[hi].ws;
  const songsTop = head.filter(w => /^top$/i.test(w.t))[1] || head.find(w => /^songs$/i.test(w.t));
  const split = songsTop.x0 - 8;
  const artists = [], songs = [];
  let i = hi + 1;
  for (; i < R.length && artists.length < 5; i++) {
    const L = R[i].ws.filter(w => w.x0 < split), Rt = R[i].ws.filter(w => w.x0 >= split);
    const num = ws => ws.length && /^[1-5]\.?$/.test(ws[0].t);
    if (!num(L) && !num(Rt)) { if (artists.length) break; continue; }
    if (num(L)) artists.push(joinWords(L.slice(1)));
    if (num(Rt)) songs.push(joinWords(Rt.slice(1)));
  }
  let minutes = null, genre = '';
  const mi = R.findIndex((r, k) => k >= i && /minutes/i.test(r.ws.map(w => w.t).join(' ')));
  if (mi >= 0) {
    for (let k = mi + 1; k < Math.min(R.length, mi + 4) && minutes == null; k++) {
      const n = R[k].ws.find(w => w.x0 < split && /^[\d,.]{3,}$/.test(w.t));
      if (n) minutes = parseInt(n.t.replace(/[^\d]/g, ''), 10) || null;
    }
    const gws = [];
    for (let k = mi + 1; k < Math.min(R.length, mi + 5); k++) {
      const part = R[k].ws.filter(w => w.x0 >= split && /^[A-Za-z&'\-]+$/.test(w.t));
      if (!part.length || /spotify/i.test(part.map(w => w.t).join(''))) { if (gws.length) break; continue; }
      gws.push(...part);
    }
    genre = clean(gws.map(w => w.t).join(' '));
  }
  if (artists.length < 3) return null;
  return { type: 'card', artists: artists.filter(Boolean), songs: songs.map(s => ({ name: s, truncated: /…$/.test(s) })), minutes, genre };
}

// ---------- Top Songs playlist: desktop table ----------
function parseTable(words) {
  const R = rows(words).filter(r => r.ws.some(w => isTime(w.t)));
  if (R.length < 3) return null;
  // Column starts: x where words begin after a wide gap, seen in most rows
  const starts = [];
  for (const r of R) {
    let prev = null;
    for (const w of r.ws) {
      if (!prev || w.x0 - prev.x1 > r.h * 1.4) starts.push(w.x0);
      prev = w;
    }
  }
  starts.sort((a, b) => a - b);
  const clusters = [];
  for (const x of starts) {
    const c = clusters[clusters.length - 1];
    if (c && x - c.last < 14) { c.n++; c.last = x; c.sum += x; } else clusters.push({ n: 1, last: x, sum: x });
  }
  const cols = clusters.filter(c => c.n >= R.length * 0.5).map(c => c.sum / c.n);
  // Which columns hold text (not rank numbers, durations or tick icons)?
  const colOf = w => { let k = -1; cols.forEach((x, i) => { if (w.x0 >= x - 10) k = i; }); return k; };
  const textCols = cols.map((_, i) => {
    let alpha = 0, n = 0;
    for (const r of R) for (const w of r.ws) if (colOf(w) === i) { n++; if (/[A-Za-z]{2,}/.test(w.t) && !isTime(w.t)) alpha++; }
    return n && alpha / n > 0.5 ? i : -1;
  }).filter(i => i >= 0);
  if (textCols.length < 2) return null;
  const [tc, ac] = textCols;
  const out = [];
  for (const r of R) {
    const rank = r.ws[0] && r.ws[0].x0 < cols[tc] - 10 && /^\d{1,3}$/.test(r.ws[0].t) ? +r.ws[0].t : null;
    const name = joinWords(r.ws.filter(w => colOf(w) === tc));
    const artist = joinWords(r.ws.filter(w => colOf(w) === ac));
    if (name && artist) out.push({ rank, name, artist, y: r.y });
  }
  return out.length ? { type: 'songs', songs: out } : null;
}

// ---------- Top Songs playlist: phone list (title line, smaller artist line below) ----------
function parsePhoneList(words) {
  const R = rows(words).filter(r => r.ws.length && !/top songs|made for|spotify|shuffle|add to|preview/i.test(r.ws.map(w => w.t).join(' ')));
  const out = [];
  for (let i = 0; i < R.length - 1; i++) {
    const a = R[i], b = R[i + 1];
    const dx = Math.abs(a.ws[0].x0 - b.ws[0].x0);
    if (b.h < a.h * 0.92 && b.y - a.y < a.h * 2.6 && dx < a.h * 2.5) {
      const artist = joinWords(b.ws.filter(w => !/^[•·]$/.test(w.t)));
      const name = joinWords(a.ws);
      if (name && artist && /[A-Za-z0-9]/.test(artist)) { out.push({ rank: null, name, artist, y: a.y }); i++; }
    }
  }
  return out.length >= 2 ? { type: 'songs', songs: out } : null;
}

export function parseWords(words) {
  return parseCard(words) || parseTable(words) || parsePhoneList(words) || { type: 'unknown' };
}

/** Reads several screenshots, merges them, and returns { artists, songs, minutes, genre, notes } */
export async function scanScreenshots(files, onProgress = () => {}) {
  let card = null;
  const pages = [];
  for (let i = 0; i < files.length; i++) {
    onProgress(i, files.length);
    const res = parseWords(await readWords(files[i]));
    if (res.type === 'card' && !card) card = res;
    else if (res.type === 'songs') pages.push(res.songs);
  }
  onProgress(files.length, files.length);
  return merge(card, pages);
}

const key = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
export function merge(card, pages) {
  // Fill in missing ranks from neighbours, then de-duplicate overlapping screenshots
  const songs = [];
  const seen = new Map();
  let lastRank = 0;
  for (const page of pages) {
    // anchor the page: first known rank minus its row index
    const firstKnown = page.findIndex(s => s.rank);
    const base = firstKnown >= 0 ? page[firstKnown].rank - firstKnown : null;
    page.forEach((s, j) => {
      const k = key(s.name) + '|' + key(s.artist);
      let rank = s.rank || (base != null ? base + j : null);
      if (seen.has(k)) return;
      if (rank == null) rank = lastRank + 1;
      lastRank = Math.max(lastRank, rank);
      seen.set(k, true);
      songs.push({ rank, name: s.name, artist: s.artist });
    });
  }
  songs.sort((a, b) => a.rank - b.rank);
  // The card's top 5 songs are the playlist's first 5: prefer the full playlist names
  let top5 = card ? card.songs : [];
  if (songs.length >= 5) top5 = songs.slice(0, 5).map(s => ({ name: s.name, artist: s.artist }));
  const list = songs.length ? songs.map(({ name, artist }) => ({ name, artist })) : top5.map(s => ({ name: s.name, artist: s.artist || '' }));
  return {
    artists: card ? card.artists : [],
    songs: list.slice(0, 100),
    minutes: card ? card.minutes : null,
    genre: card ? card.genre : '',
    foundCard: !!card,
    pages: pages.length,
  };
}
