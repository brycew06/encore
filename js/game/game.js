// Game Night: host engine + UI for host and guests.
import { createScene, PROFILE_COLORS } from '../scene.js';
import { createHost, joinRoom, cleanCode } from './net.js';
import { GAMES, gameByKey, buildRounds, scoreRound, gameBlocker, placements, SET_ORDER, musicMatch, sharedArtists } from './games.js';
import { validate } from '../share.js';
import { summarize } from '../stats.js';
import { demoPlays, PERSONAS } from '../demo.js';
import { openScan, enableDropToScan } from '../scan.js';
import { hiRes, artistInfo } from '../media.js';

const $ = id => document.getElementById(id);
const app = $('app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const initial = n => esc((String(n || '?').trim()[0] || '?').toUpperCase());
let toastT;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600); }

const scene = createScene($('webgl'), { onMarkers: drawMarkers });
scene.setShape('sphere', null, 0);
let sceneKey = '', lobbySeen = new Set(), lobbyT;

// A player's icon (colored circle with their initial) for the particles to form
const iconCache = new Map();
function iconCanvas(name, color) {
  const key = name + color;
  if (iconCache.has(key)) return iconCache.get(key);
  const c = document.createElement('canvas'); c.width = c.height = 200;
  const g = c.getContext('2d');
  g.fillStyle = color; g.beginPath(); g.arc(100, 100, 100, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#0b0a10'; g.font = '800 118px Inter, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText((String(name || '?').trim()[0] || '?').toUpperCase(), 100, 108);
  iconCache.set(key, c);
  return c;
}
// What the particles should picture for a reveal: the cover / artist photo, or the mystery person's icon
function revealPicture(s) {
  const rv = s.reveal?.reveal || {};
  if (rv.img) return { src: rv.img, round: !rv.square };
  const owner = rv.ownerId && s.players.find(p => p.id === rv.ownerId);
  if (owner) return { src: iconCanvas(owner.name, owner.color), round: true };
  return null;
}
function picture(src, round, { x = 0, y, size } = {}) {
  const m = innerWidth < 900;
  scene.setPicture(typeof src === 'string' ? hiRes(src) : src, { round, x, y: y ?? (m ? .3 : 0), size: size ?? (m ? 3.3 : 3.9) });
}
// ---------- galaxy race ----------
// Progress toward the core: placement points against a winning pace, held short of the middle
// until the final screen, where the winner flies all the way in.
function raceList(s, finale = false) {
  const max = Math.max(1, s.race?.max || 1);
  const ranked = racers(s);
  const lead = ranked[0];
  return ranked.map(p => ({ id: p.id, color: p.color, p: finale && p === lead && p.gameScore > 0 ? 1 : Math.min(.82, (p.gameScore / max) * .82) }));
}
const racers = s => s.players.filter(p => p.connected || p.gameScore > 0).sort((a, b) => b.gameScore - a.gameScore || (b.raw || 0) - (a.raw || 0));
let markerEls = new Map(), markersOn = false;
function drawMarkers(list) {
  const layer = $('markers');
  if (!layer) return;
  if (!markersOn || !view) { if (markerEls.size) { layer.innerHTML = ''; markerEls = new Map(); } return; }
  for (const m of list) {
    const p = view.players.find(x => x.id === m.id); if (!p) continue;
    let el = markerEls.get(m.id);
    if (!el) { el = document.createElement('div'); el.className = 'mk'; layer.appendChild(el); markerEls.set(m.id, el); }
    const html = `<i style="background:${p.color}">${initial(p.name)}</i><span>${esc(p.name)}<b>${p.gameScore}</b></span>`;
    if (el._h !== html) { el.innerHTML = html; el._h = html; }
    el.style.transform = `translate(${m.x.toFixed(1)}px, ${m.y.toFixed(1)}px)`;
  }
  for (const [id, el] of markerEls) if (!list.some(m => m.id === id)) { el.remove(); markerEls.delete(id); }
}
let finaleT;
function sceneFor(s) {
  const k = s.phase === 'lobby' ? 'lobby:' + s.players.map(p => p.id + p.connected).join() : s.phase + ':' + s.ri + ':' + (s.recap?.i ?? '');
  if (k === sceneKey) return;
  sceneKey = k;
  clearTimeout(lobbyT); clearTimeout(finaleT);
  markersOn = s.phase === 'standings' || s.phase === 'podium';
  const side = innerWidth < 900 ? 0 : 1.9;
  if (s.phase === 'standings') {
    // stars start where they were, then glide in by this round's points
    const before = raceList({ ...s, players: s.players.map(p => ({ ...p, gameScore: p.gameScore - (s.race?.gain?.[p.id] || 0) })) });
    const up = innerWidth < 900 ? 2.1 : 0; // phones: galaxy above the standings list
    scene.setShape('race', before, side, up);
    lobbyT = setTimeout(() => { if (view?.phase === 'standings') scene.setShape('race', raceList(view), side, up); }, 900);
    return;
  }
  if (s.phase === 'recap') {
    const c = s.recap?.cards?.[s.recap.i];
    // the picture sits beside the card (above it on phones)
    const where = innerWidth < 900 ? { y: 3.4, size: 2.3 } : { x: 2.55, size: 3.4 };
    if (c?.pic) picture(c.pic, true, where); else if (c) picture(iconCanvas(c.name, c.color), true, where);
    return;
  }
  if (s.phase === 'intro') { scene.setShape('galaxy', null, 0); return; }
  if (s.phase === 'lobby') {
    const crew = () => scene.setShape('crew', s.players.filter(p => p.connected).map((p, i) => ({ color: p.color, totalMin: p.min || 1, compat: i === 0 ? null : 55 })), 0);
    crew();
    // whoever just joined: their icon forms for a moment, then back to the crew
    const fresh = s.players.filter(p => p.connected && !lobbySeen.has(p.id));
    s.players.forEach(p => lobbySeen.add(p.id));
    const newest = fresh[fresh.length - 1];
    if (newest) { picture(iconCanvas(newest.name, newest.color), true); lobbyT = setTimeout(() => { if (view?.phase === 'lobby') crew(); }, 3500); }
  } else if (s.phase === 'podium') {
    // the finale: everyone's star where they finished, the winner flies into the core, then becomes their icon
    const win = racers(s)[0];
    scene.setShape('race', raceList(s), 0);
    lobbyT = setTimeout(() => { if (view?.phase === 'podium') scene.setShape('race', raceList(view, true), 0); }, 2600);
    finaleT = setTimeout(() => {
      if (view?.phase !== 'podium' || !win) return;
      markersOn = false; picture(iconCanvas(win.name, win.color), true);
      // then a burst behind the results
      finaleT = setTimeout(() => { if (view?.phase === 'podium') scene.setShape('burst', null, 0); }, 3000);
    }, 5600);
  } else if (s.phase === 'reveal') {
    scene.setShape('sphere', null, 0);
    const pic = revealPicture(s);
    if (pic) picture(pic.src, pic.round);
  } else scene.setShape('vinyl', null, 0);
}

// ---------- identity / cards ----------
const token = sessionStorage.getItem('encore.token') || (() => { const t = Math.random().toString(36).slice(2) + Date.now().toString(36); sessionStorage.setItem('encore.token', t); return t; })();
let savedMe = (() => { try { const m = JSON.parse(localStorage.getItem('encore.me')); return m && Array.isArray(m.topArtists) ? m : null; } catch { return null; } })();
const DEMO_CARDS = [
  ['you', 'Night owl · indie + electronic'], ['maya', 'Early riser · indie + soul'],
  ['jordan', 'Heavy streamer · electronic + hip-hop'], ['dad', 'Lunchtime · classic soul'],
];
function makeCard(choice, name) {
  if (choice === 'mine' && savedMe) return { ...validate(savedMe), name };
  const key = choice.replace('demo-', '');
  if (!PERSONAS[key]) return null;
  return summarize(demoPlays(key), new Date().getFullYear(), { name });
}

// ---------- networking state ----------
let role = null, net = null, myId = null, view = null, clockOffset = 0;
const now = () => Date.now() + clockOffset;

// =====================================================================
// HOST ENGINE
// =====================================================================
const S = { raw: {}, code: '', phase: 'lobby', players: [], gameKey: null, set: false, rounds: [], ri: -1, roundStart: 0, endsAt: 0, answers: new Map(), reveal: null, revealEnds: 0, phaseEnds: 0, gameScores: {}, gain: {}, raceMax: 1, recap: null, final: null, timer: null, busy: false, build: null };
const player = id => S.players.find(p => p.id === id);
const curRound = () => S.rounds[S.ri];
function sitOutFor(id) { const r = curRound(); return !!r && (r.pub.sitOut.includes(id) || (r.secret.secretSitOut || []).includes(id)); }
const eligible = () => S.players.filter(p => p.connected && !sitOutFor(p.id));
function nextColor() { const used = new Set(S.players.map(p => p.color)); return PROFILE_COLORS.find(c => !used.has(c)) || PROFILE_COLORS[S.players.length % PROFILE_COLORS.length]; }

function publicState(forId) {
  const r = curRound(), inRound = ['question', 'scoring', 'reveal'].includes(S.phase) && r;
  return {
    code: S.code, phase: S.phase, now: Date.now(),
    game: S.gameKey ? (() => { const k = S.gameKey, g = gameByKey(k) || {}; return { key: k, title: S.set && S.phase === 'podium' ? 'Encore' : g.title, blurb: g.blurb, total: S.rounds.length, set: S.set, len: S.len, intro: S.phase === 'intro' ? { n: S.introCount, first: S.ri < 0 } : null }; })() : null,
    ri: S.ri,
    phaseEnds: S.phaseEnds, recap: S.phase === 'recap' ? S.recap : null, final: S.phase === 'podium' ? S.final : null,
    race: { max: S.raceMax, gain: S.gain },
    players: S.players.map(p => ({ id: p.id, name: p.name, color: p.color, score: p.score, gameScore: S.gameScores[p.id] || 0, raw: S.raw[p.id] || 0, connected: p.connected, hasCard: !!p.card, top: p.card?.topArtists?.[0]?.name || null, min: p.card?.totalMin || null })),
    round: inRound ? { ...r.pub, ri: S.ri, endsAt: S.endsAt, startedAt: S.roundStart, answered: [...S.answers.keys()] } : null,
    you: { id: forId, sitOut: inRound ? sitOutFor(forId) : false, answer: S.answers.get(forId)?.value ?? null },
    reveal: S.phase === 'reveal' ? S.reveal : null, revealEnds: S.revealEnds,
  };
}
function sync() {
  for (const p of S.players) {
    if (p.id === 'host') applyState(publicState('host'));
    else if (p.connected) net.send(p.id, { t: 'state', s: publicState(p.id) });
  }
}

function hostHandle(id, msg) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.t === 'join') {
    let card = null;
    try { card = msg.card ? validate(msg.card) : null; } catch { card = null; }
    const name = String(msg.name || 'Player').trim().slice(0, 20) || 'Player';
    if (card) card.name = name;
    let p = msg.token && S.players.find(x => x.token === msg.token);
    if (p) { p.id = id; p.connected = true; p.name = name; if (card) p.card = card; }
    else {
      if (S.players.filter(x => x.connected).length >= 10) { net.send(id, { t: 'full' }); return; }
      p = { id, name, card, color: nextColor(), score: 0, connected: true, token: msg.token };
      S.players.push(p);
      toast(`${name} joined`);
    }
    sync(); return;
  }
  if (msg.t === 'answer') submit(id, msg.ri, msg.value);
}
const later = (ms, fn) => { clearTimeout(S.timer); S.phaseEnds = Date.now() + ms; S.timer = setTimeout(fn, ms); };
function submit(id, ri, value) {
  if (S.phase !== 'question' || ri !== S.ri || S.answers.has(id) || sitOutFor(id) || !player(id)) return;
  if (typeof value === 'string') value = value.slice(0, 80);
  if (Array.isArray(value)) value = value.slice(0, 12).map(v => String(v).slice(0, 80));
  if (typeof value === 'number' && !Number.isFinite(value)) return;
  S.answers.set(id, { value, at: Date.now() - S.roundStart });
  sync();
  if (eligible().every(p => S.answers.has(p.id))) endRound();
}
function hostLeave(id) {
  const p = player(id); if (!p) return;
  p.connected = false; toast(`${p.name} left`);
  sync();
  if (S.phase === 'question' && eligible().length && eligible().every(x => S.answers.has(x.id))) endRound();
}

