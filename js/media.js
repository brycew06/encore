// Artist photos, fan counts and album covers from free, keyless sources:
// - Deezer (JSONP): artist photo + fan count (our "how niche" measure)
// - iTunes Search (CORS): album covers
// Fictional demo artists get generated art and made-up fan counts instead.
import { DEMO_ARTISTS } from './demo.js';

const KEY = 'encore.media.v1';
const cache = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })();
let saveT;
function persist() {
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    const keys = Object.keys(cache);
    if (keys.length > 3000) for (const k of keys.slice(0, keys.length - 3000)) delete cache[k];
    try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch { /* full */ }
  }, 400);
}
const norm = s => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

// Small rate-limited queue (Deezer allows ~50 requests per 5 seconds)
const queue = []; let active = 0;
function enqueue(fn) {
  return new Promise((res, rej) => { queue.push({ fn, res, rej }); pump(); });
}
function pump() {
  while (active < 4 && queue.length) {
    const { fn, res, rej } = queue.shift();
    active++;
    fn().then(res, rej).finally(() => setTimeout(() => { active--; pump(); }, 120));
  }
}

function jsonp(url) {
  return new Promise((res, rej) => {
    const cb = '__dz' + Math.random().toString(36).slice(2);
    const s = document.createElement('script');
    const done = () => { delete window[cb]; s.remove(); clearTimeout(t); };
    window[cb] = d => { done(); res(d); };
    s.onerror = () => { done(); rej(new Error('network')); };
    const t = setTimeout(() => { done(); rej(new Error('timeout')); }, 9000);
    s.src = url + (url.includes('?') ? '&' : '?') + 'output=jsonp&callback=' + cb;
    document.head.appendChild(s);
  });
}

function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }

// Generated art for fictional demo content
const ART_COLORS = ['#c6ff3d', '#ff5a5f', '#3de0ff', '#ffb84d', '#8f7bff', '#ff7ad9', '#7dffb2'];
const artCache = new Map();
export function generatedArt(label) {
  if (artCache.has(label)) return artCache.get(label);
  const h = hash(label), c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const a = ART_COLORS[h % ART_COLORS.length], b = ART_COLORS[(h >>> 3) % ART_COLORS.length];
  const grd = g.createLinearGradient(0, 0, 256, 256);
  grd.addColorStop(0, '#14121c'); grd.addColorStop(1, '#0b0a10');
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 7; i++) {
    g.globalAlpha = .55; g.fillStyle = i % 2 ? a : b;
    g.beginPath(); g.arc((h >>> i) % 256, (h >>> (i + 5)) % 256, 30 + ((h >>> (i * 2)) % 90), 0, Math.PI * 2); g.fill();
  }
  g.globalAlpha = 1; g.fillStyle = '#f2efe8'; g.font = '800 64px Inter, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(label.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase(), 128, 132);
  const url = c.toDataURL('image/jpeg', .85);
  artCache.set(label, url);
  return url;
}

export function isDemoArtist(name) { return DEMO_ARTISTS.has(name); }

/** { fans: number|null, picture: url|null, name } */
export async function artistInfo(name) {
  if (isDemoArtist(name)) {
    const h = hash(name);
    return { name, fans: Math.round(Math.pow(10, 2.6 + (h % 1000) / 1000 * 4.2)), picture: generatedArt(name), demo: true };
  }
  const k = 'a:' + norm(name);
  if (cache[k]) return cache[k];
  try {
    const d = await enqueue(() => jsonp('https://api.deezer.com/search/artist?limit=5&q=' + encodeURIComponent(name)));
    const list = d?.data || [];
    const hit = list.find(x => norm(x.name) === norm(name)) || list[0];
    const info = hit ? { name: hit.name, fans: hit.nb_fan ?? null, picture: hit.picture_medium || null } : { name, fans: null, picture: null };
    cache[k] = info; persist();
    return info;
  } catch {
    return { name, fans: null, picture: null };
  }
}

/** Album cover URL (or generated art) for a track */
export async function trackCover(artist, track) {
  if (isDemoArtist(artist)) return generatedArt(track);
  const k = 't:' + norm(artist) + '|' + norm(track);
  if (k in cache) return cache[k];
  try {
    const url = 'https://itunes.apple.com/search?entity=song&limit=8&term=' + encodeURIComponent(`${artist} ${track}`);
    const j = await enqueue(() => fetch(url).then(r => r.json()));
    const res = j.results || [];
    const hit = res.find(r => norm(r.artistName) === norm(artist) && norm(r.trackName).startsWith(norm(track).slice(0, 12)))
      || res.find(r => norm(r.artistName) === norm(artist)) || null;
    const cover = hit?.artworkUrl100 ? hit.artworkUrl100.replace('100x100bb', '400x400bb') : null;
    cache[k] = cover; persist();
    return cover;
  } catch {
    return null;
  }
}

// Niche score from fan count: <=1k fans → 100, >=3M → 10 (log scale)
export function nicheScore(fans) {
  if (fans == null) return 50;
  const l = Math.log10(Math.max(1, fans));
  return Math.round(Math.max(10, Math.min(100, 100 - (l - 3) / (6.5 - 3) * 90)));
}
export function fansLabel(fans) {
  if (fans == null) return 'unknown';
  if (fans >= 1e6) return (fans / 1e6).toFixed(fans >= 1e7 ? 0 : 1) + 'M fans';
  if (fans >= 1e3) return Math.round(fans / 1e3) + 'K fans';
  return fans + ' fans';
}
