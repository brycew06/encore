// The five Game Night games. Runs on the host only.
// buildRounds → [{ pub, secret }]; scoreRound → { points: {id: n}, rows, reveal }.
import { artistInfo, trackCover, artistReach, listenersData } from '../media.js';
import { persona } from '../stats.js';

export const GAMES = [
  { key: 'deepcut', title: 'Deep Cut', tag: 'Rare answers win', time: 20, minCards: 2,
    blurb: 'Eight artists, most of them from one friend\'s Wrapped and a few decoys. Tap the most niche one that\'s really theirs. Fewer monthly listeners means more points, a decoy scores zero, and you split the points with anyone who taps the same artist.' },
  { key: 'whose', title: 'Whose Wrapped?', tag: 'Guess the listener', time: 25, minCards: 3,
    blurb: 'Clues about a mystery card show up every few seconds. Lock in whose it is. The earlier you guess right, the more you score.' },
  { key: 'cover', title: 'Cover Zoom', tag: 'Album art', time: 20, minCards: 2,
    blurb: 'A cover from someone\'s top tracks starts zoomed and blurred, then slowly comes into focus. Pick the song before everyone else does.' },
  { key: 'hl', title: 'Higher or Lower', tag: 'Quick fire', time: 12, minCards: 1,
    blurb: 'Two artists from the crew\'s lists. Which has more monthly listeners, or which did your friend actually play more? Fast answers earn bonus points.' },
  { key: 'rank', title: "Rank 'Em", tag: 'Know your friends', time: 35, minCards: 2,
    blurb: 'Put a friend\'s top 5 artists back in order. Points for every artist in the right spot, and a few for being one spot off.' },
  { key: 'minutes', title: 'Minutes Guess', tag: 'Slide to guess', time: 20, minCards: 1, needsMinutes: 1,
    blurb: 'How many minutes did your friend listen this year? Slide to your guess. Closest guess wins the round.' },
  { key: 'versus', title: 'Who Listened More?', tag: 'Head to head', time: 12, minCards: 2, needsMinutes: 2,
    blurb: 'Two friends go head to head: who listened more this year, or who has an artist higher on their list? Be fast.' },
  { key: 'common', title: 'Common Ground', tag: 'Connections', time: 20, minCards: 2,
    blurb: 'One artist, and the question: who in the room has them in their Wrapped? Tap everyone you think does. Shows how your music connects.' },
];
/** Order and default round counts for a full Encore night. */
export const SET_ORDER = ['hl', 'minutes', 'cover', 'whose', 'common', 'deepcut', 'versus', 'rank'];
export const gameByKey = k => GAMES.find(g => g.key === k);

const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = a => a[Math.floor(Math.random() * a.length)];
const withTimeout = (p, ms, fallback) => Promise.race([p, new Promise(r => setTimeout(() => r(fallback), ms))]);
const splitArtists = s => String(s || '').split(/\s*,\s*/).map(x => x.trim()).filter(Boolean);
const firstArtist = s => splitArtists(s)[0] || '';

/** Every artist in someone's Wrapped: top artists first, then everyone on their top songs. */
export function artistPool(card) {
  const seen = new Set(), out = [];
  const add = n => { const k = normName(n); if (k && !seen.has(k)) { seen.add(k); out.push(n); } };
  (card.topArtists || []).forEach(a => add(a.name));
  (card.topTracks || []).forEach(t => splitArtists(t.artist).forEach(add));
  return out;
}

// ---------- answer matching ----------
export function normName(s) {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').replace(/^the /, '').trim();
}
function lev(a, b) {
  const m = a.length, n = b.length, d = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = d[0]; d[0] = i;
    for (let j = 1; j <= n; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
  }
  return d[n];
}
export function matchName(input, cands) {
  const n = normName(input);
  if (n.length < 2) return null;
  const list = cands.map(c => [normName(c), c]);
  let hit = list.find(([k]) => k === n) || list.find(([k]) => k.replace(/ /g, '') === n.replace(/ /g, ''));
  if (hit) return hit[1];
  let best = null, bd = 99;
  for (const [k, c] of list) {
    const tol = k.length >= 10 ? 2 : k.length >= 5 ? 1 : 0;
    const d = lev(k, n);
    if (d <= tol && d < bd) { bd = d; best = c; }
  }
  return best;
}

