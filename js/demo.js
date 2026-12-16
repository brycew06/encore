// Generates believable (fictional) listening histories for the demo crew.

const CLUSTERS = {
  indie: ['Paper Lanterns Club', 'Moth & Meridian', 'The Quiet Elks', 'Saltwater Radio', 'June Atlas', 'Velvet Orchard', 'Harbor Lights Society', 'Kites Over Kansas', 'Polly Ferris', 'Glass Canyon', 'The Lowlit', 'Second Sunday'],
  electronic: ['NEONTIDE', 'Halcyon Grid', 'Lumen Drive', 'Kairo Vex', 'SUBMERGE/ONE', 'Prism Arcade', 'Static Bloom', 'Orbit Kid', 'Ultraviolet Hours', 'Daylight Engine', 'Hexa Hexa', 'Mirror Pools'],
  hiphop: ['Lil Compass', 'Rae Monday', 'Concrete Choir', 'DJ Westbound', 'Tavi Knox', 'Gold Teeth Poets', 'Marlo Sky', 'Northside Chess Club', 'Young Almanac', 'Kenji Blaze', 'Verse Atlantic', 'Big Lantern'],
  soul: ['The Sundown Revue', 'Mabel & the Mercury', 'Otis Greene Trio', 'Copper Highway', 'Delta Rosewood', 'The Fairweathers', 'Lou Calloway', 'Silver Creek Band', 'Nina Marchetti', "The Overtones of '69", 'Johnny Lakeside', 'Brass Cathedral'],
};
const ADJ = ['Midnight', 'Paper', 'Golden', 'Electric', 'Slow', 'Neon', 'Velvet', 'Broken', 'Summer', 'Hollow', 'Silver', 'Wild', 'Quiet', 'Crimson', 'Lucky', 'Static', 'Lonely', 'Satellite', 'Glass', 'Sugar', 'Late', 'Northern'];
const NOUN = ['Arcade', 'Heart', 'Highway', 'Signals', 'Motel', 'Garden', 'Weather', 'Daydream', 'Machines', 'Letters', 'Tide', 'Fever', 'Parade', 'Hours', 'Mirrors', 'Cassette', 'Lights', 'Rooftops', 'Ghosts', 'Static', 'Summer', 'Telephone'];

export const DEMO_ARTISTS = new Set(Object.values(CLUSTERS).flat());

export const PERSONAS = {
  you:    { name: 'You',    seed: 11, order: 5,  mix: { indie: .36, electronic: .34, hiphop: .24, soul: .06 }, peaks: [[23, 2.4, 1], [13, 2, .35]], perDay: 44, skip: .19, focus: 1.05 },
  maya:   { name: 'Maya',   seed: 23, order: 9,  mix: { indie: .56, electronic: .08, hiphop: .06, soul: .30 }, peaks: [[7, 1.6, 1], [17, 2, .5]],   perDay: 30, skip: .09, focus: 1.6 },
  jordan: { name: 'Jordan', seed: 37, order: 5,  mix: { indie: .28, electronic: .42, hiphop: .28, soul: .02 }, peaks: [[19, 2.6, 1], [1, 1.5, .3]],  perDay: 58, skip: .28, focus: 0.95 },
  dad:    { name: 'Dad',    seed: 51, order: 13, mix: { indie: .08, electronic: .02, hiphop: .02, soul: .88 }, peaks: [[12, 3, 1], [8, 1.4, .6]],    perDay: 19, skip: .05, focus: 1.3 },
};

function mulberry(a) {
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }
function shuffle(arr, r) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

const trackCache = new Map();
function tracksFor(artist) {
  if (trackCache.has(artist)) return trackCache.get(artist);
  const r = mulberry(hash(artist));
  const set = new Set();
  while (set.size < 10) set.add(`${ADJ[Math.floor(r() * ADJ.length)]} ${NOUN[Math.floor(r() * NOUN.length)]}`);
  const list = [...set];
  trackCache.set(artist, list);
  return list;
}
const TRACK_W = (() => { const w = []; let s = 0; for (let k = 0; k < 10; k++) { s += 1 / Math.pow(k + 1, 1.15); w.push(s); } return w.map(x => x / s); })();
function pickCum(cum, x) { let lo = 0, hi = cum.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < x) lo = m + 1; else hi = m; } return lo; }

