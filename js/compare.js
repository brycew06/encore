// Crew comparisons: compatibility, shared artists, who-heard-it-first, superlatives.

const norm = s => String(s).trim().toLowerCase();

function artistWeights(p) {
  const list = p.topArtists || [];
  const hasMin = list.some(a => a.min);
  const m = new Map();
  list.forEach((a, i) => m.set(norm(a.name), hasMin ? (a.min || 0) : list.length - i));
  let tot = 0; for (const v of m.values()) tot += v * v;
  tot = Math.sqrt(tot) || 1;
  for (const [k, v] of m) m.set(k, v / tot);
  return m;
}
function cosMap(a, b) { let s = 0; for (const [k, v] of a) { const w = b.get(k); if (w) s += v * w; } return s; }
function cosArr(a, b) {
  let s = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { s += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? s / Math.sqrt(na * nb) : 0;
}
function trackSet(p) { return new Set((p.topTracks || []).map(t => norm(t.artist) + '|' + norm(t.name))); }

export function compat(a, b) {
  const art = cosMap(artistWeights(a), artistWeights(b));
  const ta = trackSet(a), tb = trackSet(b);
  let inter = 0; for (const k of ta) if (tb.has(k)) inter++;
  const tj = inter / ((ta.size + tb.size - inter) || 1);
  let score;
  if (a.hours && b.hours) {
    const hc = Math.max(0, Math.min(1, (cosArr(a.hours, b.hours) - 0.5) * 2));
    score = 0.7 * Math.sqrt(art) + 0.15 * Math.sqrt(tj) + 0.15 * hc;
  } else {
    score = 0.82 * Math.sqrt(art) + 0.18 * Math.sqrt(tj);
  }
  return Math.round(Math.min(1, score) * 100);
}

export function compatLabel(pct) {
  if (pct >= 85) return 'Same brain';
  if (pct >= 70) return 'Aux-cord safe';
  if (pct >= 50) return 'Road-trip compatible';
  if (pct >= 30) return 'Some common ground';
  return 'Opposites attract';
}

export function shared(a, b) {
  const bm = new Map((b.topArtists || []).map((x, i) => [norm(x.name), { rank: i + 1, first: x.first }]));
  const out = [];
  (a.topArtists || []).forEach((x, i) => {
    const o = bm.get(norm(x.name));
    if (o) out.push({ name: x.name, aRank: i + 1, bRank: o.rank, aFirst: x.first, bFirst: o.first });
  });
  return out.sort((x, y) => (x.aRank + x.bRank) - (y.aRank + y.bRank));
}

// Which shared artists did A find first?
export function firsts(list) {
  let a = 0, b = 0;
  for (const s of list) {
    if (!s.aFirst || !s.bFirst || s.aFirst === s.bFirst) continue;
    if (s.aFirst < s.bFirst) a++; else b++;
  }
  return { a, b };
}

// Artists in 2+ top-50s across the whole crew
export function crewShared(profiles) {
  const m = new Map();
  profiles.forEach((p, pi) => (p.topArtists || []).forEach((x, i) => {
    const k = norm(x.name);
    if (!m.has(k)) m.set(k, { name: x.name, holders: new Map() });
    m.get(k).holders.set(pi, { rank: i + 1, first: x.first || null });
  }));
  const rows = [...m.values()].filter(r => r.holders.size > 1).map(r => {
    // earliest first-listen wins; a tie means nobody gets the credit
    let earliest = null, tie = false;
    for (const [pi, h] of r.holders) {
      if (!h.first) continue;
      if (!earliest || h.first < earliest.first) { earliest = { pi, first: h.first }; tie = false; }
      else if (h.first === earliest.first) tie = true;
    }
    if (tie) earliest = null;
    const avg = [...r.holders.values()].reduce((s, h) => s + h.rank, 0) / r.holders.size;
    return { ...r, earliest: earliest ? earliest.pi : null, score: r.holders.size * 100 - avg };
  });
  return rows.sort((a, b) => b.score - a.score);
}

const sumH = (p, hs) => { const t = p.hours.reduce((a, b) => a + b, 0) || 1; return hs.reduce((a, h) => a + p.hours[h], 0) / t; };
const pct = x => Math.round(x * 100) + '%';

export function superlatives(profiles) {
  const trend = profiles.map(() => 0);
  for (const r of crewShared(profiles)) if (r.earliest !== null) trend[r.earliest]++;
  const defs = [
    { t: 'Most minutes', f: p => p.totalMin, v: x => Math.round(x).toLocaleString() + ' min' },
    { t: 'Night owl', f: p => p.hours && sumH(p, [22, 23, 0, 1, 2, 3, 4]), v: x => pct(x) + ' after 10 PM' },
    { t: 'Early bird', f: p => p.hours && sumH(p, [5, 6, 7, 8, 9]), v: x => pct(x) + ' before 10 AM' },
    { t: 'Explorer', f: p => p.uniqueArtists, v: x => x.toLocaleString() + ' artists' },
    { t: 'Ride-or-die', f: p => p.totalMin && p.topArtists?.[0]?.min ? p.topArtists[0].min / p.totalMin : null, v: (x, p) => pct(x) + ' on ' + p.topArtists[0].name },
    { t: 'Skip-happy', f: p => p.skipRate, v: x => pct(x) + ' skipped' },
    { t: 'Streak master', f: p => p.streak, v: x => x + ' days in a row' },
    { t: 'Trendsetter', f: (p, i) => trend[i] || null, v: x => `heard ${x} shared artist${x === 1 ? '' : 's'} first` },
  ];
  const out = [];
  for (const d of defs) {
    let best = null, n = 0;
    profiles.forEach((p, i) => {
      const x = d.f(p, i);
      if (x == null || !Number.isFinite(x)) return;
      n++;
      if (!best || x > best.x) best = { x, i };
    });
    if (best && n >= 2) out.push({ title: d.t, winner: best.i, value: d.v(best.x, profiles[best.i]) });
  }
  return out;
}