// ---------- round builders ----------
/** Can this game be played with these players? Returns '' when yes, or the reason it can't. */
export function gameBlocker(g, players) {
  const cards = players.filter(p => p.card || p.hasCard);
  if (cards.length < g.minCards) return `needs ${g.minCards} cards`;
  if (g.needsMinutes && cards.filter(p => (p.card?.totalMin ?? p.min) > 0).length < g.needsMinutes) return `needs ${g.needsMinutes} with minutes`;
  if (players.length < 2 && ['minutes', 'versus', 'common'].includes(g.key)) return 'needs 2 players';
  return '';
}

export async function buildRounds(key, players, limit = 99) {
  const cards = players.filter(p => p.card);
  let out = [];
  if (key === 'deepcut') out = await deepCutRounds(cards, Math.min(limit, 7));
  if (key === 'whose') out = await whoseRounds(cards, players, Math.min(limit, 6));
  if (key === 'cover') out = await coverRounds(cards, Math.min(limit, 6));
  if (key === 'hl') out = await hlRounds(cards, Math.min(limit, 8));
  if (key === 'rank') out = await rankRounds(cards, Math.min(limit, 6));
  if (key === 'minutes') out = minutesRounds(cards, Math.min(limit, 6));
  if (key === 'versus') out = await versusRounds(cards, Math.min(limit, 6));
  if (key === 'common') out = await commonRounds(cards, players, Math.min(limit, 6));
  return out.slice(0, limit).map(r => ({ ...r, key }));
}

async function deepCutRounds(cards, limit) {
  const L = await listenersData();
  const pools = new Map(cards.map(P => [P.id, artistPool(P.card)]));
  const order = shuffle(cards);
  const rounds = [];
  for (let i = 0; i < limit + 3 && rounds.length < limit; i++) {
    const P = order[i % order.length];
    const own = pools.get(P.id);
    const ownKeys = new Set(own.map(normName));
    const top = shuffle(own.slice(0, P.card.topArtists.length > 5 ? 15 : 5)).slice(0, 2);
    const rest = shuffle(own.filter(n => !top.includes(n)));
    const real = [...top, ...rest].slice(0, 6);
    // decoys: other people's artists first, then well-known names from the listener chart
    const decoyPool = shuffle([...new Set(cards.filter(Q => Q !== P).flatMap(Q => pools.get(Q.id)))].filter(n => !ownKeys.has(normName(n))));
    const fill = shuffle(L.names.slice(0, 600)).filter(n => !ownKeys.has(normName(n)));
    const need = Math.max(2, 8 - real.length);
    const decoys = [...decoyPool.slice(0, need), ...fill].slice(0, need);
    if (real.length < 3) continue;
    const names = shuffle([...real, ...decoys]);
    const infos = await Promise.all(names.map(n => withTimeout(artistInfo(n), 4000, {})));
    rounds.push({
      pub: { kind: 'tiles', prompt: `Tap the most niche artist in ${P.name}'s Wrapped`, sub: "Some of these aren't theirs. Fewer monthly listeners = more points. Same pick = split points.",
        tiles: names.map((n, k) => ({ name: n, picture: infos[k].picture || null })), sitOut: [P.id] },
      secret: { owner: P.id, real: names.filter(n => ownKeys.has(normName(n))) },
    });
    names.forEach(n => artistReach(n)); // warm listener lookups for scoring
  }
  return rounds;
}