export function demoPlays(key) {
  const P = PERSONAS[key];
  const r = mulberry(P.seed);
  const order = mulberry(P.order);
  const now = new Date();
  const start = new Date(now.getFullYear() - 1, 0, 1);
  const totalDays = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - start) / 864e5);

  // Artist preferences
  const artists = [];
  for (const [c, names] of Object.entries(CLUSTERS)) {
    shuffle(names, order).forEach((name, i) => {
      artists.push({
        name, tracks: tracksFor(name),
        base: P.mix[c] / Math.pow(i + 1, P.focus),
        discover: r() < 0.55 ? 0 : Math.floor(r() * totalDays * 0.95),
        period: 60 + r() * 160, phase: r() * Math.PI * 2,
      });
    });
  }
  // Hour profile
  const hw = [];
  for (let h = 0; h < 24; h++) {
    let w = 0.12;
    for (const [peak, sd, amp] of P.peaks) { const d = Math.min(Math.abs(h - peak), 24 - Math.abs(h - peak)); w += amp * Math.exp(-(d * d) / (2 * sd * sd)); }
    hw.push(w);
  }
  const hcum = []; { let s = 0; const tot = hw.reduce((a, b) => a + b, 0); for (const w of hw) { s += w / tot; hcum.push(s); } }

  // Obsessions: a track that takes over for a few weeks
  const obsessions = [];
  const topIdx = artists.map((a, i) => [a.base, i]).sort((a, b) => b[0] - a[0]).slice(0, 14).map(x => x[1]);
  for (let k = 0; k < 9; k++) {
    const ai = topIdx[Math.floor(r() * topIdx.length)];
    const s = Math.max(artists[ai].discover, Math.floor(r() * totalDays));
    obsessions.push({ ai, ti: Math.floor(r() * 4), start: s, end: s + 8 + Math.floor(r() * 18), p: 0.18 + r() * 0.15 });
  }

  const plays = [];
  for (let d = 0; d <= totalDays; d++) {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + d);
    if (r() < 0.035) continue; // days off
    const wk = date.getDay();
    const f = (wk === 0 || wk === 6 ? 1.2 : 1) * (1 + 0.25 * Math.sin(d / 365 * Math.PI * 2 + P.seed));
    const n = Math.round(P.perDay * f * (0.3 + r() * 1.4));
    // today's artist weights
    const cum = []; let s = 0;
    for (const a of artists) {
      const w = d < a.discover ? 0 : a.base * Math.max(0.12, 1 + 0.65 * Math.sin(d / a.period * Math.PI * 2 + a.phase));
      s += w; cum.push(s);
    }
    const active = obsessions.filter(o => d >= o.start && d <= o.end);
    for (let i = 0; i < n; i++) {
      let a, track;
      const ob = active.length && r() < active[0].p ? active[Math.floor(r() * active.length)] : null;
      if (ob) { a = artists[ob.ai]; track = a.tracks[ob.ti]; }
      else { a = artists[pickCum(cum, r() * s)]; track = a.tracks[pickCum(TRACK_W, r())]; }
      const h = pickCum(hcum, r());
      const t = new Date(date.getFullYear(), date.getMonth(), date.getDate(), h, Math.floor(r() * 60), Math.floor(r() * 60)).getTime();
      const skip = r() < P.skip;
      const ms = skip ? 3000 + r() * 26000 : (r() < 0.1 ? 40000 + r() * 100000 : 150000 + r() * 110000);
      plays.push({ t, ms: Math.round(ms), artist: a.name, track, skip });
    }
  }
  return plays.sort((a, b) => a.t - b.t);
}
