import { createScene, PROFILE_COLORS } from './scene.js';
import { readFiles } from './data.js';
import { yearsIn, summarize, persona, dayToDate } from './stats.js';
import { demoPlays, PERSONAS } from './demo.js';
import { compat, compatLabel, shared, firsts, crewShared, superlatives } from './compare.js';
import { encode, decode, validate, safeWrappedUrl } from './share.js';
import { spotifyEnabled, startAuth, handleCallback } from './spotify.js';
import { artistInfo, trackCover, artistReach, hiRes } from './media.js';
import { openScan } from './scan.js';

// ---------- helpers ----------
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => Math.round(n).toLocaleString();
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const hourLabel = h => (h % 12 || 12) + (h < 12 ? ' AM' : ' PM');
const dateLabel = (y, di) => dayToDate(y, di).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const isoLabel = iso => { if (!iso) return ''; const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); };
const load = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked */ } };

let toastT;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600); }
function status(msg, err = false) { const s = $('load-status'); s.textContent = msg; s.classList.toggle('err', err); }

// ---------- state ----------
const state = {
  plays: null,                       // raw plays (memory only, never stored)
  me: load('encore.me'),             // my summary
  crew: load('encore.crew') || [],   // [{ profile, color }]
};
const validMe = () => state.me && Array.isArray(state.me.topArtists);
if (!validMe()) state.me = null;
state.crew = state.crew.filter(c => c && c.profile && Array.isArray(c.profile.topArtists));

// ---------- scene + labels ----------
const labelEls = [];
const scene = createScene($('webgl'), {
  onLabels(list) {
    while (labelEls.length < list.length) { const d = document.createElement('div'); d.className = 'marker hidden'; $('labels').appendChild(d); labelEls.push(d); }
    labelEls.forEach((el, i) => {
      const l = list[i];
      if (!l) { el.classList.add('hidden'); return; }
      if (el.dataset.name !== l.name) { el.dataset.name = l.name; el.innerHTML = `<b>${String(l.rank).padStart(2, '0')}</b>${esc(l.name)}`; }
      el.style.transform = `translate(${l.x}px, ${l.y}px) translate(-50%, -100%)`;
      el.classList.toggle('hidden', !l.visible || innerWidth < 900);
    });
  },
});

// ---------- panels / navigation ----------
let panels = [], activePanel = null;
function visiblePanels() { return [...document.querySelectorAll('main .panel')].filter(p => p.offsetParent !== null || getComputedStyle(p).display !== 'none'); }

function shapeData(shape) {
  const me = state.me;
  if (!me) return null;
  if (shape === 'galaxy') return me.topArtists;
  if (shape === 'crew') return [{ color: PROFILE_COLORS[0], totalMin: me.totalMin, compat: null }, ...state.crew.map(c => ({ color: c.color, totalMin: c.profile.totalMin, compat: compat(me, c.profile) }))];
  return me;
}

function activate(p) {
  if (activePanel === p) return;
  activePanel?.classList.remove('active');
  activePanel = p;
  p.classList.add('active', 'seen');
  scene.setShape(p.dataset.shape, shapeData(p.dataset.shape), +p.dataset.x || 0);
  const idx = panels.indexOf(p);
  $('hud-index').textContent = String(idx).padStart(2, '0');
  document.querySelectorAll('#dots button').forEach((b, i) => b.classList.toggle('active', i === idx));
  p.querySelectorAll('.scramble').forEach(scramble);
  if (p.id === 'p-minutes') runCounter();
  if (PIC_PANELS[p.id]) showPic(p.id, 0);
}

// Particles rebuild the photo / cover of whichever artist or track is picked (the #1 to start)
const PIC_PANELS = { 'p-artists': { list: 'a-list', round: true }, 'p-tracks': { list: 'k-list', round: false } };
let picWant = null;
function showPic(panelId, index) {
  const cfg = PIC_PANELS[panelId], p = $(panelId);
  const rows = [...$(cfg.list).querySelectorAll('li.media')];
  const li = rows[index]; if (!li) return;
  rows.forEach(r => r.classList.toggle('pic-on', r === li));
  const img = li.querySelector('img');
  const want = picWant = { panelId, index };
  const go = () => {
    if (picWant !== want || activePanel !== p || !img.src || !img.classList.contains('in')) return;
    scene.setPicture(hiRes(img.src), { round: cfg.round, x: +p.dataset.x || 0 }).then(ok => { if (!ok && picWant === want) scene.setPicture(img.src, { round: cfg.round, x: +p.dataset.x || 0 }); });
  };
  if (img.classList.contains('in')) go();
  else img.addEventListener('load', () => requestAnimationFrame(go), { once: true });
}
let picHoverT;
for (const [panelId, cfg] of Object.entries(PIC_PANELS)) {
  const list = $(cfg.list);
  const pick = e => {
    const li = e.target.closest('li.media'); if (!li) return;
    const i = [...list.querySelectorAll('li.media')].indexOf(li);
    clearTimeout(picHoverT);
    picHoverT = setTimeout(() => { if (activePanel?.id === panelId && !(picWant?.panelId === panelId && picWant.index === i)) showPic(panelId, i); }, e.type === 'click' ? 0 : 140);
  };
  list.addEventListener('pointerover', pick);
  list.addEventListener('click', pick);
}

