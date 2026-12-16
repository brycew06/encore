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
  const h = hash(label) >>> 0, c = document.createElement("canvas");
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

// ---------- monthly listeners (kworb top 2,500, refreshed daily by GitHub Actions) ----------
let listenersP = null;
export function listenersData() {
  if (!listenersP) {
    const url = new URL('../data/listeners.json', import.meta.url);
    listenersP = fetch(url).then(r => r.json()).then(d => {
      const map = new Map();
      for (const [k, v] of Object.entries(d.artists || {})) map.set(norm(k), v);
      return { map, names: Object.keys(d.artists || {}), cutoff: d.cutoff || 6e6, updated: d.updated || '' };
    }).catch(() => ({ map: new Map(), names: [], cutoff: 6e6, updated: '' }));
  }
  return listenersP;
}
export function fmtCount(n) {
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return Math.round(n / 1e3) + 'K';
  return String(n);
}
const clamp01 = x => Math.max(0, Math.min(1, x));

/**
 * How niche an artist is. Listed artists get exact monthly listeners; everyone else is "Under 6M",
 * the top tier, with Deezer fan counts only used to break ties inside it.
 * → { name, listeners|null, label, score (10–100), picture, fans }
 */
export async function artistReach(name) {
  const [data, info] = await Promise.all([listenersData(), artistInfo(name)]);
  const cutoff = data.cutoff;
  let listeners = data.map.get(norm(name)) ?? null;
  if (info.demo) { const h = hash(name + 'L'); listeners = h % 2 ? Math.round(cutoff * Math.pow(10, (h % 1000) / 1000 * 1.2)) : null; }
  let score;
  if (listeners) {
    const t = (Math.log10(listeners) - Math.log10(cutoff)) / (Math.log10(130e6) - Math.log10(cutoff));
    score = Math.round(60 - 50 * clamp01(t));
  } else if (info.fans == null) score = 80;
  else score = Math.round(75 + 25 * clamp01((6 - Math.log10(Math.max(1, info.fans))) / 3));
  const short = listeners ? fmtCount(listeners) : `Under ${Math.floor(cutoff / 1e6)}M`;
  return { name, listeners, short, label: short + ' monthly listeners', score, picture: info.picture, fans: info.fans };
}

// ---------- checking names read from screenshots ----------
function lev(a, b) {
  const m = a.length, n = b.length, d = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = d[0]; d[0] = i;
    for (let j = 1; j <= n; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
  }
  return d[n];
}
/**
 * Match a name read off a screenshot to a real artist.
 * Handles small misreads ("Jordon Davis") and names Spotify cut off ("Florida Georgia Li…").
 * → { name, picture, ok } — ok=false means no confident match (keep what was read, flag it).
 */
export async function checkArtist(raw) {
  const read = String(raw || '').replace(/[.…,\s]+$/, '').trim();
  const n = norm(read);
  if (n.length < 2) return null;
  const k = 'c:' + n;
  if (cache[k]) return cache[k];
  let out = { name: read, picture: null, ok: false };
  try {
    const d = await enqueue(() => jsonp('https://api.deezer.com/search/artist?limit=8&q=' + encodeURIComponent(read)));
    const list = (d?.data || []).map(x => ({ x, k: norm(x.name) }));
    const tol = n.length >= 10 ? 2 : n.length >= 5 ? 1 : 0;
    const hit = list.find(c => c.k === n)
      || list.find(c => c.k.replace(/ /g, '') === n.replace(/ /g, ''))
      || list.find(c => lev(c.k, n) <= tol)
      || (n.length >= 6 ? list.find(c => c.k.startsWith(n + ' ') || (c.k.startsWith(n) && c.k.length - n.length <= 12)) : null);
    if (hit) {
      out = { name: hit.x.name, picture: hit.x.picture_medium || null, ok: true };
      cache['a:' + norm(hit.x.name)] = { name: hit.x.name, fans: hit.x.nb_fan ?? null, picture: hit.x.picture_medium || null };
    }
    cache[k] = out; persist();
  } catch { /* offline: leave unflagged? flag so the user looks */ }
  return out;
}

/** Bigger version of an artist photo / album cover, for the particle pictures. */
export function hiRes(url) {
  if (!url || url.startsWith('data:')) return url;
  return url.replace(/\/\d+x\d+-(0{6})/, '/500x500-$1').replace(/\/\d+x\d+bb\./, '/600x600bb.');
}