async function whoseRounds(cards, players, limit) {
  const targets = shuffle(cards).slice(0, limit);
  const choices = players.map(p => ({ id: p.id, name: p.name, color: p.color }));
  return Promise.all(targets.map(async T => {
    const c = T.card, clues = [];
    if (c.hours) { const p = persona(c.hours); clues.push({ text: `Listening personality: ${p.name}. Peaks around ${(p.peak % 12 || 12) + (p.peak < 12 ? ' AM' : ' PM')}.` }); }
    if (c.genre) clues.push({ text: `Top genre: ${c.genre}.` });
    if (c.totalMin) clues.push({ text: `${Math.round(c.totalMin).toLocaleString()} minutes this year${c.uniqueArtists ? ` across ${c.uniqueArtists.toLocaleString()} artists` : ''}.` });
    const pool = artistPool(c), deepList = pool.slice(Math.min(pool.length - 1, c.topArtists.length > 5 ? 25 : 5));
    const deep = pick(deepList.length ? deepList : pool);
    if (deep) { const info = await withTimeout(artistInfo(deep), 4000, {}); clues.push({ text: `A deep cut from their Wrapped: ${deep}.`, img: info.picture || null, round: true }); }
    const tr = c.topTracks?.[Math.floor(Math.random() * Math.min(5, c.topTracks.length))];
    if (tr) { const cover = await withTimeout(trackCover(firstArtist(tr.artist), tr.name), 4000, null); clues.push({ text: `One of their top songs: "${tr.name}" by ${tr.artist}.`, img: cover }); }
    const one = c.topArtists[0];
    if (one) { const info = await withTimeout(artistInfo(one.name), 4000, {}); clues.push({ text: `Their #1 artist: ${one.name}.`, img: info.picture || null, round: true }); }
    return { pub: { kind: 'clues', prompt: 'Whose Wrapped is this?', sub: 'A new clue every 5 seconds. Guess early for more points.', clues, clueEvery: 5, choices, sitOut: [] }, secret: { owner: T.id, secretSitOut: [T.id] } };
  }));
}

async function coverRounds(cards, limit) {
  const allTracks = cards.flatMap(P => (P.card.topTracks || []).slice(0, 25).map(t => ({ ...t, owner: P.id })));
  const rounds = [];
  const owners = shuffle(cards);
  for (let i = 0; rounds.length < limit && i < limit * 3; i++) {
    const P = owners[i % owners.length];
    const t = pick((P.card.topTracks || []).slice(0, 15));
    if (!t || rounds.some(r => r.secret.track.name === t.name)) continue;
    const cover = await withTimeout(trackCover(firstArtist(t.artist), t.name), 5000, null);
    if (!cover) continue;
    const label = x => `${x.name} — ${x.artist}`;
    const decoys = shuffle(allTracks.filter(x => x.name !== t.name && x.artist !== t.artist)).filter((x, k, arr) => arr.findIndex(y => y.name === x.name) === k).slice(0, 3);
    const options = shuffle([t, ...decoys]);
    rounds.push({ pub: { kind: 'cover', prompt: 'Name that cover', sub: 'From someone\'s top tracks. It sharpens as the clock runs down.', cover, choices: options.map(label), sitOut: [] },
      secret: { track: t, answer: options.indexOf(t), owner: P.id, secretSitOut: [P.id] } });
  }
  return rounds;
}

async function hlRounds(cards, limit) {
  const names = shuffle([...new Set(cards.flatMap(c => artistPool(c.card)))]).slice(0, 36);
  const infos = (await withTimeout(Promise.all(names.map(n => artistReach(n))), 9000, [])).filter(Boolean);
  const rounds = [];
  const used = new Set();
  for (let k = 0; k < 40 && rounds.length < limit; k++) {
    const useMin = k % 3 === 2 && cards.some(c => c.card.kind === 'export');
    if (useMin) {
      const P = pick(cards.filter(c => c.card.kind === 'export'));
      const top = P.card.topArtists.slice(0, 20);
      const a = pick(top), b = pick(top);
      if (!a || !b || a === b || Math.abs(a.min - b.min) < 5) continue;
      const [ia, ib] = await Promise.all([withTimeout(artistInfo(a.name), 3000, {}), withTimeout(artistInfo(b.name), 3000, {})]);
      rounds.push({ pub: { kind: 'hl', prompt: `Who did ${P.name} play more?`, sub: 'Minutes this year.', a: { name: a.name, picture: ia.picture || null }, b: { name: b.name, picture: ib.picture || null }, sitOut: [P.id] },
        secret: { answer: a.min > b.min ? 'a' : 'b', va: `${a.min.toLocaleString()} min`, vb: `${b.min.toLocaleString()} min` } });
    } else {
      if (infos.length < 2) continue;
      const a = pick(infos), b = pick(infos);
      const key = [a.name, b.name].sort().join('|');
      if (a === b || used.has(key) || (!a.listeners && !b.listeners)) continue;
      if (a.listeners && b.listeners && Math.max(a.listeners, b.listeners) / Math.min(a.listeners, b.listeners) < 1.15) continue;
      used.add(key);
      rounds.push({ pub: { kind: 'hl', prompt: 'Who has more monthly listeners?', sub: 'Spotify monthly listeners, via kworb.net.', a: { name: a.name, picture: a.picture }, b: { name: b.name, picture: b.picture }, sitOut: [] },
        secret: { answer: (a.listeners || 0) > (b.listeners || 0) ? 'a' : 'b', va: a.short, vb: b.short } });
    }
  }
  return rounds;
}

