// The five Game Night games. Runs on the host only.
// buildRounds → [{ pub, secret }]; scoreRound → { points: {id: n}, rows, reveal }.
import { artistInfo, trackCover, nicheScore, fansLabel } from '../media.js';
import { crewShared } from '../compare.js';
import { persona } from '../stats.js';

export const GAMES = [
  { key: 'deepcut', title: 'Deep Cut', tag: 'Rare answers win', time: 25, minCards: 2,
    blurb: 'Type an artist that fits the prompt. Wrong answers score zero. Right answers score more the fewer fans the artist has, and you share the points if someone else names the same one.' },
  { key: 'whose', title: 'Whose Wrapped?', tag: 'Guess the listener', time: 25, minCards: 3,
    blurb: 'Clues about a mystery card show up every few seconds. Lock in whose it is. The earlier you guess right, the more you score.' },
  { key: 'cover', title: 'Cover Zoom', tag: 'Album art', time: 20, minCards: 2,
    blurb: 'A cover from someone\'s top tracks starts zoomed and blurred, then slowly comes into focus. Pick the song before everyone else does.' },
  { key: 'hl', title: 'Higher or Lower', tag: 'Quick fire', time: 12, minCards: 1,
    blurb: 'Two artists from the crew\'s lists. Which has more fans, or which did your friend actually play more? Fast answers earn bonus points.' },
  { key: 'rank', title: "Rank 'Em", tag: 'Know your friends', time: 35, minCards: 2,
    blurb: 'Put a friend\'s top 5 artists back in order. Points for every artist in the right spot, and a few for being one spot off.' },
];
export const gameByKey = k => GAMES.find(g => g.key === k);

const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = a => a[Math.floor(Math.random() * a.length)];
const withTimeout = (p, ms, fallback) => Promise.race([p, new Promise(r => setTimeout(() => r(fallback), ms))]);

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
export async function buildRounds(key, players) {
  const cards = players.filter(p => p.card);
  if (key === 'deepcut') return deepCutRounds(cards);
  if (key === 'whose') return whoseRounds(cards, players);
  if (key === 'cover') return coverRounds(cards);
  if (key === 'hl') return hlRounds(cards);
  if (key === 'rank') return rankRounds(cards);
  return [];
}

function deepCutRounds(cards) {
  const pool = [];
  for (const P of cards) {
    pool.push({ type: 'top', prompt: `Name an artist in ${P.name}'s top 50`, sitOut: [P.id], cands: P.card.topArtists.map(a => a.name), owner: P.id });
    const yr = String(P.card.year);
    const disc = P.card.topArtists.filter(a => a.first?.startsWith(yr)).map(a => a.name);
    if (disc.length >= 3) pool.push({ type: 'disc', prompt: `Name an artist ${P.name} discovered in ${yr}`, sub: 'First-ever play this year, and still made their top 50.', sitOut: [P.id], cands: disc, owner: P.id });
    for (const Q of cards) {
      if (Q === P) continue;
      const qs = new Set(Q.card.topArtists.map(a => normName(a.name)));
      const diff = P.card.topArtists.filter(a => !qs.has(normName(a.name))).map(a => a.name);
      if (diff.length >= 5) pool.push({ type: 'diff', prompt: `Name an artist in ${P.name}'s top 50 that's NOT in ${Q.name}'s`, sitOut: [P.id], cands: diff, owner: P.id });
    }
  }
  const shared = crewShared(cards.map(c => c.card)).map(r => r.name);
  if (shared.length >= 3) pool.push({ type: 'shared', prompt: 'Name an artist that two or more of you have in your top 50', sitOut: [], cands: shared }, { type: 'shared', prompt: 'Name ANY artist from anyone\'s top 50 here', sub: 'Easy to get right. Hard to get rare.', sitOut: [], cands: [...new Set(cards.flatMap(c => c.card.topArtists.map(a => a.name)))] });

  // one "top" round per player first, then fill with variety
  const tops = shuffle(pool.filter(p => p.type === 'top'));
  const rest = shuffle(pool.filter(p => p.type !== 'top'));
  const chosen = [...tops.slice(0, 4), ...rest].slice(0, 7);
  while (chosen.length < 7 && tops.length) chosen.push(tops[chosen.length % tops.length]);
  return shuffle(chosen).map(r => {
    r.cands.forEach(name => artistInfo(name)); // warm the cache in the background
    return { pub: { kind: 'text', prompt: r.prompt, sub: r.sub || 'Rarer artist = more points.', sitOut: r.sitOut, placeholder: 'Type an artist…' }, secret: r };
  });
}