// A full Encore night: a few rounds each of several games, in an order that keeps things moving.
const SET_LENGTHS = {
  quick: { label: 'Quick', mins: '≈5 min', games: 4, per: { default: 2 } },
  standard: { label: 'Standard', mins: '≈10 min', games: 6, per: { default: 2, hl: 3, cover: 3 } },
  long: { label: 'Long', mins: '≈15+ min', games: 8, per: { default: 3, rank: 2 } },
};
function planSet(len, players) {
  const L = SET_LENGTHS[len] || SET_LENGTHS.standard;
  const ok = SET_ORDER.filter(k => !gameBlocker(gameByKey(k), players));
  return ok.slice(0, L.games).map(k => ({ key: k, n: L.per[k] || L.per.default }));
}
async function buildSet(plan, withCards) {
  const blocks = await Promise.all(plan.map(b => buildRounds(b.key, withCards, b.n).catch(e => { console.error(e); return []; })));
  return blocks.flat();
}
async function startGame(key, len) {
  if (S.busy) return;
  const players = S.players.filter(p => p.connected);
  const withCards = players.filter(p => p.card);
  S.set = key === 'set';
  if (!S.set) { const why = gameBlocker(gameByKey(key), players); if (why) { toast(`${gameByKey(key).title} ${why}`); return; } }
  const plan = S.set ? planSet(len, players) : null;
  if (S.set && !plan.length) { toast('Add at least one Wrapped card to play'); return; }
  S.busy = true; S.gameKey = S.set ? plan[0].key : key; S.len = len; S.gameScores = {}; S.raw = {}; S.gain = {}; S.final = null; S.rounds = []; S.ri = -1;
  S.build = S.set ? buildSet(plan, withCards) : buildRounds(key, withCards).catch(e => { console.error(e); return []; });
  if (S.set) startRecap(withCards); else { S.phase = 'loading'; sync(); afterIntro(); }
}
// Before an Encore night: a quick look back at everyone's year while the rounds load
async function startRecap(withCards) {
  const cards = withCards.map(p => ({ id: p.id, name: p.name, color: p.color, top: p.card.topArtists?.[0]?.name || '', min: p.card.totalMin || 0, genre: p.card.genre || '',
    song: p.card.topTracks?.[0] ? `${p.card.topTracks[0].name} — ${p.card.topTracks[0].artist}` : '', artists: (p.card.topArtists || []).slice(1, 5).map(a => a.name), pic: null }));
  await Promise.all(cards.map(async c => { if (c.top) { const info = await Promise.race([artistInfo(c.top), new Promise(r => setTimeout(() => r({}), 3000))]); c.pic = info.picture || null; } }));
  S.recap = { cards, i: 0 };
  S.phase = 'recap';
  const step = () => {
    if (S.phase !== 'recap') return;
    if (S.recap.i >= S.recap.cards.length - 1) return afterIntro();
    S.recap.i++; sync(); later(6500, step);
  };
  sync(); later(6500, step);
}
async function afterIntro() {
  clearTimeout(S.timer);
  if (!S.build || S.waiting) return;
  S.waiting = true; S.phase = 'loading'; sync();
  const rounds = await S.build;
  S.busy = false; S.build = null; S.waiting = false; S.introFor = null;
  if (S.phase !== 'loading') return; // host went back to the lobby meanwhile
  if (!rounds.length) { S.phase = 'lobby'; S.gameKey = null; S.set = false; toast("Couldn't build rounds for that"); sync(); return; }
  S.rounds = rounds; S.ri = -1;
  // a full race: everyone beating everyone every round would score (players - 1) per round;
  // the pace to the core is about 60% of that, so a strong winner gets close
  const n = S.players.filter(p => p.connected).length;
  S.raceMax = Math.max(1, Math.round((n - 1) * rounds.length * (n > 2 ? .6 : .75)));
  nextRound();
}
function nextRound() {
  clearTimeout(S.timer);
  S.ri++; S.answers = new Map(); S.reveal = null;
  if (S.ri >= S.rounds.length) return finish();
  const r = curRound();
  // first round of each game: show its rules for a few seconds
  if (S.introFor !== S.ri && (S.ri === 0 || S.rounds[S.ri - 1].key !== r.key)) {
    S.introFor = S.ri; S.ri--; S.gameKey = r.key; S.phase = 'intro';
    S.introCount = S.rounds.filter(x => x.key === r.key).length;
    sync(); later(6000, nextRound);
    return;
  }
  const g = gameByKey(r.key);
  S.gameKey = r.key;
  S.phase = 'question'; S.roundStart = Date.now(); S.endsAt = S.roundStart + g.time * 1000;
  S.timer = setTimeout(endRound, g.time * 1000 + 400);
  sync();
}
function finish() {
  clearTimeout(S.timer);
  // Music Match: how alike everyone's Wrapped is
  const cards = S.players.filter(p => p.card);
  const pairs = [];
  for (let i = 0; i < cards.length; i++) for (let j = i + 1; j < cards.length; j++) {
    const a = cards[i], b = cards[j];
    pairs.push({ a: a.id, b: b.id, pct: musicMatch(a.card, b.card), shared: sharedArtists(a.card, b.card).slice(0, 3) });
  }
  S.final = { matches: pairs.sort((x, y) => y.pct - x.pct).slice(0, 4) };
  S.phase = 'podium'; sync();
}
async function endRound() {
  if (S.phase !== 'question') return;
  clearTimeout(S.timer);
  S.phase = 'scoring'; sync();
  const r = curRound(), g = gameByKey(r.key);
  let res;
  try { res = await scoreRound(r.key, r, S.answers, S.players, g.time); }
  catch (e) { console.error(e); res = { points: {}, rows: [], reveal: { title: 'Round over' } }; }
  // placement points: one for every player you beat this round
  const ids = S.players.filter(p => (p.connected && !sitOutFor(p.id)) || res.points[p.id] > 0).map(p => p.id);
  const place = placements(res.points, ids);
  S.gain = place;
  for (const [id, pts] of Object.entries(res.points)) S.raw[id] = (S.raw[id] || 0) + pts;
  for (const [id, pts] of Object.entries(place)) { S.gameScores[id] = (S.gameScores[id] || 0) + pts; const p = player(id); if (p) p.score += pts; }
  (res.rows || []).forEach(row => { row.place = place[row.id] || 0; });
  // reveals with a picture get 3 extra seconds: the particles form it before the results slide in
  const hold = 9000 + (res.reveal?.img || res.reveal?.ownerId ? 3000 : 0);
  S.reveal = res; S.phase = 'reveal'; S.revealEnds = Date.now() + hold;
  S.timer = setTimeout(standings, hold);
  sync();
}
// the galaxy race between rounds
function standings() {
  clearTimeout(S.timer);
  if (S.ri + 1 >= S.rounds.length) return nextRound();
  S.phase = 'standings'; sync();
  later(5500, nextRound);
}
function backToLobby() { clearTimeout(S.timer); S.phase = 'lobby'; S.gameKey = null; S.set = false; S.rounds = []; S.ri = -1; S.busy = false; S.build = null; sync(); }