async function rankRounds(cards, limit) {
  return Promise.all(shuffle(cards).slice(0, limit).filter(P => P.card.topArtists.length >= 5).map(async P => {
    const top = P.card.topArtists.slice(0, 5);
    const infos = await Promise.all(top.map(a => withTimeout(artistInfo(a.name), 4000, {})));
    const items = shuffle(top.map((a, i) => ({ name: a.name, picture: infos[i].picture || null })));
    return { pub: { kind: 'rank', prompt: `Rank ${P.name}'s top 5 artists`, sub: 'Tap them in order, #1 first.', items, sitOut: [P.id] },
      secret: { order: top.map(a => a.name), detail: top.map(a => a.min != null ? `${a.min.toLocaleString()} min` : '') } };
  }));
}

const fmtMin = m => Math.round(m).toLocaleString() + ' min';
export const MINUTES_MAX = 200000;

function minutesRounds(cards, limit) {
  return shuffle(cards.filter(P => P.card.totalMin > 0)).slice(0, limit).map(P => ({
    pub: { kind: 'slider', prompt: `How many minutes did ${P.name} listen this year?`, sub: 'Slide to your guess. Closest wins.', min: 0, max: Math.max(MINUTES_MAX, Math.ceil(P.card.totalMin / 50000) * 50000), step: 500, about: P.id, sitOut: [P.id] },
    secret: { owner: P.id, answer: Math.round(P.card.totalMin) },
  }));
}

async function versusRounds(cards, limit) {
  const withMin = cards.filter(P => P.card.totalMin > 0);
  const rounds = [], used = new Set();
  const pairs = [];
  for (let i = 0; i < cards.length; i++) for (let j = i + 1; j < cards.length; j++) pairs.push([cards[i], cards[j]]);
  for (const [A, B] of shuffle(pairs)) {
    if (rounds.length >= limit) break;
    // an artist both of them have: who has it higher?
    const pa = artistPool(A.card), pb = artistPool(B.card);
    const shared = pa.filter(n => pb.some(m => normName(m) === normName(n)));
    const both = withMin.includes(A) && withMin.includes(B) && Math.abs(A.card.totalMin - B.card.totalMin) > 200;
    const useArtist = shared.length && (!both || rounds.length % 2 === 1);
    const [a, b] = Math.random() < .5 ? [A, B] : [B, A];
    if (useArtist) {
      const n = pick(shared.slice(0, 12));
      const ia = pa.findIndex(x => normName(x) === normName(n)), ib = pb.findIndex(x => normName(x) === normName(n));
      if (ia === ib || used.has('a' + normName(n))) continue;
      used.add('a' + normName(n));
      const info = await withTimeout(artistInfo(n), 4000, {});
      const posA = pa.findIndex(x => normName(x) === normName(n)), posB = pb.findIndex(x => normName(x) === normName(n));
      const pos = P => P === A ? posA : posB;
      const label = (P, k) => k < (P.card.topArtists || []).length ? `#${k + 1} artist` : 'on their top songs';
      rounds.push({ pub: { kind: 'players', prompt: `Who has ${n} higher in their Wrapped?`, sub: 'Higher on the list = more listening.', img: info.picture || null, a: a.id, b: b.id, sitOut: [] },
        secret: { answer: pos(a) < pos(b) ? 'a' : 'b', va: label(a, pos(a)), vb: label(b, pos(b)), img: info.picture || null } });
    } else if (both) {
      if (used.has(A.id + B.id)) continue;
      used.add(A.id + B.id);
      rounds.push({ pub: { kind: 'players', prompt: 'Who listened more this year?', sub: 'Total minutes on Spotify.', a: a.id, b: b.id, sitOut: [] },
        secret: { answer: a.card.totalMin > b.card.totalMin ? 'a' : 'b', va: fmtMin(a.card.totalMin), vb: fmtMin(b.card.totalMin) } });
    }
  }
  return rounds;
}