const io = new IntersectionObserver(entries => {
  for (const e of entries) if (e.isIntersecting) activate(e.target);
}, { rootMargin: '-48% 0px -48% 0px' });

function rebuildNav() {
  panels = visiblePanels();
  io.disconnect();
  panels.forEach(p => io.observe(p));
  $('hud-total').textContent = String(panels.length - 1).padStart(2, '0');
  $('dots').innerHTML = panels.map(p => `<button data-go="${p.id}"><span>${esc(p.dataset.label)}</span><i></i></button>`).join('');
}

document.addEventListener('click', e => {
  const b = e.target.closest('[data-go]');
  if (!b) return;
  e.preventDefault();
  $(b.dataset.go)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
});
// ---------- one scroll = one section ----------
// A wheel gesture (or arrow / Page key) moves exactly one section, then holds for a moment so a long
// trackpad swipe or an extra flick can't skip ahead. Sections taller than the screen scroll normally
// until their edge. Touch screens keep normal swiping.
const snap = { busy: false, until: 0, lastWheel: 0, acc: 0, needQuiet: false };
const docTop = el => el.getBoundingClientRect().top + scrollY;
function currentPanel() {
  const mid = innerHeight / 2;
  return panels.find(p => { const r = p.getBoundingClientRect(); return r.top <= mid && r.bottom > mid; }) || activePanel;
}
function scrollable(el, dir) {
  for (; el && el !== document.body; el = el.parentElement) {
    const st = getComputedStyle(el);
    if (/(auto|scroll)/.test(st.overflowY) && el.scrollHeight > el.clientHeight + 1) {
      if (dir > 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - 1 : el.scrollTop > 0) return true;
    }
  }
  return false;
}
function animateTo(y) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const from = scrollY, dist = y - from, dur = reduce ? 0 : 850, t0 = performance.now();
  snap.busy = true;
  return new Promise(res => {
    const step = now => {
      const t = dur ? Math.min(1, (now - t0) / dur) : 1;
      const e = t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      scrollTo({ top: from + dist * e, behavior: 'instant' });
      if (t < 1) requestAnimationFrame(step); else { snap.busy = false; res(); }
    };
    requestAnimationFrame(step);
  });
}
function stepSection(dir) {
  const cur = currentPanel(); if (!cur) return false;
  const r = cur.getBoundingClientRect();
  // tall section: let it scroll normally until its edge is on screen
  if (dir > 0 && r.bottom > innerHeight + 4) return false;
  if (dir < 0 && r.top < -4) return false;
  const next = panels[panels.indexOf(cur) + dir];
  if (!next) return true;
  const target = dir > 0 ? docTop(next) : Math.max(docTop(next), docTop(next) + next.offsetHeight - innerHeight);
  snap.until = Infinity; snap.needQuiet = true;
  animateTo(target).then(() => { snap.until = performance.now() + 650; });
  return true;
}
addEventListener('wheel', e => {
  if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;           // pinch-zoom, sideways
  if (e.target.closest?.('.scan-back') || scrollable(e.target, Math.sign(e.deltaY))) return;
  const now = performance.now(), gap = now - snap.lastWheel;
  snap.lastWheel = now;
  const dir = Math.sign(e.deltaY); if (!dir) return;
  const cur = currentPanel();
  const r = cur?.getBoundingClientRect();
  const insideTall = r && (dir > 0 ? r.bottom > innerHeight + 4 : r.top < -4);
  if (insideTall && !snap.busy && now > snap.until) { snap.acc = 0; return; } // native scroll inside a tall section
  e.preventDefault();
  // hold: during the move, the pause after it, and until the current flick/trackpad momentum stops
  if (snap.busy || now < snap.until) { snap.acc = 0; return; }
  // after a move, the wheel has to go quiet briefly first: trackpad momentum keeps firing for a second or two
  if (snap.needQuiet) { if (gap < 160) return; snap.needQuiet = false; }
  snap.acc += e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
  if (Math.abs(snap.acc) < 25) return;
  snap.acc = 0;
  stepSection(dir);
}, { passive: false });
addEventListener('keydown', e => {
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.target.closest?.('input, textarea, select, [contenteditable], .scan-back')) return;
  const dir = { ArrowDown: 1, PageDown: 1, ArrowUp: -1, PageUp: -1, ' ': e.shiftKey ? -1 : 1 }[e.key];
  if (!dir) return;
  if (snap.busy || performance.now() < snap.until) { e.preventDefault(); return; }
  if (stepSection(dir)) e.preventDefault();
});

addEventListener('scroll', () => {
  const max = document.documentElement.scrollHeight - innerHeight;
  $('progress').style.width = (max > 0 ? scrollY / max * 100 : 0) + '%';
}, { passive: true });

// Text scramble on chapter entry
const GLYPHS = '!<>-_\\/[]{}=+*^?#01';
function scramble(el) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const final = el.dataset.final || (el.dataset.final = el.textContent);
  let f = 0; const total = 22;
  cancelAnimationFrame(el._raf);
  const tick = () => {
    el.textContent = [...final].map((ch, i) => (ch === ' ' || i < (f / total) * final.length) ? ch : GLYPHS[Math.floor(Math.random() * GLYPHS.length)]).join('');
    if (++f <= total) el._raf = requestAnimationFrame(tick); else el.textContent = final;
  };
  tick();
}