// One entry point for "do something" from the local UI
function act(msg) {
  if (role === 'host') {
    if (msg.t === 'answer') submit('host', msg.ri, msg.value);
    else if (msg.t === 'start') startGame(msg.key, msg.len);
    else if (msg.t === 'next') {
      if (S.phase === 'reveal') standings(); else if (S.phase === 'standings') nextRound(); else if (S.phase === 'question') endRound();
      else if (S.phase === 'intro') nextRound(); else if (S.phase === 'recap') afterIntro();
    }
    else if (msg.t === 'lobby') backToLobby();
  } else net?.send(msg);
}

// =====================================================================
// UI
// =====================================================================
let renderedKey = '';
function applyState(s) {
  clockOffset = s.now - Date.now();
  view = s;
  $('room-pill').textContent = s.code ? 'Room ' + s.code : '';
  sceneFor(s);
  render();
}

function render() {
  const s = view;
  const key = `${s.phase}:${s.ri}:${s.game?.key || ''}:${s.recap?.i ?? ''}`;
  if (s.phase === 'lobby') { renderedKey = key; return renderLobby(s); }
  if (key !== renderedKey) {
    renderedKey = key;
    if (s.phase === 'loading') app.innerHTML = `<section class="screen center"><div class="kicker">${esc(s.game?.title)}</div><h2>Shuffling the crate…</h2><p class="lead">Looking up artists, covers and fan counts.</p></section>`;
    else if (s.phase === 'question') renderQuestion(s);
    else if (s.phase === 'scoring') app.innerHTML = `<section class="screen center"><div class="kicker">${esc(s.game?.title)} · Round ${s.round.ri + 1}</div><h2>Checking answers…</h2></section>`;
    else if (s.phase === 'reveal') renderReveal(s);
    else if (s.phase === 'recap') renderRecap(s);
    else if (s.phase === 'intro') renderIntro(s);
    else if (s.phase === 'standings') renderStandings(s);
    else if (s.phase === 'podium') renderPodium(s);
  }
  if (s.phase === 'question') updateQuestion(s);
}