async function commonRounds(cards, players, limit) {
  const holders = new Map(); // artist key -> { name, who: [{id, pos}] }
  for (const P of cards) artistPool(P.card).forEach((n, pos) => {
    const k = normName(n);
    if (!holders.has(k)) holders.set(k, { name: n, who: [] });
    const h = holders.get(k);
    if (!h.who.some(w => w.id === P.id)) h.who.push({ id: P.id, pos });
  });
  const all = [...holders.values()];
  // mostly artists two or more people share (that's the connection), plus a few only one person has
  const shared = shuffle(all.filter(h => h.who.length >= 2 && h.who.length < cards.length || (cards.length === 2 && h.who.length === 2)));
  const solo = shuffle(all.filter(h => h.who.length === 1 && h.who[0].pos < 30));
  const picks = [];
  for (let i = 0; picks.length < limit && (shared.length || solo.length); i++) {
    const src = (i % 3 === 2 || !shared.length) ? solo : shared;
    const h = src.shift(); if (h) picks.push(h);
  }
  const choices = players.map(p => ({ id: p.id, name: p.name, color: p.color }));
  return Promise.all(picks.map(async h => {
    const info = await withTimeout(artistInfo(h.name), 4000, {});
    return { pub: { kind: 'multi', prompt: `Who has ${h.name} in their Wrapped?`, sub: 'Tap everyone you think does, then lock in. Wrong taps cost points.', img: info.picture || null, choices, sitOut: [] },
      secret: { who: h.who, name: h.name, img: info.picture || null } };
  }));
}

/** How alike two Wrapped cards are, 0–100: shared artists, weighted toward the top of each list. */
export function musicMatch(a, b) {
  // cosine similarity of rank-weighted artist lists: same artists in the same order = 100
  const vec = c => new Map(artistPool(c).slice(0, 120).map((n, k) => [normName(n), 1 / Math.sqrt(1 + k)]));
  const va = vec(a), vb = vec(b);
  let dot = 0, na = 0, nb = 0;
  for (const [k, v] of va) { na += v * v; if (vb.has(k)) dot += v * vb.get(k); }
  for (const [, v] of vb) nb += v * v;
  if (!na || !nb) return 0;
  return Math.round(100 * Math.pow(dot / Math.sqrt(na * nb), .6));
}
/** The shared artists two cards have, best-ranked first. */
export function sharedArtists(a, b) {
  const pb = artistPool(b), kb = new Map(pb.map((n, k) => [normName(n), k]));
  return artistPool(a).map((n, k) => ({ n, s: k + (kb.get(normName(n)) ?? 1e9) })).filter(x => x.s < 1e9).sort((x, y) => x.s - y.s).map(x => x.n);
}

/**
 * Turn a round's raw scores into placement points: you get one point for every player you beat
 * (ties share a place). With two players that's simply 1 for the winner. Scoring nothing = 0.
 */
export function placements(raw, ids) {
  const out = {};
  for (const id of ids) {
    const mine = raw[id] || 0;
    out[id] = mine > 0 ? ids.filter(o => o !== id && (raw[o] || 0) < mine).length : 0;
  }
  return out;
}