// ---------- rendering: my story ----------
function renderStory() {
  const me = state.me;
  document.body.classList.toggle('has-data', !!me);
  if (!me) { rebuildNav(); return; }
  const full = me.kind === 'export';
  document.querySelectorAll('.needs-full').forEach(p => p.classList.toggle('off', !full));
  $('hud-name').textContent = `${me.name} · ${me.year}`;
  $('hud-sub').textContent = full ? `${fmt(me.totalMin)} minutes · ${fmt(me.uniqueArtists)} artists` : me.kind === 'wrapped' ? [me.totalMin ? `${fmt(me.totalMin)} minutes` : '', me.genre].filter(Boolean).join(' · ') || 'From your Wrapped' : 'Top artists & tracks';
  if (full) { renderMinutes(me); renderClock(me); renderTimeline(me); renderDiscovery(me); }
  renderArtists(me); renderTracks(me); renderCrew(); renderOutro(me);
  rebuildNav();
  hydrateMedia(me);
}

let counterDone = false;
function runCounter() {
  const me = state.me; if (!me || counterDone) return;
  counterDone = true;
  const el = $('m-count'), target = me.totalMin, t0 = performance.now(), dur = 1800;
  const step = now => { const u = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - u, 4); el.textContent = fmt(target * e); if (u < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}

function renderMinutes(me) {
  counterDone = false;
  $('m-count').textContent = '0';
  const daysInYear = (new Date(me.year, 1, 29).getMonth() === 1) ? 366 : 365;
  const listened = me.days.slice(0, daysInYear).filter(v => v > 0).length || 1;
  $('m-days').textContent = (me.totalMin / 1440).toFixed(1) + ' days';
  $('m-plays').textContent = fmt(me.plays);
  $('m-avg').textContent = fmt(me.totalMin / listened) + ' min';

  // Calendar heatmap
  const offset = (new Date(me.year, 0, 1).getDay() + 6) % 7;
  const max = Math.max(1, ...me.days), cell = 10, gap = 2;
  let rects = '';
  for (let d = 0; d < daysInYear; d++) {
    const col = Math.floor((d + offset) / 7), row = (d + offset) % 7, v = me.days[d];
    const a = v ? .18 + .82 * Math.sqrt(v / max) : 0;
    const fill = v ? `rgba(198,255,61,${a.toFixed(2)})` : 'rgba(255,255,255,.05)';
    rects += `<rect x="${col * (cell + gap)}" y="${row * (cell + gap) + 12}" width="${cell}" height="${cell}" fill="${fill}"><title>${dateLabel(me.year, d)}: ${fmt(v)} min</title></rect>`;
  }
  let mlabels = '';
  for (let m = 0; m < 12; m++) {
    const d = Math.round((new Date(me.year, m, 1) - new Date(me.year, 0, 1)) / 864e5);
    mlabels += `<text x="${Math.floor((d + offset) / 7) * (cell + gap)}" y="8">${MON[m]}</text>`;
  }
  const w = 54 * (cell + gap), h = 7 * (cell + gap) + 12;
  $('m-cal').innerHTML = `<svg class="chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="Minutes listened per day">${mlabels}${rects}</svg>`;
  const top = me.binge;
  const missed = daysInYear - listened;
  $('m-binge').innerHTML = top ? `Your biggest day was <b>${dateLabel(me.year, top.day)}</b>: ${fmt(top.min)} minutes, about ${(top.min / 60).toFixed(1)} hours. ${missed > 0 ? `You went silent on ${missed} day${missed === 1 ? '' : 's'}.` : 'You listened every single day.'}` : '';
}

function renderClock(me) {
  const p = persona(me.hours);
  $('c-persona').textContent = p.name;
  $('c-persona').dataset.final = p.name;
  $('c-desc').innerHTML = `${esc(p.blurb)} Your peak hour is <b>${hourLabel(p.peak)}</b>, which holds ${Math.round(p.peakShare * 100)}% of your listening.`;
  const max = Math.max(1, ...me.hours), W = 480, H = 90, bw = W / 24;
  let bars = '';
  me.hours.forEach((v, h) => {
    const bh = Math.max(1, v / max * (H - 16));
    const c = (h < 5 || h >= 21) ? '#8f7bff' : h < 11 ? '#ffb84d' : h < 17 ? '#c6ff3d' : '#ff5a5f';
    bars += `<rect x="${h * bw + 1}" y="${H - 14 - bh}" width="${bw - 2}" height="${bh}" fill="${c}" opacity="${h === p.peak ? 1 : .7}"><title>${hourLabel(h)}: ${fmt(v)} min</title></rect>`;
    if (h % 3 === 0) bars += `<text x="${h * bw + 1}" y="${H}">${hourLabel(h).replace(' ', '')}</text>`;
  });
  $('c-hours').innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Minutes by hour of day">${bars}</svg>`;
  const wmax = Math.max(1, ...me.weekdays);
  let wk = '';
  me.weekdays.forEach((v, i) => {
    const bw2 = v / wmax * 380;
    wk += `<text x="0" y="${i * 16 + 10}">${WD[i]}</text><rect x="40" y="${i * 16 + 2}" width="${bw2}" height="10" fill="${v === wmax ? '#c6ff3d' : 'rgba(242,239,232,.35)'}"><title>${WD[i]}: ${fmt(v)} min</title></rect><text x="${46 + bw2}" y="${i * 16 + 10}">${fmt(v)}</text>`;
  });
  $('c-week').innerHTML = `<svg class="chart" viewBox="0 0 480 ${7 * 16}" role="img" aria-label="Minutes by weekday">${wk}</svg>`;
}

function renderArtists(me) {
  const a = me.topArtists, full = me.kind === 'export';
  const top = a[0];
  $('a-top').textContent = top ? top.name : 'Top artists';
  $('a-top').dataset.final = $('a-top').textContent;
  if (full && top) {
    $('a-note').innerHTML = `Your #1, with <b>${fmt(top.min)} minutes</b> (${Math.round(top.min / me.totalMin * 100)}% of your year). You first played them on ${esc(isoLabel(top.first))}${top.active ? `, and they showed up in ${top.active} of 12 months` : ''}.`;
  } else $('a-note').textContent = me.kind === 'wrapped' ? `Your top ${a.length} from Wrapped${me.genre ? `, in a ${me.genre} year` : ''}. Upload your data export to see minutes and first-listen dates.` : 'Your all-time top artists according to Spotify. Upload your data export to see minutes and first-listen dates.';
  const max = Math.max(1, ...a.slice(0, 10).map(x => x.min || 0));
  $('a-list').innerHTML = a.slice(0, 10).map((x, i) => `
    <li class="media"><span class="rk">${String(i + 1).padStart(2, '0')}</span>
      <img class="av round" alt="" data-artist="${esc(x.name)}">
      <span class="nm"><b>${esc(x.name)}</b><small>${full ? `${fmt(x.plays)} streams · since ${esc(isoLabel(x.first))}` : ''}<span class="fans"></span></small></span>
      <span class="vl">${full ? fmt(x.min) + ' min' : ''}</span>
      ${full ? `<i class="bar" style="--w:calc((100% - 78px) * ${(x.min / max).toFixed(3)})"></i>` : ''}</li>`).join('');
}

function smoothPath(pts) {
  let d = '';
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6], c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d;
}