// ---------- start screen ----------
function renderStart(err = '') {
  const pre = cleanCode((location.hash.match(/join=([A-Za-z0-9]+)/) || [])[1]);
  const opts = (savedMe ? [`<option value="mine">${savedMe.kind === 'wrapped' ? 'My Wrapped' : 'My year'} · ${esc(savedMe.year)} (${esc(savedMe.topArtists[0]?.name || '')} on top)</option>`] : [])
    .concat(DEMO_CARDS.map(([k, d]) => `<option value="demo-${k}">Demo card · ${esc(d)}</option>`)).join('');
  app.innerHTML = `
  <section class="screen">
    <div class="center" style="margin-bottom:34px">
      <div class="kicker">The encore to your Wrapped</div>
      <h1 class="brand-title">Encore</h1>
      <p class="lead">A party game built from everyone's year in music. Scan your Wrapped, one person hosts on a big screen, and everyone joins with the room code on their phone.</p>
    </div>
    <div class="grid2">
      <div class="block br">
        <h3>You</h3>
        <p class="sub">${savedMe ? `Your ${savedMe.kind === 'wrapped' ? 'Wrapped' : 'year'} is saved on this device and ready to use.` : 'Scan a couple of Wrapped screenshots to play with your own year, or use a demo card for now.'}</p>
        <div class="field"><label for="g-name">Your name</label><input id="g-name" maxlength="20" placeholder="Name" value="${esc(localStorage.getItem('encore.gname') || (savedMe && savedMe.name !== 'You' ? savedMe.name : ''))}"></div>
        <div class="field"><label for="g-card">Play with</label><select id="g-card">${opts}</select></div>
        <button class="btn ${savedMe ? '' : 'solid '}wide" id="g-scan">${savedMe ? 'Rescan my Wrapped' : 'Scan my Wrapped →'}</button>
      </div>
      <div class="block">
        <h3>Join a room</h3>
        <p class="sub">Enter the 5-letter code on the host's screen.</p>
        <div class="field"><input id="g-code" class="code-input" maxlength="5" placeholder="ABCDE" value="${esc(pre)}" autocomplete="off" autocapitalize="characters"></div>
        <button class="btn solid wide" id="g-join">Join room →</button>
        <div style="text-align:center;margin:16px 0;font-family:var(--mono);font-size:10px;letter-spacing:.2em;color:var(--dim)">OR</div>
        <button class="btn wide" id="g-host">Host a new room</button>
        <p class="err" id="g-err">${esc(err)}</p>
      </div>
    </div>
  </section>`;
  const getMe = () => {
    const name = $('g-name').value.trim().slice(0, 20);
    if (!name) { $('g-err').textContent = 'Add your name first.'; $('g-name').focus(); return null; }
    localStorage.setItem('encore.gname', name);
    return { name, card: makeCard($('g-card').value, name) };
  };
  $('g-host').onclick = async () => {
    const me = getMe(); if (!me) return;
    $('g-host').disabled = true; $('g-err').textContent = 'Opening a room…';
    try { await startHosting(me); } catch (e) { $('g-host').disabled = false; $('g-err').textContent = e.message; }
  };
  $('g-join').onclick = async () => {
    const me = getMe(); if (!me) return;
    const code = cleanCode($('g-code').value);
    if (code.length !== 5) { $('g-err').textContent = 'Room codes are 5 characters.'; return; }
    $('g-join').disabled = true; $('g-err').textContent = 'Connecting…';
    try { await startGuest(code, me); } catch (e) { $('g-join').disabled = false; $('g-err').textContent = e.message; }
  };
  $('g-code').addEventListener('keydown', e => { if (e.key === 'Enter') $('g-join').click(); });
  $('g-scan').onclick = () => openScan(scanOpts());
  if (pre) $('g-name').focus();
}
// options for the screenshot scanner, from the start screen (also used when screenshots are dropped on the page)
function scanOpts() {
    const nm = ($('g-name')?.value || localStorage.getItem('encore.gname') || '').trim().slice(0, 20);
    if (nm) localStorage.setItem('encore.gname', nm);
    return { name: nm || 'You', onSave: card => {
      savedMe = validate(card);
      localStorage.setItem('encore.me', JSON.stringify(savedMe));
      if (view) { toast('Saved. Your card is used the next time you join a room.'); return; }
      const code = $('g-code')?.value || '';
      renderStart();
      $('g-code').value = code;
      toast(`Saved: ${savedMe.topArtists.length} top artists, ${savedMe.topTracks.length} songs`);
    } };
}
// drag screenshots anywhere onto the start screen to scan them (not mid-game)
enableDropToScan(() => scanOpts());

