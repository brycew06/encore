// Game Night: host engine + UI for host and guests.
import { createScene, PROFILE_COLORS } from '../scene.js';
import { createHost, joinRoom, cleanCode } from './net.js';
import { GAMES, gameByKey, buildRounds, scoreRound } from './games.js';
import { validate } from '../share.js';
import { summarize } from '../stats.js';
import { demoPlays, PERSONAS } from '../demo.js';
import { openScan } from '../scan.js';

const $ = id => document.getElementById(id);
const app = $('app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const initial = n => esc((String(n || '?').trim()[0] || '?').toUpperCase());
let toastT;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600); }

const scene = createScene($('webgl'));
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
function picture(src, round) {
  scene.setPicture(src, { round, y: innerWidth < 900 ? .3 : 0, size: innerWidth < 900 ? 3.3 : 3.9 });
}
function sceneFor(s) {
  const k = s.phase === 'lobby' ? 'lobby:' + s.players.map(p => p.id + p.connected).join() : s.phase + ':' + (s.round?.ri ?? '');
  if (k === sceneKey) return;
  sceneKey = k;
  clearTimeout(lobbyT);
  if (s.phase === 'lobby') {
    const crew = () => scene.setShape('crew', s.players.filter(p => p.connected).map((p, i) => ({ color: p.color, totalMin: p.min || 1, compat: i === 0 ? null : 55 })), 0);
    crew();
    // whoever just joined: their icon forms for a moment, then back to the crew
    const fresh = s.players.filter(p => p.connected && !lobbySeen.has(p.id));
    s.players.forEach(p => lobbySeen.add(p.id));
    const newest = fresh[fresh.length - 1];
    if (newest) { picture(iconCanvas(newest.name, newest.color), true); lobbyT = setTimeout(() => { if (view?.phase === 'lobby') crew(); }, 3500); }
  } else if (s.phase === 'podium') {
    scene.setShape('burst', null, 0);
    const win = [...s.players].sort((a, b) => b.gameScore - a.gameScore)[0];
    if (win) picture(iconCanvas(win.name, win.color), true);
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
const S = { code: '', phase: 'lobby', players: [], gameKey: null, rounds: [], ri: -1, roundStart: 0, endsAt: 0, answers: new Map(), reveal: null, revealEnds: 0, gameScores: {}, timer: null, busy: false };
const player = id => S.players.find(p => p.id === id);
const curRound = () => S.rounds[S.ri];
function sitOutFor(id) { const r = curRound(); return !!r && (r.pub.sitOut.includes(id) || (r.secret.secretSitOut || []).includes(id)); }
const eligible = () => S.players.filter(p => p.connected && !sitOutFor(p.id));
function nextColor() { const used = new Set(S.players.map(p => p.color)); return PROFILE_COLORS.find(c => !used.has(c)) || PROFILE_COLORS[S.players.length % PROFILE_COLORS.length]; }

function publicState(forId) {
  const r = curRound(), inRound = ['question', 'scoring', 'reveal'].includes(S.phase) && r;
  return {
    code: S.code, phase: S.phase, now: Date.now(),
    game: S.gameKey ? { key: S.gameKey, title: gameByKey(S.gameKey).title, total: S.rounds.length } : null,
    players: S.players.map(p => ({ id: p.id, name: p.name, color: p.color, score: p.score, gameScore: S.gameScores[p.id] || 0, connected: p.connected, hasCard: !!p.card, top: p.card?.topArtists?.[0]?.name || null, min: p.card?.totalMin || null })),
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
function submit(id, ri, value) {
  if (S.phase !== 'question' || ri !== S.ri || S.answers.has(id) || sitOutFor(id) || !player(id)) return;
  if (typeof value === 'string') value = value.slice(0, 80);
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

async function startGame(key) {
  if (S.busy) return;
  const g = gameByKey(key);
  const withCards = S.players.filter(p => p.connected && p.card);
  if (withCards.length < g.minCards) { toast(`${g.title} needs ${g.minCards}+ players with cards`); return; }
  S.busy = true; S.gameKey = key; S.phase = 'loading'; sync();
  let rounds = [];
  try { rounds = await buildRounds(key, withCards); } catch (e) { console.error(e); }
  S.busy = false;
  if (!rounds.length) { S.phase = 'lobby'; S.gameKey = null; toast("Couldn't build rounds for that game"); sync(); return; }
  S.rounds = rounds; S.ri = -1; S.gameScores = {};
  nextRound();
}
function nextRound() {
  clearTimeout(S.timer);
  S.ri++; S.answers = new Map(); S.reveal = null;
  if (S.ri >= S.rounds.length) { S.phase = 'podium'; sync(); return; }
  const g = gameByKey(S.gameKey);
  S.phase = 'question'; S.roundStart = Date.now(); S.endsAt = S.roundStart + g.time * 1000;
  S.timer = setTimeout(endRound, g.time * 1000 + 400);
  sync();
}
async function endRound() {
  if (S.phase !== 'question') return;
  clearTimeout(S.timer);
  S.phase = 'scoring'; sync();
  const g = gameByKey(S.gameKey);
  let res;
  try { res = await scoreRound(S.gameKey, curRound(), S.answers, S.players, g.time); }
  catch (e) { console.error(e); res = { points: {}, rows: [], reveal: { title: 'Round over' } }; }
  for (const [id, pts] of Object.entries(res.points)) { S.gameScores[id] = (S.gameScores[id] || 0) + pts; const p = player(id); if (p) p.score += pts; }
  // reveals with a picture get 3 extra seconds: the particles form it before the results slide in
  const hold = 10000 + (res.reveal?.img || res.reveal?.ownerId ? 3000 : 0);
  S.reveal = res; S.phase = 'reveal'; S.revealEnds = Date.now() + hold;
  S.timer = setTimeout(nextRound, hold);
  sync();
}
function backToLobby() { clearTimeout(S.timer); S.phase = 'lobby'; S.gameKey = null; S.rounds = []; S.ri = -1; sync(); }

// One entry point for "do something" from the local UI
function act(msg) {
  if (role === 'host') {
    if (msg.t === 'answer') submit('host', msg.ri, msg.value);
    else if (msg.t === 'start') startGame(msg.key);
    else if (msg.t === 'next') { if (S.phase === 'reveal') nextRound(); else if (S.phase === 'question') endRound(); }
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
  const key = `${s.phase}:${s.round?.ri ?? ''}:${s.game?.key || ''}`;
  if (s.phase === 'lobby') { renderedKey = key; return renderLobby(s); }
  if (key !== renderedKey) {
    renderedKey = key;
    if (s.phase === 'loading') app.innerHTML = `<section class="screen center"><div class="kicker">${esc(s.game?.title)}</div><h2>Shuffling the crate…</h2><p class="lead">Looking up artists, covers and fan counts.</p></section>`;
    else if (s.phase === 'question') renderQuestion(s);
    else if (s.phase === 'scoring') app.innerHTML = `<section class="screen center"><div class="kicker">${esc(s.game?.title)} · Round ${s.round.ri + 1}</div><h2>Checking answers…</h2></section>`;
    else if (s.phase === 'reveal') renderReveal(s);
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
      <div class="kicker">Encore · Game Night</div>
      <h1>Game<span>Night</span></h1>
      <p class="lead">Play with everyone's listening year. One person hosts and everyone else joins with the room code on their own phone.</p>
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
  $('g-scan').onclick = () => {
    const nm = $('g-name').value.trim().slice(0, 20);
    if (nm) localStorage.setItem('encore.gname', nm);
    openScan({ name: nm || 'You', onSave: card => {
      savedMe = validate(card);
      localStorage.setItem('encore.me', JSON.stringify(savedMe));
      const code = $('g-code').value;
      renderStart();
      $('g-code').value = code;
      toast(`Saved: ${savedMe.topArtists.length} top artists, ${savedMe.topTracks.length} songs`);
    } });
  };
  if (pre) $('g-name').focus();
}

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
      <h3>${isHost ? 'Pick a game' : 'Waiting for the host to pick a game'}</h3>
      <p class="sub">${s.players.filter(p => p.connected).length} in the room · ${cards} with cards. Scores add up across games.</p>
      <div class="games">
        ${GAMES.map(g => `<button class="gcard" data-game="${g.key}" ${isHost && cards >= g.minCards ? '' : 'disabled'}>
          <span class="g">${esc(g.tag)}${cards < g.minCards ? ` · needs ${g.minCards} cards` : ''}</span><span class="t">${esc(g.title)}</span><span class="b">${esc(g.blurb)}</span></button>`).join('')}
      </div>
    </div>
  </section>`;
  $('copy-link').onclick = async () => { try { await navigator.clipboard.writeText(link); toast('Invite link copied'); } catch { prompt('Copy this link:', link); } };
  if (isHost) app.querySelectorAll('[data-game]').forEach(b => b.onclick = () => act({ t: 'start', key: b.dataset.game }));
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
  } else if (r.kind === 'rank') {
    body = `<div class="rank" id="q-rank">${r.items.map(it => `<button class="ritem" data-name="${esc(it.name)}"><span class="pos"></span>${it.picture ? `<img src="${esc(it.picture)}" alt="">` : '<span class="ph"></span>'}<span>${esc(it.name)}</span></button>`).join('')}</div>
      <div class="row" style="margin-top:14px"><button class="btn solid" id="q-lock" disabled>Lock in order</button><button class="btn" id="q-reset">Reset</button></div>`;
  }
  const hostCtl = role === 'host' ? `<div class="row" style="margin-top:18px"><button class="btn" id="q-skip">End round now</button></div>` : '';
  app.innerHTML = `<section class="screen">${head}${body}<div id="q-status" class="status"></div><div class="waiting" id="q-wait"></div>${hostCtl}</section>`;

  const send = value => act({ t: 'answer', ri: r.ri, value });
  $('q-skip') && ($('q-skip').onclick = () => act({ t: 'next' }));
  if (s.you.sitOut) return;
  if (r.kind === 'text') {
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
  if (s.phase === 'reveal') {
    const el = $('rv-next');
    if (el) el.textContent = `Next round in ${Math.max(0, Math.ceil((s.revealEnds - now()) / 1000))}s`;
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
  const list = rv.list ? `<div class="results" style="margin-bottom:16px">${rv.list.map(x => `<div class="res" style="grid-template-columns:1fr"><b>${esc(x)}</b></div>`).join('')}</div>` : '';
  const rows = (res.rows || []).map(x => { const p = byId[x.id] || { name: '?', color: '#888' }; return `<div class="res"><span class="dot" style="background:${p.color}">${initial(p.name)}</span><span><b>${esc(p.name)}</b><small>${esc(x.answer)}${x.note ? ' · ' + esc(x.note) : ''}</small></span><span class="pts${x.points ? '' : ' zero'}">+${x.points}</span></div>`; }).join('')
    || '<p class="sub">Nobody answered in time.</p>';
  app.innerHTML = `<section class="screen${revealPicture(s) ? ' pic-intro' : ''}">
    <div class="topbar"><span>${esc(s.game.title)} · Round ${r.ri + 1} / ${s.game.total}</span><span id="rv-next"></span></div>
    <div class="block br">${hero}${tiles}${list}<div class="results">${rows}</div>
    ${role === 'host' ? `<div class="row" style="margin-top:18px"><button class="btn solid" id="rv-go">${r.ri + 1 >= s.game.total ? 'See results →' : 'Next round →'}</button></div>` : ''}</div>
  </section>`;
  $('rv-go') && ($('rv-go').onclick = () => act({ t: 'next' }));
}

// ---------- podium ----------
function renderPodium(s) {
  const ranked = s.players.filter(p => p.gameScore > 0 || p.connected).sort((a, b) => b.gameScore - a.gameScore);
  const top = [ranked[1], ranked[0], ranked[2]];
  const heights = [120, 170, 90];
  app.innerHTML = `<section class="screen center pic-intro">
    <div class="kicker">${esc(s.game.title)} · Final</div>
    <h2>${esc(ranked[0]?.name || 'Nobody')} takes it.</h2>
    <div class="podium">${top.map((p, i) => p ? `<div class="step"><b>${esc(p.name)}</b><small>${p.gameScore} pts</small><div class="bar" style="height:${heights[i]}px;border-color:${p.color};color:${p.color}">${[2, 1, 3][i]}</div></div>` : '').join('')}</div>
    <div class="block" style="max-width:560px;margin:0 auto;text-align:left"><div class="results">
      ${ranked.map((p, i) => `<div class="res"><span class="dot" style="background:${p.color}">${i + 1}</span><span><b>${esc(p.name)}</b><small>${p.score} total tonight</small></span><span class="pts">${p.gameScore}</span></div>`).join('')}
    </div></div>
    ${role === 'host' ? `<div class="row" style="justify-content:center;margin-top:22px"><button class="btn solid" id="pd-again">Play again</button><button class="btn" id="pd-lobby">Back to lobby</button></div>` : '<p class="lead" style="margin-top:22px">Waiting for the host…</p>'}
  </section>`;
  if (role === 'host') { $('pd-again').onclick = () => act({ t: 'start', key: s.game.key }); $('pd-lobby').onclick = () => act({ t: 'lobby' }); }
}

renderStart();