async function whoseRounds(cards, players) {
  const targets = shuffle(cards).slice(0, 6);
  const choices = players.map(p => ({ id: p.id, name: p.name, color: p.color }));
  return Promise.all(targets.map(async T => {
    const c = T.card, clues = [];
    if (c.hours) { const p = persona(c.hours); clues.push({ text: `Listening personality: ${p.name}. Peaks around ${(p.peak % 12 || 12) + (p.peak < 12 ? ' AM' : ' PM')}.` }); }
    if (c.totalMin) clues.push({ text: `${Math.round(c.totalMin).toLocaleString()} minutes this year across ${(c.uniqueArtists || 0).toLocaleString()} artists.` });
    const deep = c.topArtists[Math.min(c.topArtists.length - 1, 30 + Math.floor(Math.random() * 15))] || c.topArtists[c.topArtists.length - 1];
    if (deep) { const info = await withTimeout(artistInfo(deep.name), 4000, {}); clues.push({ text: `A deep cut from their top 50: ${deep.name}.`, img: info.picture || null, round: true }); }
    const tr = c.topTracks?.[Math.floor(Math.random() * Math.min(5, c.topTracks.length))];
    if (tr) { const cover = await withTimeout(trackCover(tr.artist, tr.name), 4000, null); clues.push({ text: `One of their top songs: "${tr.name}" by ${tr.artist}.`, img: cover }); }
    const one = c.topArtists[0];
    if (one) { const info = await withTimeout(artistInfo(one.name), 4000, {}); clues.push({ text: `Their #1 artist: ${one.name}.`, img: info.picture || null, round: true }); }
    return { pub: { kind: 'clues', prompt: 'Whose Wrapped is this?', sub: 'A new clue every 5 seconds. Guess early for more points.', clues, clueEvery: 5, choices, sitOut: [] }, secret: { owner: T.id, secretSitOut: [T.id] } };
  }));
}

async function coverRounds(cards) {
  const allTracks = cards.flatMap(P => (P.card.topTracks || []).slice(0, 25).map(t => ({ ...t, owner: P.id })));
  const rounds = [];
  const owners = shuffle(cards);
  for (let i = 0; rounds.length < 6 && i < 18; i++) {
    const P = owners[i % owners.length];
    const t = pick((P.card.topTracks || []).slice(0, 15));
    if (!t || rounds.some(r => r.secret.track.name === t.name)) continue;
    const cover = await withTimeout(trackCover(t.artist, t.name), 5000, null);
    if (!cover) continue;
    const label = x => `${x.name} — ${x.artist}`;
    const decoys = shuffle(allTracks.filter(x => x.name !== t.name && x.artist !== t.artist)).filter((x, k, arr) => arr.findIndex(y => y.name === x.name) === k).slice(0, 3);
    const options = shuffle([t, ...decoys]);
    rounds.push({ pub: { kind: 'cover', prompt: 'Name that cover', sub: 'From someone\'s top tracks. It sharpens as the clock runs down.', cover, choices: options.map(label), sitOut: [] },
      secret: { track: t, answer: options.indexOf(t), owner: P.id, secretSitOut: [P.id] } });
  }
  return rounds;
}