async function startHosting(me) {
  net = await createHost({ onMessage: hostHandle, onLeave: hostLeave });
  role = 'host'; myId = 'host';
  S.code = net.code;
  S.players.push({ id: 'host', name: me.name, card: me.card, color: PROFILE_COLORS[0], score: 0, connected: true, token });
  history.replaceState(null, '', location.pathname);
  addEventListener('beforeunload', e => { if (S.players.length > 1) { e.preventDefault(); e.returnValue = ''; } });
  sync();
}
async function startGuest(code, me) {
  net = await joinRoom(code, {
    onMessage: m => {
      if (m?.t === 'state') applyState(m.s);
      else if (m?.t === 'full') { net.close(); renderStart('That room is full (10 players max).'); }
    },
    onClose: () => {
      view = null; renderedKey = '';
      app.innerHTML = `<section class="screen center"><div class="kicker">Disconnected</div><h2>The room closed.</h2><p class="lead">The host left or lost their connection.</p><div class="row" style="justify-content:center;margin-top:24px"><button class="btn solid" onclick="location.reload()">Back to start</button></div></section>`;
      $('room-pill').textContent = '';
    },
  });
  role = 'guest'; myId = net.id;
  net.send({ t: 'join', name: me.name, card: me.card, token });
  history.replaceState(null, '', location.pathname + '#join=' + code);
}

// ---------- lobby ----------
function renderLobby(s) {
  const isHost = role === 'host';
  const link = location.origin + location.pathname + '#join=' + s.code;
  const ranked = s.players.slice().sort((a, b) => b.score - a.score);
  const cards = s.players.filter(p => p.connected && p.hasCard).length;
  app.innerHTML = `
  <section class="screen lobby">
    <div class="block br">
      <div class="kicker">Room code</div>
      <div class="code">${esc(s.code)}</div>
      <div class="row"><button class="btn" id="copy-link">Copy invite link</button></div>
      <div class="players">
        ${ranked.map(p => `<div class="pl${p.connected ? '' : ' off'}"><span class="dot" style="background:${p.color}">${initial(p.name)}</span>
          <span><b>${esc(p.name)}${p.id === myId ? ' (you)' : ''}${p.id === 'host' ? ' · host' : ''}</b><small>${p.hasCard ? (p.top ? '#1: ' + esc(p.top) : 'Card ready') : 'No card, can still guess'}${p.connected ? '' : ' · left'}</small></span>
          <span class="sc">${p.score}</span></div>`).join('')}
      </div>
    </div>
    <div class="block">
      <div class="encore-go">
        <div class="kicker">The main event</div>
        <h3>Play the Encore</h3>
        <p class="sub">A quick look back at everyone's year, then a mix of games. Win rounds to race your star to the middle of the galaxy. ${s.players.filter(p => p.connected).length} in the room · ${cards} with cards.</p>
        ${isHost ? `<div class="lens">${Object.entries({ quick: ['Quick', '≈5 min'], standard: ['Standard', '≈10 min'], long: ['Long', '≈15+ min'] }).map(([k, [t, m]]) => `<button class="len${k === lobbyLen ? ' on' : ''}" data-len="${k}"><b>${t}</b><small>${m}</small></button>`).join('')}</div>
        <button class="btn solid wide" id="go-set" ${cards ? '' : 'disabled'}>${cards ? 'Start the Encore →' : 'Someone needs a Wrapped card first'}</button>` : '<p class="lead" style="font-size:15px">Waiting for the host to start…</p>'}
      </div>
      <details class="single"${isHost ? '' : ' open'}><summary>Or play just one game</summary>
      <div class="games">
        ${GAMES.map(g => { const why = gameBlocker(g, s.players.filter(p => p.connected)); return `<button class="gcard" data-game="${g.key}" ${isHost && !why ? '' : 'disabled'}>
          <span class="g">${esc(g.tag)}${why ? ` · ${esc(why)}` : ''}</span><span class="t">${esc(g.title)}</span><span class="b">${esc(g.blurb)}</span></button>`; }).join('')}
      </div></details>
    </div>
  </section>`;
  $('copy-link').onclick = async () => { try { await navigator.clipboard.writeText(link); toast('Invite link copied'); } catch { prompt('Copy this link:', link); } };
  if (isHost) {
    app.querySelectorAll('[data-game]').forEach(b => b.onclick = () => act({ t: 'start', key: b.dataset.game }));
    app.querySelectorAll('[data-len]').forEach(b => b.onclick = () => { lobbyLen = b.dataset.len; app.querySelectorAll('[data-len]').forEach(x => x.classList.toggle('on', x === b)); });
    $('go-set') && ($('go-set').onclick = () => act({ t: 'start', key: 'set', len: lobbyLen }));
  }
}
let lobbyLen = 'standard';

// ---------- recap: everyone's year, one card at a time ----------
function renderRecap(s) {
  const R = s.recap, c = R.cards[R.i];
  app.innerHTML = `<section class="screen recap">
    <div class="topbar"><span>Encore · Your year, replayed</span><span>${R.i + 1} / ${R.cards.length}</span></div>
    <div class="recap-card block br">
      <div class="who"><span class="dot" style="background:${c.color}">${initial(c.name)}</span><div><div class="kicker">${esc(c.name)}'s year</div><h2>${esc(c.top || 'Mystery listener')}</h2><small>#1 artist</small></div></div>
      <div class="stats">
        ${c.min ? `<div><b>${Math.round(c.min).toLocaleString()}</b><small>minutes</small></div>` : ''}
        ${c.genre ? `<div><b>${esc(c.genre)}</b><small>top genre</small></div>` : ''}
        ${c.song ? `<div class="wide"><b>${esc(c.song)}</b><small>top song</small></div>` : ''}
        ${c.artists.length ? `<div class="wide"><b>${c.artists.map(esc).join(' · ')}</b><small>also on repeat</small></div>` : ''}
      </div>
      <div class="timer" style="margin:18px 0 0"><i id="recap-bar"></i></div>
    </div>
    ${role === 'host' ? `<div class="row" style="margin-top:16px"><button class="btn" id="rc-skip">Skip to the games →</button></div>` : ''}
  </section>`;
  $('rc-skip') && ($('rc-skip').onclick = () => act({ t: 'next' }));
}

// ---------- intro: next game's rules ----------
function renderIntro(s) {
  const g = s.game;
  app.innerHTML = `<section class="screen center intro">
    <div class="kicker">${g.intro?.first ? (g.set ? 'First up' : 'Get ready') : 'Next up'} · ${g.intro?.n || ''} round${g.intro?.n === 1 ? '' : 's'}</div>
    <h1 style="font-size:clamp(46px,8vw,110px)">${esc(g.title)}</h1>
    <p class="lead">${esc(g.blurb || '')}</p>
    <div class="timer" style="max-width:420px;margin:26px auto 0"><i id="phase-bar"></i></div>
    ${role === 'host' ? `<div class="row" style="justify-content:center;margin-top:18px"><button class="btn solid" id="in-go">Start now →</button></div>` : ''}
  </section>`;
  $('in-go') && ($('in-go').onclick = () => act({ t: 'next' }));
}