function renderTimeline(me) {
  const series = me.topArtists.slice(0, 6).filter(a => a.months);
  const colors = ['#c6ff3d', '#3de0ff', '#ff5a5f', '#ffb84d', '#8f7bff', '#ff7ad9'];
  const W = 480, H = 200, pad = 14;
  const totals = Array(12).fill(0).map((_, m) => series.reduce((s, a) => s + a.months[m], 0));
  const maxT = Math.max(1, ...totals);
  const x = m => pad + m / 11 * (W - pad * 2);
  const scale = (H - 40) / maxT;
  let paths = '';
  const base = totals.map(t => -t / 2);
  const acc = base.slice();
  series.forEach((a, k) => {
    const top = [], bot = [];
    for (let m = 0; m < 12; m++) {
      const y0 = acc[m], y1 = acc[m] + a.months[m];
      bot.push([x(m), H / 2 - 10 + y0 * scale]); top.push([x(m), H / 2 - 10 + y1 * scale]);
      acc[m] = y1;
    }
    const rb = bot.slice().reverse();
    paths += `<path d="M${top[0][0]},${top[0][1]}${smoothPath(top)}L${rb[0][0]},${rb[0][1]}${smoothPath(rb)}Z" fill="${colors[k]}" opacity=".82"><title>${esc(a.name)}</title></path>`;
  });
  let labels = '';
  for (let m = 0; m < 12; m += 1) labels += `<text x="${x(m) - 8}" y="${H - 2}">${MON[m]}</text>`;
  $('t-stream').innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Monthly minutes for your top artists">${paths}${labels}</svg>`;
  $('t-legend').innerHTML = series.map((a, k) => `<span><i style="background:${colors[k]}"></i>${esc(a.name)}</span>`).join('');
  let peak = 0; me.months.forEach((v, i) => { if (v > me.months[peak]) peak = i; });
  // biggest riser: top-6 artist whose single best month is the biggest share of their year
  let spike = null;
  for (const a of series) { const mx = Math.max(...a.months), tot = a.months.reduce((s, v) => s + v, 0) || 1; const sh = mx / tot; if (!spike || sh > spike.sh) spike = { a, sh, m: a.months.indexOf(mx) }; }
  $('t-peak').innerHTML = `Your loudest month was <b>${MONTH[peak]}</b> with ${fmt(me.months[peak])} minutes.` + (spike ? ` ${esc(spike.a.name)} had a moment in ${MONTH[spike.m]}: ${Math.round(spike.sh * 100)}% of their year in a single month.` : '');
}