async function hlRounds(cards) {
  const names = shuffle([...new Set(cards.flatMap(c => c.card.topArtists.map(a => a.name)))]).slice(0, 30);
  const infos = (await withTimeout(Promise.all(names.map(n => artistInfo(n))), 9000, [])).filter(i => i && i.fans != null);
  const rounds = [];
  const used = new Set();
  for (let k = 0; k < 40 && rounds.length < 8; k++) {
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
      if (a === b || used.has(key) || Math.max(a.fans, b.fans) / Math.max(1, Math.min(a.fans, b.fans)) < 1.2) continue;
      used.add(key);
      rounds.push({ pub: { kind: 'hl', prompt: 'Who has more fans?', sub: 'Fan counts from Deezer.', a: { name: a.name, picture: a.picture }, b: { name: b.name, picture: b.picture }, sitOut: [] },
        secret: { answer: a.fans > b.fans ? 'a' : 'b', va: fansLabel(a.fans), vb: fansLabel(b.fans) } });
    }
  }
  return rounds;
}

async function rankRounds(cards) {
  return Promise.all(shuffle(cards).slice(0, 6).filter(P => P.card.topArtists.length >= 5).map(async P => {
    const top = P.card.topArtists.slice(0, 5);
    const infos = await Promise.all(top.map(a => withTimeout(artistInfo(a.name), 4000, {})));
    const items = shuffle(top.map((a, i) => ({ name: a.name, picture: infos[i].picture || null })));
    return { pub: { kind: 'rank', prompt: `Rank ${P.name}'s top 5 artists`, sub: 'Tap them in order, #1 first.', items, sitOut: [P.id] },
      secret: { order: top.map(a => a.name), detail: top.map(a => a.min != null ? `${a.min.toLocaleString()} min` : '') } };
  }));
}

// ---------- scoring ----------
// answers: Map(id → { value, at }) where `at` is ms after the round started
export async function scoreRound(key, round, answers, players, timeSec) {
  const points = {}, rows = [];
  const S = round.secret, nameOf = id => players.find(p => p.id === id)?.name || '?';
  const speed = at => Math.max(0, 1 - at / (timeSec * 1000));

  if (key === 'deepcut') {
    const matched = new Map();
    for (const [id, a] of answers) matched.set(id, matchName(a.value, S.cands));
    const counts = new Map();
    for (const m of matched.values()) if (m) counts.set(m, (counts.get(m) || 0) + 1);
    let misses = 0;
    for (const [id, a] of answers) {
      const m = matched.get(id);
      if (!m) { misses++; rows.push({ id, answer: a.value, points: 0, note: 'Not on the list' }); points[id] = 0; continue; }
      const info = await withTimeout(artistInfo(m), 5000, { fans: null });
      const k = counts.get(m);
      const pts = Math.round(nicheScore(info.fans) / Math.sqrt(k));
      points[id] = pts;
      rows.push({ id, answer: m, points: pts, note: `${fansLabel(info.fans)}${k > 1 ? ` · shared by ${k}` : ''}`, img: info.picture || null });
    }
    const eligible = players.filter(p => !round.pub.sitOut.includes(p.id) && p.connected).length;
    misses += Math.max(0, eligible - answers.size);
    if (S.owner && misses) { points[S.owner] = (points[S.owner] || 0) + misses * 15; rows.push({ id: S.owner, answer: '(answer key)', points: misses * 15, note: `+15 for each miss` }); }
    const infos = await withTimeout(Promise.all(S.cands.slice(0, 50).map(n => artistInfo(n))), 3500, []);
    const deepest = infos.filter(i => i && i.fans != null).sort((a, b) => a.fans - b.fans)[0];
    return { points, rows: rows.sort((a, b) => b.points - a.points), reveal: { title: deepest ? `Deepest possible cut: ${deepest.name}` : 'Answers', sub: deepest ? fansLabel(deepest.fans) : '', img: deepest?.picture || null } };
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
  return { points, rows, reveal: {} };
}