// ---------- standings: the galaxy race ----------
function renderStandings(s) {
  const ranked = racers(s);
  app.innerHTML = `<section class="screen standings">
    <div class="block br">
      <div class="kicker">Standings · after round ${s.ri + 1} of ${s.game.total}</div>
      <h3 style="margin:8px 0 14px">${ranked[0] && ranked[0].gameScore ? `${esc(ranked[0].name)} leads the race to the core` : 'The race is on'}</h3>
      <div class="results">${ranked.map((p, i) => `<div class="res"><span class="dot" style="background:${p.color}">${initial(p.name)}</span><span><b>${esc(p.name)}</b><small>${i === 0 ? 'in front' : `${ranked[0].gameScore - p.gameScore} behind`}</small></span><span class="pts${s.race.gain[p.id] ? '' : ' zero'}">${p.gameScore}${s.race.gain[p.id] ? ` <em>+${s.race.gain[p.id]}</em>` : ''}</span></div>`).join('')}</div>
      <div class="timer" style="margin:16px 0 0"><i id="phase-bar"></i></div>
      ${role === 'host' ? `<div class="row" style="margin-top:14px"><button class="btn solid" id="st-go">Next round →</button></div>` : ''}
    </div>
  </section>`;
  $('st-go') && ($('st-go').onclick = () => act({ t: 'next' }));
}

// ---------- question ----------
let local = {}; // per-round local UI state (e.g. rank order)
function renderQuestion(s) {
  const r = s.round;
  local = { order: [], choice: null };
  const sitOutPublic = r.sitOut.includes(myId);
  const head = `
    <div class="topbar"><span>${esc(s.game.title)}</span><span>Round ${r.ri + 1} / ${s.game.total}</span></div>
    <div class="timer" id="q-timer"><i></i></div>
    <h2>${esc(r.prompt)}</h2><p class="lead">${esc(r.sub || '')}</p>`;
  let body = '';
  if (s.you.sitOut) {
    body = `<div class="sitout">${sitOutPublic ? "This one's about you, so you sit it out. You'll score from everyone else's misses." : "Psst, this one's yours. Sit tight and don't give it away."}</div>`;
    if (r.kind === 'clues') body = `<div class="clues" id="q-clues"></div>` + body;
    if (r.kind === 'cover') body = `<div class="cover-wrap"><img id="q-cover" src="${esc(r.cover)}" alt=""></div>` + body;
  } else if (r.kind === 'tiles') {
    body = `<div class="tiles">${r.tiles.map((t, i) => `<button class="tile" data-v="${i}">${t.picture ? `<img src="${esc(t.picture)}" alt="">` : `<span class="ph">${initial(t.name)}</span>`}<b>${esc(t.name)}</b></button>`).join('')}</div>`;
  } else if (r.kind === 'text') {
    body = `<form class="answer-row" id="q-form"><input id="q-input" maxlength="60" placeholder="${esc(r.placeholder || '')}" autocomplete="off" autocorrect="off" spellcheck="false"><button class="btn solid">Lock in</button></form>`;
  } else if (r.kind === 'clues') {
    body = `<div class="clues" id="q-clues"></div><div class="choices">${r.choices.filter(c => c.id !== myId).map(c => `<button class="choice" data-v="${esc(c.id)}"><i style="background:${c.color}"></i>${esc(c.name)}</button>`).join('')}</div>`;
  } else if (r.kind === 'cover') {
    body = `<div class="cover-wrap"><img id="q-cover" src="${esc(r.cover)}" alt=""></div><div class="choices">${r.choices.map((c, i) => `<button class="choice" data-v="${i}">${esc(c)}</button>`).join('')}</div>`;
  } else if (r.kind === 'hl') {
    const opt = (k, a) => `<button class="hlopt" data-v="${k}">${a.picture ? `<img src="${esc(a.picture)}" alt="">` : '<span class="ph"></span>'}${esc(a.name)}</button>`;
    body = `<div class="hl">${opt('a', r.a)}<span class="vs">VS</span>${opt('b', r.b)}</div>`;
  } else if (r.kind === 'slider') {
    const mid = Math.round(r.max * .3 / r.step) * r.step;
    body = `<div class="slider-q"><output id="q-out">${mid.toLocaleString()}</output><small>minutes</small>
      <input type="range" id="q-range" min="${r.min}" max="${r.max}" step="${r.step}" value="${mid}">
      <div class="ticks"><span>0</span><span>${(r.max / 2 / 1000).toFixed(0)}k</span><span>${(r.max / 1000).toFixed(0)}k</span></div>
      <button class="btn solid" id="q-lock">Lock in guess</button></div>`;
  } else if (r.kind === 'players') {
    const pl = id => s.players.find(p => p.id === id) || { name: '?', color: '#888' };
    const opt = (k, id) => { const p = pl(id); return `<button class="hlopt pl-opt" data-v="${k}"><span class="big-dot" style="background:${p.color}">${initial(p.name)}</span>${esc(p.name)}${id === myId ? ' (you)' : ''}</button>`; };
    body = `${r.img ? `<img class="q-art" src="${esc(r.img)}" alt="">` : ''}<div class="hl">${opt('a', r.a)}<span class="vs">VS</span>${opt('b', r.b)}</div>`;
  } else if (r.kind === 'multi') {
    body = `${r.img ? `<img class="q-art" src="${esc(r.img)}" alt="">` : ''}<div class="choices multi">${r.choices.map(c => `<button class="choice" data-m="${esc(c.id)}"><i style="background:${c.color}"></i>${esc(c.name)}${c.id === myId ? ' (you)' : ''}</button>`).join('')}</div>
      <div class="row" style="margin-top:14px"><button class="btn solid" id="q-lock">Lock in</button><span class="sub" id="q-msel">Nobody selected</span></div>`;
  } else if (r.kind === 'rank') {
    body = `<div class="rank" id="q-rank">${r.items.map(it => `<button class="ritem" data-name="${esc(it.name)}"><span class="pos"></span>${it.picture ? `<img src="${esc(it.picture)}" alt="">` : '<span class="ph"></span>'}<span>${esc(it.name)}</span></button>`).join('')}</div>
      <div class="row" style="margin-top:14px"><button class="btn solid" id="q-lock" disabled>Lock in order</button><button class="btn" id="q-reset">Reset</button></div>`;
  }
  const hostCtl = role === 'host' ? `<div class="row" style="margin-top:18px"><button class="btn" id="q-skip">End round now</button></div>` : '';
  app.innerHTML = `<section class="screen">${head}${body}<div id="q-status" class="status"></div><div class="waiting" id="q-wait"></div>${hostCtl}</section>`;

  const send = value => act({ t: 'answer', ri: r.ri, value });
  $('q-skip') && ($('q-skip').onclick = () => act({ t: 'next' }));
  if (s.you.sitOut) return;
  if (r.kind === 'slider') {
    const rg = $('q-range'), out = $('q-out');
    rg.oninput = () => { out.textContent = (+rg.value).toLocaleString(); };
    $('q-lock').onclick = () => send(+rg.value);
  } else if (r.kind === 'multi') {
    const sel = new Set();
    app.querySelectorAll('[data-m]').forEach(b => b.onclick = () => {
      if (view.you.answer != null) return;
      const id = b.dataset.m; sel.has(id) ? sel.delete(id) : sel.add(id);
      b.classList.toggle('on', sel.has(id));
      $('q-msel').textContent = sel.size ? `${sel.size} selected` : 'Nobody selected';
    });
    $('q-lock').onclick = () => send([...sel]);
  } else if (r.kind === 'text') {
    $('q-input').focus();
    $('q-form').onsubmit = e => { e.preventDefault(); const v = $('q-input').value.trim(); if (v) send(v); };
  } else if (r.kind === 'rank') {
    const paint = () => {
      app.querySelectorAll('.ritem').forEach(b => { const i = local.order.indexOf(b.dataset.name); b.classList.toggle('on', i >= 0); b.querySelector('.pos').textContent = i >= 0 ? '#' + (i + 1) : ''; });
      $('q-lock').disabled = local.order.length !== r.items.length;
    };
    app.querySelectorAll('.ritem').forEach(b => b.onclick = () => {
      if (s.you.answer != null) return;
      const n = b.dataset.name, i = local.order.indexOf(n);
      if (i >= 0) local.order.splice(i, 1); else local.order.push(n);
      paint();
    });
    $('q-reset').onclick = () => { local.order = []; paint(); };
    $('q-lock').onclick = () => send(local.order.slice());
  } else {
    app.querySelectorAll('[data-v]').forEach(b => b.onclick = () => {
      if (view.you.answer != null) return;
      const v = r.kind === 'cover' || r.kind === 'tiles' ? +b.dataset.v : b.dataset.v;
      local.choice = b.dataset.v;
      app.querySelectorAll('[data-v]').forEach(x => x.classList.toggle('on', x === b));
      send(v);
    });
  }
}