function renderTracks(me) {
  const t = me.topTracks, full = me.kind === 'export';
  $('k-top').textContent = t[0] ? t[0].name : 'Top tracks';
  $('k-top').dataset.final = $('k-top').textContent;
  if (full && t[0]) {
    const obs = t.slice(0, 50).reduce((b, x) => (x.peakPlays > (b?.peakPlays || 0) ? x : b), null);
    $('k-note').innerHTML = `${esc(t[0].artist)}, <b>${fmt(t[0].plays)} plays</b>. ` + (obs ? `Your hardest loop was "${esc(obs.name)}", played ${obs.peakPlays} times on ${dateLabel(me.year, obs.peakDay)} alone.` : '');
  } else $('k-note').textContent = t[0] ? t[0].artist : '';
  const max = Math.max(1, ...t.slice(0, 10).map(x => x.plays || 0));
  $('k-list').innerHTML = t.slice(0, 10).map((x, i) => `
    <li class="media"><span class="rk">${String(i + 1).padStart(2, '0')}</span>
      <img class="av" alt="" data-cover-artist="${esc(x.artist)}" data-cover-track="${esc(x.name)}">
      <span class="nm"><b>${esc(x.name)}</b><small>${esc(x.artist)}${full && x.peakDay >= 0 ? ` · peaked ${dateLabel(me.year, x.peakDay)} (${x.peakPlays}×)` : ''}</small></span>
      <span class="vl">${full ? fmt(x.plays) + ' plays' : ''}</span>
      ${full ? `<i class="bar" style="--w:calc((100% - 78px) * ${(x.plays / max).toFixed(3)})"></i>` : ''}</li>`).join('');
}