// ---------- scoring ----------
// answers: Map(id → { value, at }) where `at` is ms after the round started
export async function scoreRound(key, round, answers, players, timeSec) {
  const points = {}, rows = [];
  const S = round.secret, nameOf = id => players.find(p => p.id === id)?.name || '?';
  const speed = at => Math.max(0, 1 - at / (timeSec * 1000));

  if (key === 'deepcut') {
    const tiles = round.pub.tiles, real = new Set(S.real);
    const reach = await withTimeout(Promise.all(tiles.map(t => artistReach(t.name))), 6000, []);
    const reachOf = n => reach.find(r => r && r.name === n) || { score: 50, short: '?', label: '' };
    const counts = new Map();
    for (const [, a] of answers) { const n = tiles[a.value]?.name; if (n && real.has(n)) counts.set(n, (counts.get(n) || 0) + 1); }
    let misses = 0;
    for (const [id, a] of answers) {
      const t = tiles[a.value];
      if (!t || !real.has(t.name)) { misses++; points[id] = 0; rows.push({ id, answer: t ? t.name : '—', points: 0, note: `Not in ${nameOf(S.owner)}'s Wrapped` }); continue; }
      const r = reachOf(t.name), k = counts.get(t.name);
      const pts = Math.round(r.score / k);
      points[id] = pts;
      rows.push({ id, answer: t.name, points: pts, note: `${r.label}${k > 1 ? ` · split ${k} ways` : ''}`, img: t.picture });
    }
    const eligible = players.filter(p => !round.pub.sitOut.includes(p.id) && p.connected).length;
    misses += Math.max(0, eligible - answers.size);
    if (misses) { points[S.owner] = (points[S.owner] || 0) + misses * 15; rows.push({ id: S.owner, answer: '(their Wrapped)', points: misses * 15, note: '+15 for each miss' }); }
    const picks = new Map();
    for (const [id, a] of answers) { const n = tiles[a.value]?.name; if (n) picks.set(n, [...(picks.get(n) || []), id]); }
    const realTiles = tiles.filter(t => real.has(t.name));
    const best = realTiles.slice().sort((x, y) => reachOf(y.name).score - reachOf(x.name).score)[0];
    return { points, rows: rows.sort((a, b) => b.points - a.points), reveal: {
      title: best ? `Deepest cut: ${best.name}` : 'Answers', sub: best ? reachOf(best.name).label : '', img: best?.picture || null,
      tiles: tiles.map(t => ({ name: t.name, picture: t.picture, label: real.has(t.name) ? reachOf(t.name).short : 'Not theirs', decoy: !real.has(t.name), best: t === best, by: picks.get(t.name) || [] })),
    } };
  }

  if (key === 'whose') {
    let wrong = 0;
    for (const [id, a] of answers) {
      const ok = a.value === S.owner;
      const clue = Math.min(round.pub.clues.length, Math.floor(a.at / (round.pub.clueEvery * 1000)) + 1);
      const pts = ok ? Math.max(20, 120 - clue * 20) : 0;
      if (!ok) wrong++;
      points[id] = pts;
      rows.push({ id, answer: nameOf(a.value), points: pts, note: ok ? `on clue ${clue}` : 'wrong' });
    }
    if (wrong) { points[S.owner] = (points[S.owner] || 0) + wrong * 10; rows.push({ id: S.owner, answer: '(mystery card)', points: wrong * 10, note: '+10 for each wrong guess' }); }
    return { points, rows: rows.sort((a, b) => b.points - a.points), reveal: { title: `It was ${nameOf(S.owner)}!`, ownerId: S.owner } };
  }

  if (key === 'cover') {
    for (const [id, a] of answers) {
      const ok = a.value === S.answer;
      const pts = ok ? 40 + Math.round(80 * speed(a.at)) : 0;
      points[id] = pts;
      rows.push({ id, answer: round.pub.choices[a.value] || '—', points: pts, note: ok ? `${(a.at / 1000).toFixed(1)}s` : 'wrong' });
    }
    return { points, rows: rows.sort((a, b) => b.points - a.points), reveal: { title: `${S.track.name} — ${S.track.artist}`, sub: `From ${nameOf(S.owner)}'s top tracks`, img: round.pub.cover, square: true } };
  }

  if (key === 'hl') {
    for (const [id, a] of answers) {
      const ok = a.value === S.answer;
      const pts = ok ? 60 + Math.round(60 * speed(a.at)) : 0;
      points[id] = pts;
      rows.push({ id, answer: a.value === 'a' ? round.pub.a.name : round.pub.b.name, points: pts, note: ok ? `${(a.at / 1000).toFixed(1)}s` : 'wrong' });
    }
    const win = S.answer === 'a' ? round.pub.a : round.pub.b;
    return { points, rows: rows.sort((a, b) => b.points - a.points), reveal: { title: `${win.name} wins`, sub: `${round.pub.a.name}: ${S.va} · ${round.pub.b.name}: ${S.vb}`, img: win.picture, hl: { va: S.va, vb: S.vb, answer: S.answer } } };
  }

  if (key === 'rank') {
    for (const [id, a] of answers) {
      const order = Array.isArray(a.value) ? a.value : [];
      let pts = 0, exact = 0;
      order.forEach((name, i) => { const j = S.order.indexOf(name); if (j === i) { pts += 20; exact++; } else if (Math.abs(j - i) === 1) pts += 8; });
      points[id] = pts;
      rows.push({ id, answer: `${exact}/5 exact`, points: pts, note: '' });
    }
    return { points, rows: rows.sort((a, b) => b.points - a.points), reveal: { title: 'The real order', list: S.order.map((n, i) => `${i + 1}. ${n}${S.detail[i] ? ' · ' + S.detail[i] : ''}`) } };
  }
  if (key === 'minutes') {
    const A = S.answer;
    for (const [id, a] of answers) {
      const g = +a.value || 0, off = Math.abs(g - A);
      const pts = Math.round(100 * Math.pow(Math.max(0, 1 - off / A), 2));
      points[id] = pts;
      rows.push({ id, answer: fmtMin(g), points: pts, note: off < 1 ? 'exact!' : `off by ${Math.round(off).toLocaleString()}` });
    }
    const days = (A / 1440).toFixed(1);
    return { points, rows: rows.sort((a, b) => b.points - a.points), reveal: { title: `${nameOf(S.owner)}: ${A.toLocaleString()} minutes`, sub: `That's ${days} days of music.`, ownerId: S.owner,
      slider: { answer: A, max: round.pub.max, guesses: [...answers].map(([id, a]) => ({ id, v: +a.value || 0 })) } } };
  }

  if (key === 'versus') {
    for (const [id, a] of answers) {
      const ok = a.value === S.answer;
      const pts = ok ? 60 + Math.round(60 * speed(a.at)) : 0;
      points[id] = pts;
      rows.push({ id, answer: nameOf(a.value === 'a' ? round.pub.a : round.pub.b), points: pts, note: ok ? `${(a.at / 1000).toFixed(1)}s` : 'wrong' });
    }
    const winId = S.answer === 'a' ? round.pub.a : round.pub.b;
    return { points, rows: rows.sort((a, b) => b.points - a.points), reveal: { title: `${nameOf(winId)} wins`, sub: `${nameOf(round.pub.a)}: ${S.va} · ${nameOf(round.pub.b)}: ${S.vb}`, ownerId: S.img ? null : winId, img: S.img || null } };
  }

  if (key === 'common') {
    const truth = new Set(S.who.map(w => w.id));
    for (const [id, a] of answers) {
      const sel = Array.isArray(a.value) ? [...new Set(a.value)].filter(x => players.some(p => p.id === x)) : [];
      const right = sel.filter(x => truth.has(x)).length, wrong = sel.length - right;
      const exact = right === truth.size && !wrong;
      const pts = Math.max(0, right * 40 - wrong * 25 + (exact ? 30 : 0));
      points[id] = pts;
      rows.push({ id, answer: sel.length ? sel.map(nameOf).join(', ') : 'nobody', points: pts, note: exact ? 'all right!' : `${right} right${wrong ? `, ${wrong} wrong` : ''}` });
    }
    const where = k => k < 5 ? `#${k + 1} artist` : 'top songs';
    const list = S.who.map(w => `${nameOf(w.id)} · ${where(w.pos)}`);
    return { points, rows: rows.sort((a, b) => b.points - a.points), reveal: {
      title: S.who.length > 1 ? `Common ground: ${S.name}` : `Only ${nameOf(S.who[0].id)} has ${S.name}`, sub: S.who.length > 1 ? `${S.who.length} of you share them.` : 'A solo pick.', img: S.img, list, holders: S.who.map(w => w.id) } };
  }
  return { points, rows, reveal: {} };
}