function updateQuestion(s) {
  const r = s.round;
  const eligibleList = s.players.filter(p => p.connected && !r.sitOut.includes(p.id));
  const done = new Set(r.answered);
  const w = $('q-wait');
  if (w) w.innerHTML = eligibleList.map(p => `<span class="${done.has(p.id) ? 'done' : ''}" style="background:${p.color}" title="${esc(p.name)}">${initial(p.name)}</span>`).join('');
  const st = $('q-status');
  if (st) st.textContent = `${r.answered.length} / ${eligibleList.length} locked in`;
  if (s.you.answer != null && !s.you.sitOut) {
    if (r.kind === 'text' && $('q-form')) $('q-form').outerHTML = `<div class="locked">Locked in: <b>${esc(s.you.answer)}</b></div>`;
    if (r.kind === 'rank' && $('q-lock')) { $('q-lock').closest('.row').outerHTML = `<div class="locked">Order locked in.</div>`; }
    if (r.kind === 'slider' && $('q-lock')) { $('q-range').disabled = true; $('q-lock').outerHTML = `<div class="locked">Locked in: <b>${Number(s.you.answer).toLocaleString()} minutes</b></div>`; }
    if (r.kind === 'multi' && $('q-lock')) { app.querySelectorAll('[data-m]').forEach(b => { b.disabled = true; }); $('q-lock').closest('.row').outerHTML = `<div class="locked">Locked in: <b>${(s.you.answer || []).length ? s.you.answer.map(id => esc(s.players.find(p => p.id === id)?.name || '?')).join(', ') : 'nobody'}</b></div>`; }
    app.querySelectorAll('[data-v]').forEach(b => { b.disabled = true; });
  }
}

// timers, clue reveals and cover zoom run on one animation loop
function tick() {
  requestAnimationFrame(tick);
  const s = view;
  if (!s) return;
  if (s.phase === 'question' && s.round) {
    const r = s.round, total = r.endsAt - r.startedAt, left = Math.max(0, r.endsAt - now()), frac = left / total;
    const t = $('q-timer');
    if (t) { t.firstElementChild.style.transform = `scaleX(${frac})`; t.classList.toggle('low', left < 5000); }
    if (r.kind === 'clues') {
      const shown = Math.min(r.clues.length, Math.floor((now() - r.startedAt) / (r.clueEvery * 1000)) + 1);
      const box = $('q-clues');
      if (box && box.children.length < shown) {
        for (let i = box.children.length; i < shown; i++) {
          const c = r.clues[i];
          box.insertAdjacentHTML('beforeend', `<div class="clue"><span class="n">0${i + 1}</span>${c.img ? `<img class="${c.round ? 'round' : ''}" src="${esc(c.img)}" alt="">` : ''}<span>${esc(c.text)}</span></div>`);
        }
      }
    }
    if (r.kind === 'cover') {
      const img = $('q-cover');
      if (img) { const p = 1 - frac; img.style.transform = `scale(${(7 - 6 * Math.min(1, p * 1.15)).toFixed(3)})`; img.style.filter = `blur(${(14 * (1 - Math.min(1, p * 1.3))).toFixed(1)}px)`; }
    }
  }
  if (['recap', 'intro', 'standings'].includes(s.phase) && s.phaseEnds) {
    const bar = $('phase-bar') || $('recap-bar');
    const total = s.phase === 'recap' ? 6500 : s.phase === 'intro' ? 6000 : 5500;
    if (bar) bar.style.transform = `scaleX(${Math.max(0, Math.min(1, (s.phaseEnds - now()) / total)).toFixed(3)})`;
  }
  if (s.phase === 'reveal') {
    const el = $('rv-next');
    if (el) el.textContent = `${s.ri + 1 >= s.game.total ? 'Results' : 'Standings'} in ${Math.max(0, Math.ceil((s.revealEnds - now()) / 1000))}s`;
  }
}
requestAnimationFrame(tick);