function renderDiscovery(me) {
  const n = me.newArtists, tot = n.reduce((a, b) => a + b, 0), max = Math.max(1, ...n);
  let best = 0; n.forEach((v, i) => { if (v > n[best]) best = i; });
  $('d-title').textContent = tot > 60 ? 'Always digging.' : tot > 20 ? 'New ears.' : 'Loyal to the core.';
  $('d-title').dataset.final = $('d-title').textContent;
  $('d-desc').innerHTML = `You played <b>${fmt(tot)} artists</b> for the very first time this year, most of them in ${MONTH[best]}. ${me.loyal ? `${esc(me.loyal.name)} never left, with plays in ${me.loyal.active} of 12 months.` : ''}`;
  const W = 480, H = 110, bw = W / 12;
  let bars = '';
  n.forEach((v, i) => {
    const bh = Math.max(1, v / max * (H - 30));
    bars += `<rect x="${i * bw + 3}" y="${H - 14 - bh}" width="${bw - 6}" height="${bh}" fill="${i === best ? '#c6ff3d' : 'rgba(61,224,255,.55)'}"><title>${MONTH[i]}: ${v} new artists</title></rect><text x="${i * bw + bw / 2 - 6}" y="${H - 18 - bh}">${v}</text><text x="${i * bw + 4}" y="${H}">${MON[i]}</text>`;
  });
  $('d-bars').innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="New artists discovered per month">${bars}</svg>`;
  $('d-stats').innerHTML = `
    <div><dt>Artists played</dt><dd>${fmt(me.uniqueArtists)}</dd></div>
    <div><dt>Different songs</dt><dd>${fmt(me.uniqueTracks)}</dd></div>
    <div><dt>Skip rate</dt><dd>${Math.round(me.skipRate * 100)}%</dd></div>
    <div><dt>Longest streak</dt><dd>${me.streak} days</dd></div>`;
}

// Fill in artist photos, fan counts and album covers once they arrive
let mediaRun = 0;
async function hydrateMedia(me) {
  const run = ++mediaRun;
  const artists = me.topArtists.slice(0, 10);
  const infos = await Promise.all(artists.map(a => artistReach(a.name)));
  if (run !== mediaRun) return;
  document.querySelectorAll('#a-list img[data-artist]').forEach((img, i) => {
    const info = infos[i];
    if (info?.picture) { img.src = info.picture; img.classList.add('in'); }
    const f = img.parentElement.querySelector('.fans');
    if (f && info) f.textContent = (f.parentElement.textContent.trim() ? ' · ' : '') + info.label;
  });
  scene.setOrbPictures(infos.slice(0, 8).map(x => x?.picture || null));
  document.querySelectorAll('#k-list img[data-cover-track]').forEach(async img => {
    const url = await trackCover(img.dataset.coverArtist, img.dataset.coverTrack);
    if (run === mediaRun && url) { img.src = url; img.classList.add('in'); }
  });
}

// ---------- crew ----------
function profiles() { return [{ profile: state.me, color: PROFILE_COLORS[0] }, ...state.crew]; }

function renderCrew() {
  const me = state.me; if (!me) return;
  const all = profiles();
  $('crew-chips').innerHTML = all.map((c, i) => `
    <span class="pchip"><i style="background:${c.color}"></i>${esc(c.profile.name)}${i === 0 ? ' (you)' : ''}
      ${c.profile.wrappedUrl ? `<a href="${esc(c.profile.wrappedUrl)}" target="_blank" rel="noopener noreferrer" title="Open their original Wrapped">Wrapped ↗</a>` : ''}
      ${i > 0 ? `<button data-remove="${i - 1}" aria-label="Remove ${esc(c.profile.name)}">✕</button>` : ''}</span>`).join('');
  const has = state.crew.length > 0;
  $('crew-empty').hidden = has;
  $('crew-content').hidden = !has;
  if (!has) return;

  // Compatibility cards
  $('crew-grid').innerHTML = state.crew.map(c => {
    const f = c.profile, pct = compat(me, f), sh = shared(me, f), fr = firsts(sh);
    const both = sh.slice(0, 3).map(s => `<b>${esc(s.name)}</b>`).join(', ');
    const fp = f.hours ? persona(f.hours).name : null;
    return `<div class="block compat">
      <div class="vs"><i style="background:${PROFILE_COLORS[0]}"></i>You <span style="opacity:.4">×</span> <i style="background:${c.color}"></i>${esc(f.name)}</div>
      <div class="pct" style="color:${c.color}">${pct}<small>%</small></div>
      <div class="lbl" style="color:${c.color}">${compatLabel(pct)}</div>
      <div class="meter"><i style="width:${pct}%;background:${c.color}"></i></div>
      <p>${sh.length ? `${sh.length} shared artist${sh.length === 1 ? '' : 's'} in your top 50s. You both love ${both}.` : 'No overlap in your top 50 artists. Time for a playlist swap.'}</p>
      ${fr.a + fr.b ? `<p>You heard it first on <b>${fr.a}</b> of them, ${esc(f.name)} on <b>${fr.b}</b>.</p>` : ''}
      <p>Their #1: <b>${esc(f.topArtists[0]?.name || '–')}</b>${fp ? ` · ${esc(fp)}` : ''}${f.totalMin ? ` · ${fmt(f.totalMin)} min` : ''}</p>
    </div>`;
  }).join('');

  // Crew clock (overlaid radar)
  const withHours = all.filter(c => c.profile.hours);
  if (withHours.length) {
    const S = 300, cx = S / 2, cy = S / 2, r0 = 24, R = 112;
    const shares = withHours.map(c => { const t = c.profile.hours.reduce((a, b) => a + b, 0) || 1; return c.profile.hours.map(v => v / t); });
    const mx = Math.max(...shares.flat());
    let g = '';
    for (let k = 1; k <= 4; k++) g += `<circle cx="${cx}" cy="${cy}" r="${r0 + R * k / 4}" fill="none" stroke="rgba(255,255,255,.08)"/>`;
    for (let h = 0; h < 24; h += 3) {
      const a = h / 24 * Math.PI * 2;
      g += `<line x1="${cx}" y1="${cy}" x2="${cx + Math.sin(a) * (r0 + R)}" y2="${cy - Math.cos(a) * (r0 + R)}" stroke="rgba(255,255,255,.06)"/>`;
      g += `<text x="${cx + Math.sin(a) * (r0 + R + 14) - 10}" y="${cy - Math.cos(a) * (r0 + R + 14) + 3}">${hourLabel(h).replace(' ', '')}</text>`;
    }
    withHours.forEach((c, i) => {
      const pts = shares[i].map((v, h) => { const a = h / 24 * Math.PI * 2, rr = r0 + v / mx * R; return `${(cx + Math.sin(a) * rr).toFixed(1)},${(cy - Math.cos(a) * rr).toFixed(1)}`; });
      g += `<polygon points="${pts.join(' ')}" fill="${c.color}" fill-opacity=".12" stroke="${c.color}" stroke-width="1.6"><title>${esc(c.profile.name)}</title></polygon>`;
    });
    $('crew-clock').innerHTML = `<svg class="chart" viewBox="-10 -10 ${S + 20} ${S + 20}" style="max-width:360px;margin:0 auto" role="img" aria-label="Listening by hour for each person">${g}</svg>`;
    $('crew-clock-legend').innerHTML = withHours.map(c => `<span><i style="background:${c.color};border-radius:50%"></i>${esc(c.profile.name)} · ${esc(persona(c.profile.hours).name)}</span>`).join('');
  } else {
    $('crew-clock').innerHTML = '<p class="sub">Needs data exports (not the Spotify login) to compare clocks.</p>';
    $('crew-clock-legend').innerHTML = '';
  }

  // Superlatives
  const sup = superlatives(all.map(c => c.profile));
  $('crew-supers').innerHTML = sup.map(s => `<div class="super"><div class="t">${esc(s.title)}</div><div class="w"><i style="background:${all[s.winner].color}"></i>${esc(all[s.winner].profile.name)}</div><div class="v">${esc(s.value)}</div></div>`).join('') || '<p class="sub">Add another full data export to unlock superlatives.</p>';

  // Common ground table
  const rows = crewShared(all.map(c => c.profile)).slice(0, 14);
  if (rows.length) {
    $('crew-shared').innerHTML = `<table class="shared"><thead><tr><th>Artist</th>${all.map(c => `<th style="text-align:center;color:${c.color}">${esc(c.profile.name)}</th>`).join('')}</tr></thead><tbody>
      ${rows.map(r => `<tr><td>${esc(r.name)}</td>${all.map((c, i) => { const h = r.holders.get(i); if (!h) return '<td class="r" style="opacity:.25">–</td>'; const first = r.earliest === i; return `<td class="r${first ? ' top' : ''}" ${first ? `style="background:${c.color}" title="Heard them first: ${esc(isoLabel(h.first))}"` : `title="${h.first ? 'First played ' + esc(isoLabel(h.first)) : ''}"`}>#${h.rank}</td>`; }).join('')}</tr>`).join('')}
    </tbody></table>`;
  } else $('crew-shared').innerHTML = '<p class="sub">No artists in common yet. That says something.</p>';

  if (activePanel?.id === 'p-crew') scene.setShape('crew', shapeData('crew'), 0);
}

function nextColor() {
  const used = new Set(state.crew.map(c => c.color));
  return PROFILE_COLORS.slice(1).find(c => !used.has(c)) || PROFILE_COLORS[1 + state.crew.length % (PROFILE_COLORS.length - 1)];
}
function addFriend(profile) {
  const sig = p => `${p.name}|${p.year}|${p.totalMin}|${p.topArtists[0]?.name}`;
  if (state.me && sig(profile) === sig(state.me)) { toast("That's your own card"); return false; }
  const i = state.crew.findIndex(c => sig(c.profile) === sig(profile));
  if (i >= 0) { state.crew[i].profile = profile; toast(`Updated ${profile.name}`); }
  else { state.crew.push({ profile, color: nextColor() }); toast(`${profile.name} joined your crew`); }
  save('encore.crew', state.crew);
  renderCrew();
  return true;
}

$('crew-chips').addEventListener('click', e => {
  const b = e.target.closest('[data-remove]'); if (!b) return;
  state.crew.splice(+b.dataset.remove, 1);
  save('encore.crew', state.crew); renderCrew();
});
$('crew-add-btn').addEventListener('click', async () => {
  const v = $('crew-add-input').value.trim(); if (!v) return;
  try { addFriend(await decode(v)); $('crew-add-input').value = ''; } catch { toast("That code didn't work. Check you copied all of it"); }
});
$('crew-add-input').addEventListener('keydown', e => { if (e.key === 'Enter') $('crew-add-btn').click(); });
$('crew-file').addEventListener('change', async e => {
  for (const f of e.target.files) {
    try { const txt = (await f.text()).trim(); addFriend(txt.startsWith('{') ? validate(JSON.parse(txt)) : await decode(txt)); } catch { toast(`Couldn't read ${f.name}`); }
  }
  e.target.value = '';
});
$('crew-demo').addEventListener('click', addDemoFriends);

function addDemoFriends() {
  const year = state.me?.year || new Date().getFullYear();
  for (const k of ['maya', 'jordan', 'dad']) {
    const p = summarize(demoPlays(k), year, { name: PERSONAS[k].name });
    if (p) addFriend(p);
  }
}

async function inviteLink() {
  const code = await encode(state.me);
  return location.origin + location.pathname + '#add=' + code;
}
async function copy(text, msg) {
  try { await navigator.clipboard.writeText(text); toast(msg); }
  catch { prompt('Copy this:', text); }
}
$('share-link-btn').addEventListener('click', async () => copy(await inviteLink(), 'Invite link copied'));
$('o-share').addEventListener('click', async () => copy(await inviteLink(), 'Invite link copied'));
$('share-file-btn').addEventListener('click', async () => {
  const blob = new Blob([await encode(state.me)], { type: 'text/plain' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${(state.me.name || 'my').replace(/[^\w-]+/g, '_')}-${state.me.year}.encore`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

function renderOutro(me) {
  $('o-title').textContent = me.totalMin ? `${fmt(me.totalMin)} min.` : 'Encore.';
  $('o-title').dataset.final = $('o-title').textContent;
  $('o-lead').textContent = me.kind === 'export'
    ? `${me.year}: ${me.topArtists[0]?.name || ''} on top, ${fmt(me.uniqueArtists)} artists in total. Send your card to someone whose taste you want to judge.`
    : 'Send your card to someone whose taste you want to judge.';
  const w = $('o-wrapped');
  w.hidden = !me.wrappedUrl;
  if (me.wrappedUrl) w.href = me.wrappedUrl;
}
$('o-restart').addEventListener('click', () => {
  if (!confirm('Clear your year and your crew from this browser?')) return;
  localStorage.removeItem('encore.me'); localStorage.removeItem('encore.crew');
  state.me = null; state.crew = []; state.plays = null;
  $('year-row').innerHTML = '';
  status('');
  renderStory();
  $('p-load').scrollIntoView();
});

// ---------- loading data ----------
function myMeta() {
  return { name: $('in-name').value.trim().slice(0, 24) || 'You', wrappedUrl: safeWrappedUrl($('in-wrapped').value) };
}
function setMe(summary, jump = true) {
  state.me = summary;
  save('encore.me', summary);
  renderStory();
  if (jump) requestAnimationFrame(() => $(summary.kind !== 'export' ? 'p-artists' : 'p-minutes').scrollIntoView({ behavior: 'smooth' }));
}
function renderYears(years, current) {
  $('year-row').innerHTML = years.length > 1
    ? `<span class="note" style="margin-right:4px">Year:</span>` + years.map(y => `<button class="chip${y === current ? ' on' : ''}" data-year="${y}">${y}</button>`).join('')
    : '';
}
$('year-row').addEventListener('click', e => {
  const b = e.target.closest('[data-year]'); if (!b || !state.plays) return;
  const y = +b.dataset.year;
  renderYears(yearsIn(state.plays), y);
  setMe(summarize(state.plays, y, myMeta()));
});

async function handleFiles(files) {
  if (!files?.length) return;
  status('Reading your history…');
  try {
    const plays = await readFiles(files);
    state.plays = plays;
    const years = yearsIn(plays);
    const thisYear = new Date().getFullYear();
    const year = years.includes(thisYear) ? thisYear : years[0];
    renderYears(years, year);
    status(`Loaded ${fmt(plays.length)} plays across ${years.length} year${years.length === 1 ? '' : 's'}.`);
    setMe(summarize(plays, year, myMeta()));
  } catch (err) {
    status(err.message || 'Something went wrong reading that file.', true);
  }
}
$('file').addEventListener('change', e => handleFiles(e.target.files));
const drop = $('drop');
['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('drag'); }));
['dragleave', 'drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('drag'); }));
drop.addEventListener('drop', e => handleFiles(e.dataTransfer.files));
// allow dropping anywhere on the load panel
$('p-load').addEventListener('dragover', e => e.preventDefault());
$('p-load').addEventListener('drop', e => { e.preventDefault(); handleFiles(e.dataTransfer.files); });

function runDemo() {
  status('Building a demo year…');
  setTimeout(() => {
    const plays = demoPlays('you');
    state.plays = plays;
    const year = new Date().getFullYear();
    renderYears(yearsIn(plays), year);
    const meta = myMeta();
    setMe(summarize(plays, year, meta), false);
    if (!state.crew.length) addDemoFriends();
    status('Demo loaded. The artists are made up. Scroll down to explore.');
    $('p-minutes').scrollIntoView({ behavior: 'smooth' });
  }, 30);
}
$('btn-demo').addEventListener('click', runDemo);
$('btn-scan').addEventListener('click', () => openScan({
  name: myMeta().name,
  onSave: card => { state.plays = null; renderYears([], 0); status(`Saved your Wrapped: ${card.topArtists.length} top artists, ${card.topTracks.length} songs.`); setMe(validate({ ...card, wrappedUrl: myMeta().wrappedUrl })); },
}));
$('btn-demo-hero').addEventListener('click', runDemo);

$('btn-connect').addEventListener('click', () => {
  if (!spotifyEnabled()) {
    status('Spotify login isn\'t set up on this copy yet. Add a Spotify app Client ID in js/config.js (see the README). Until then, use the data export.', true);
    return;
  }
  startAuth();
});

// Keep the Wrapped link and name in sync with the saved profile
function syncMeta() {
  if (!state.me) return;
  const m = myMeta();
  state.me.name = m.name; state.me.wrappedUrl = m.wrappedUrl;
  save('encore.me', state.me);
  $('hud-name').textContent = `${state.me.name} · ${state.me.year}`;
  renderCrew(); renderOutro(state.me);
}
$('in-name').addEventListener('change', syncMeta);
$('in-wrapped').addEventListener('change', () => {
  const raw = $('in-wrapped').value.trim();
  if (raw && !safeWrappedUrl(raw)) { status('That doesn\'t look like a Spotify link. It should start with https://www.spotify.com/ or https://spotify.link/', true); return; }
  if (raw) status('Wrapped link pinned to your card.');
  syncMeta();
});

// ---------- cursor ----------
const cur = $('cursor');
// The real pointer stays visible until the circle is following a real mouse, and comes back
// whenever the mouse leaves the window or a touch/pen is used.
const root = document.documentElement;
const fine = matchMedia('(pointer: fine)');
addEventListener('pointermove', e => {
  if (e.pointerType !== 'mouse' || !fine.matches) { root.classList.remove('cc'); return; }
  cur.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
  root.classList.add('cc');
  cur.classList.toggle('link', !!(e.target instanceof Element && e.target.closest('button, a, label, .opt, summary, li.media')));
});
document.addEventListener('mouseleave', () => root.classList.remove('cc'));
addEventListener('blur', () => root.classList.remove('cc'));

// ---------- boot ----------
(async function boot() {
  if (state.me) { $('in-name').value = state.me.name === 'You' ? '' : state.me.name; $('in-wrapped').value = state.me.wrappedUrl || ''; }
  try {
    const api = await handleCallback();
    if (api) { api.name = $('in-name').value.trim() || api.name; setMe(api, false); status('Connected. Spotify shared your top artists and tracks.'); }
  } catch (err) { status(err.message, true); }

  if (location.hash.includes('add=')) {
    try {
      const p = await decode(location.hash);
      history.replaceState(null, '', location.pathname + location.search);
      if (state.me) { addFriend(p); renderStory(); setTimeout(() => $('p-crew').scrollIntoView(), 1400); }
      else {
        state.crew.push({ profile: p, color: nextColor() }); save('encore.crew', state.crew);
        status(`${p.name} invited you. Load your own year to compare.`);
        setTimeout(() => $('p-load').scrollIntoView(), 1400);
      }
    } catch { toast('That invite link looks broken'); }
  }

  renderStory();

  // loader
  const bar = document.querySelector('#loader .bar i'), count = document.querySelector('#loader .count');
  let n = 0;
  const iv = setInterval(() => {
    n = Math.min(100, n + 4 + Math.random() * 9);
    bar.style.width = n + '%'; count.textContent = String(Math.floor(n)).padStart(3, '0');
    if (n >= 100) {
      clearInterval(iv);
      setTimeout(() => {
        $('loader').classList.add('done'); document.body.classList.remove('loading');
        if (!activePanel) activate(panels[0]);
      }, 250);
    }
  }, 60);
})();