// ---------- reveal ----------
function renderReveal(s) {
  const res = s.reveal || {}, rv = res.reveal || {}, r = s.round;
  const byId = Object.fromEntries(s.players.map(p => [p.id, p]));
  const owner = rv.ownerId && byId[rv.ownerId];
  const hero = rv.img || owner ? `<div class="reveal-hero">${rv.img ? `<img class="${rv.square ? 'square' : ''}" src="${esc(rv.img)}" alt="">` : `<span class="dot" style="width:110px;height:110px;border-radius:50%;display:grid;place-items:center;font-size:44px;font-weight:800;color:var(--bg);background:${owner.color}">${initial(owner.name)}</span>`}
    <div><h2 style="margin:0">${esc(rv.title || '')}</h2><p class="lead">${esc(rv.sub || '')}</p></div></div>` : `<h2>${esc(rv.title || 'Round over')}</h2><p class="lead">${esc(rv.sub || '')}</p>`;
  const tiles = rv.tiles ? `<div class="tiles reveal-tiles" style="margin-bottom:18px">${rv.tiles.map(t => `<div class="tile${t.decoy ? ' decoy' : ''}${t.best ? ' best' : ''}">${t.picture ? `<img src="${esc(t.picture)}" alt="">` : `<span class="ph">${initial(t.name)}</span>`}<b>${esc(t.name)}</b><em>${esc(t.label)}</em><span class="by">${t.by.map(id => byId[id] ? `<i style="background:${byId[id].color}" title="${esc(byId[id].name)}">${initial(byId[id].name)}</i>` : '').join('')}</span></div>`).join('')}</div>` : '';
  const slider = rv.slider ? `<div class="sl-viz"><div class="track">${rv.slider.guesses.map(g => { const p = byId[g.id]; return p ? `<i style="left:${(g.v / rv.slider.max * 100).toFixed(2)}%;background:${p.color}" title="${esc(p.name)}">${initial(p.name)}</i>` : ''; }).join('')}<b style="left:${(rv.slider.answer / rv.slider.max * 100).toFixed(2)}%"></b></div><div class="ticks"><span>0</span><span>${(rv.slider.max / 1000).toFixed(0)}k min</span></div></div>` : '';
  const list = rv.list ? `<div class="results" style="margin-bottom:16px">${rv.list.map(x => `<div class="res" style="grid-template-columns:1fr"><b>${esc(x)}</b></div>`).join('')}</div>` : '';
  const rows = (res.rows || []).map(x => { const p = byId[x.id] || { name: '?', color: '#888' }; return `<div class="res"><span class="dot" style="background:${p.color}">${initial(p.name)}</span><span><b>${esc(p.name)}</b><small>${esc(x.answer)}${x.note ? ' · ' + esc(x.note) : ''}</small></span><span class="pts${x.place ? '' : ' zero'}">+${x.place || 0}<small>${x.points} round pts</small></span></div>`; }).join('')
    || '<p class="sub">Nobody answered in time.</p>';
  app.innerHTML = `<section class="screen${revealPicture(s) ? ' pic-intro' : ''}">
    <div class="topbar"><span>${esc(s.game.title)} · Round ${r.ri + 1} / ${s.game.total}</span><span id="rv-next"></span></div>
    <div class="block br">${hero}${tiles}${slider}${list}<div class="results">${rows}</div>
    ${role === 'host' ? `<div class="row" style="margin-top:18px"><button class="btn solid" id="rv-go">${r.ri + 1 >= s.game.total ? 'See results →' : 'Standings →'}</button></div>` : ''}</div>
  </section>`;
  $('rv-go') && ($('rv-go').onclick = () => act({ t: 'next' }));
}

// ---------- podium ----------
function renderPodium(s) {
  const ranked = racers(s);
  const top = [ranked[1], ranked[0], ranked[2]];
  const heights = [120, 170, 90];
  app.innerHTML = `<section class="screen center pic-intro finale">
    <div class="kicker">${esc(s.game.title)} · Final</div>
    <h2>${!ranked[0]?.gameScore ? 'Nobody scored. Rematch?' : ranked[1] && ranked[1].gameScore === ranked[0].gameScore && ranked[1].raw === ranked[0].raw ? "It's a tie!" : `${esc(ranked[0].name)} takes it.`}</h2>
    ${ranked[1] && ranked[0]?.gameScore && ranked[1].gameScore === ranked[0].gameScore && ranked[1].raw !== ranked[0].raw ? `<p class="lead" style="margin:0 auto">Tied on points, won on round score (${ranked[0].raw} to ${ranked[1].raw}).</p>` : ''}
    <div class="podium">${top.map((p, i) => p ? `<div class="step"><b>${esc(p.name)}</b><small>${p.gameScore} pts</small><div class="bar" style="height:${heights[i]}px;border-color:${p.color};color:${p.color}">${[2, 1, 3][i]}</div></div>` : '').join('')}</div>
    <div class="block" style="max-width:560px;margin:0 auto;text-align:left"><div class="results">
      ${ranked.map((p, i) => `<div class="res"><span class="dot" style="background:${p.color}">${i + 1}</span><span><b>${esc(p.name)}</b><small>${p.score} total tonight</small></span><span class="pts">${p.gameScore}</span></div>`).join('')}
    </div></div>
    ${s.final?.matches?.length ? `<div class="block match" style="max-width:560px;margin:16px auto 0;text-align:left"><div class="kicker">Music Match</div>
      ${s.final.matches.map(m => { const a = s.players.find(p => p.id === m.a), b = s.players.find(p => p.id === m.b); if (!a || !b) return ''; return `<div class="mrow"><span class="pair"><i style="background:${a.color}">${initial(a.name)}</i><i style="background:${b.color}">${initial(b.name)}</i></span><span><b>${esc(a.name)} + ${esc(b.name)}</b><small>${m.shared.length ? 'Both play ' + m.shared.map(esc).join(', ') : 'Nothing in common. Opposites attract?'}</small></span><span class="pct">${m.pct}%</span></div>`; }).join('')}
    </div>` : ''}
    ${role === 'host' ? `<div class="row" style="justify-content:center;margin-top:22px"><button class="btn solid" id="pd-again">Play again</button><button class="btn" id="pd-lobby">Back to lobby</button></div>` : '<p class="lead" style="margin-top:22px">Waiting for the host…</p>'}
  </section>`;
  if (role === 'host') { $('pd-again').onclick = () => act(s.game.set ? { t: 'start', key: 'set', len: s.game.len } : { t: 'start', key: s.game.key }); $('pd-lobby').onclick = () => act({ t: 'lobby' }); }
}

renderStart();
