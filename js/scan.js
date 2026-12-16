// "Scan my Wrapped": upload screenshots → read them on-device → review/fix → a 'wrapped' card.
// Used by both the Deep Dive (index.html) and Game Night (game.html).
import { scanScreenshots } from './ocr.js';
import { checkArtist } from './media.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const splitArtists = s => String(s || '').split(/\s*,\s*/).map(x => x.trim()).filter(Boolean);

const STYLE = `
body:has(.scan-back) #cursor{display:none!important}
html .scan-back.scan-back,html .scan-back.scan-back *{cursor:auto!important}html .scan-back.scan-back button,html .scan-back.scan-back label,html .scan-back.scan-back summary{cursor:pointer!important}html .scan-back.scan-back input{cursor:text!important}
.scan-back{position:fixed;inset:0;z-index:300;background:rgba(6,5,10,.82);backdrop-filter:blur(10px);display:grid;place-items:start center;overflow:auto;padding:5vh 14px}
.scan{width:min(760px,100%);background:#100e17;border:1px solid rgba(255,255,255,.1);padding:28px;position:relative;color:#f2efe8;font-family:Inter,system-ui,sans-serif}
.scan h2{font-size:clamp(26px,4vw,38px);font-weight:800;letter-spacing:-.03em;margin:4px 0 8px}
.scan .k{font-family:'JetBrains Mono',monospace;font-size:10px;letter-spacing:.2em;text-transform:uppercase;color:#c6ff3d}
.scan p{color:rgba(242,239,232,.62);font-size:14px;line-height:1.55;font-weight:300;margin:0 0 14px}
.scan .x{position:absolute;top:14px;right:14px;background:none;border:1px solid rgba(255,255,255,.14);color:#f2efe8;width:34px;height:34px;font-size:16px}
.scan .steps{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:18px 0}
.scan .step{border:1px solid rgba(255,255,255,.1);padding:14px;background:rgba(255,255,255,.02)}
.scan .step b{display:block;font-size:14px;margin:10px 0 4px}
.scan .step small{display:block;font-size:12px;line-height:1.45;color:rgba(242,239,232,.55)}
.scan .step .n{font-family:'JetBrains Mono',monospace;font-size:10px;color:#c6ff3d;letter-spacing:.14em}
.scan .ph{height:118px;border:1px solid rgba(255,255,255,.14);border-radius:14px;width:68px;margin:10px auto 0;padding:9px 7px;display:flex;flex-direction:column;gap:4px;background:#0b0a10}
.scan .ph i{display:block;height:4px;border-radius:2px;background:rgba(255,255,255,.18)}
.scan .ph i.c{background:#ff8a7a}.scan .ph i.l{background:#c6ff3d}.scan .ph .sq{height:30px;border-radius:3px;background:linear-gradient(135deg,#ff5a5f,#8f7bff,#3de0ff);margin-bottom:3px}
.scan .ph.up{display:grid;place-items:center;font-size:30px;color:#c6ff3d}
.scan .btn{font:600 11px 'JetBrains Mono',monospace;letter-spacing:.14em;text-transform:uppercase;padding:13px 18px;border:1px solid rgba(255,255,255,.18);background:none;color:#f2efe8}
.scan .btn.solid{background:#c6ff3d;color:#0b0a10;border-color:#c6ff3d}
.scan .btn:disabled{opacity:.4}
.scan .row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
.scan input[type=text],.scan input[type=number]{width:100%;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.12);color:#f2efe8;padding:10px 12px;font:15px Inter,system-ui,sans-serif}
.scan input.flag{border-color:#ff5a5f}
.scan label.f{display:block;font-family:'JetBrains Mono',monospace;font-size:10px;letter-spacing:.16em;text-transform:uppercase;color:rgba(242,239,232,.5);margin:14px 0 6px}
.scan .t5{display:grid;gap:8px}
.scan .t5 .a{display:grid;grid-template-columns:22px 38px 1fr;gap:10px;align-items:center}
.scan .t5 .a span{font-family:'JetBrains Mono',monospace;font-size:11px;color:#c6ff3d}
.scan .sc-av{width:38px;height:38px;border-radius:50%;object-fit:cover;background:rgba(255,255,255,.06)}
.scan .g2{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.scan .sc-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
.scan .sc-chip{display:inline-flex;align-items:center;gap:6px;padding:4px 10px 4px 4px;border:1px solid rgba(255,255,255,.12);border-radius:99px;font-size:12px;background:rgba(255,255,255,.03);color:#f2efe8}
.scan .sc-chip img,.scan .sc-chip .dot{width:22px;height:22px;border-radius:50%;object-fit:cover;background:rgba(255,255,255,.1)}
.scan .sc-chip.flag{border-color:#ff5a5f;color:#ff8a7a}
.scan .sc-chip input{width:150px;padding:3px 6px;font-size:12px}
.scan details{margin-top:14px;border-top:1px solid rgba(255,255,255,.08);padding-top:12px}
.scan summary{font-family:'JetBrains Mono',monospace;font-size:10px;letter-spacing:.16em;text-transform:uppercase;color:rgba(242,239,232,.6)}
.scan .songs{display:grid;gap:4px;margin-top:10px;max-height:340px;overflow:auto}
.scan .songs .s{display:grid;grid-template-columns:30px 1fr 1fr 26px;gap:6px;align-items:center}
.scan .songs .s span{font-family:'JetBrains Mono',monospace;font-size:10px;color:rgba(242,239,232,.45)}
.scan .songs input{padding:6px 8px;font-size:13px}
.scan .s.add{display:grid;grid-template-columns:56px 1fr 1fr auto;gap:6px;margin-top:8px}.scan .s.add input{padding:6px 8px;font-size:13px}.scan .s.add .btn{padding:6px 12px}
.scan .songs button{background:none;border:none;color:rgba(242,239,232,.4);font-size:14px}
.scan .drop-zone{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;min-height:120px;border:1.5px dashed rgba(198,255,61,.45);background:rgba(198,255,61,.04);text-align:center;padding:18px;transition:.2s}
.scan .drop-zone b{font-size:17px;font-weight:700}.scan .drop-zone small{font-size:12px;color:rgba(242,239,232,.55)}
.scan .drop-zone:hover,.scan-back.drag .drop-zone{border-color:#c6ff3d;background:rgba(198,255,61,.1)}
.scan-back.drag .scan{outline:2px solid #c6ff3d;outline-offset:6px}
.scan .bar{height:3px;background:rgba(255,255,255,.08);margin:18px 0 8px}.scan .bar i{display:block;height:100%;background:#c6ff3d;width:0;transition:width .4s}
.scan .err{color:#ff5a5f;font-size:13px;min-height:18px;margin-top:10px}
.scan .warn{border-left:2px solid #ffb84d;padding:8px 12px;background:rgba(255,184,77,.06);font-size:13px;color:#ffcf85;margin:12px 0}
@media (max-width:640px){.scan{padding:22px 16px}.scan .steps{grid-template-columns:1fr}.scan .ph{display:none}.scan .g2{grid-template-columns:1fr}.scan .songs .s{grid-template-columns:24px 1fr 1fr 22px}}
`;

function ensureCss() {
  if (document.getElementById('scan-css')) return;
  const s = document.createElement('style'); s.id = 'scan-css'; s.textContent = STYLE; document.head.appendChild(s);
}

/**
 * Opens the scanner. onSave(card) receives a validated-shape card:
 * { v:1, kind:'wrapped', name, year, totalMin, genre, topArtists:[{name}], topTracks:[{name, artist}] }
 */
export function openScan({ name = 'You', year = new Date().getFullYear(), onSave, files = null }) {
  ensureCss();
  const back = document.createElement('div');
  back.className = 'scan-back';
  back.innerHTML = `<div class="scan" role="dialog" aria-modal="true" aria-label="Scan my Wrapped"><button class="x" aria-label="Close">✕</button><div class="body"></div></div>`;
  document.body.appendChild(back);
  const body = back.querySelector('.body');
  const close = () => back.remove();
  back.querySelector('.x').onclick = close;
  back.addEventListener('click', e => { if (e.target === back) close(); });
  // drop screenshots anywhere on the scan window, or paste them (Cmd/Ctrl+V)
  let reading = false;
  const take = list => { const imgs = [...(list || [])].filter(f => f.type.startsWith('image/')); if (imgs.length && !reading) run(imgs); };
  back.addEventListener('dragover', e => { e.preventDefault(); back.classList.add('drag'); });
  back.addEventListener('dragleave', e => { if (e.target === back) back.classList.remove('drag'); });
  back.addEventListener('drop', e => { e.preventDefault(); back.classList.remove('drag'); take(e.dataTransfer.files); });
  const onPaste = e => { if (back.isConnected) take(e.clipboardData?.files); else removeEventListener('paste', onPaste); };
  addEventListener('paste', onPaste);

  // ---- step 1: instructions + upload ----
  function intro(err = '') {
    body.innerHTML = `
      <div class="k">Scan my Wrapped</div>
      <h2>Screenshots in, stats out.</h2>
      <p>Spotify won't let other sites open Wrapped links, so grab a couple of screenshots instead. They're read right here on your device and never uploaded.</p>
      <div class="steps">
        <div class="step"><span class="n">01 · NEEDED</span><div class="ph"><div class="sq"></div><i class="c" style="width:40%"></i><i class="c"></i><i class="c" style="width:80%"></i><i class="c"></i><i class="c" style="width:60%"></i></div>
          <b>Your summary card</b><small>Open Wrapped in the Spotify app, swipe to the last card ("Your Year in Music": top artists, top songs, minutes) and screenshot it.</small></div>
        <div class="step"><span class="n">02 · BETTER GAMES</span><div class="ph"><i class="l" style="width:70%"></i><i style="width:45%"></i><i class="l" style="width:60%"></i><i style="width:50%"></i><i class="l" style="width:75%"></i><i style="width:40%"></i><i class="l" style="width:55%"></i><i style="width:48%"></i></div>
          <b>Your Top Songs playlist</b><small>Open "Your Top Songs ${esc(year)}" and screenshot the song list, scrolling as you go. Overlap each one by a row or two so no song gets cut in half (repeats are removed). Phone or computer both work.</small></div>
        <div class="step"><span class="n">03</span><div class="ph up">↑</div>
          <b>Add them all at once</b><small>Pick every screenshot together. You'll get to check and fix what was read before anything is saved.</small></div>
      </div>
      <div class="row">
        <label class="drop-zone"><b>Drop your screenshots here</b><small>or click to choose them · you can also paste with ${/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'}+V</small><input type="file" accept="image/*" multiple hidden></label>
      </div><div class="row" style="margin-top:12px">
        <button class="btn" data-manual>Type my top 5 instead</button>
      </div>
      <p class="err">${esc(err)}</p>`;
    body.querySelector('input[type=file]').onchange = e => e.target.files.length && run([...e.target.files]);
    body.querySelector('[data-manual]').onclick = () => review({ artists: [], songs: [], minutes: null, genre: '', foundCard: false, pages: 0 }, true);
  }

  // ---- step 2: read ----
  async function run(files) {
    reading = true;
    body.innerHTML = `<div class="k">Reading</div><h2>Reading your screenshots…</h2><p class="st">Loading the text reader (first time takes a few seconds)…</p><div class="bar"><i></i></div>`;
    const st = body.querySelector('.st'), bar = body.querySelector('.bar i');
    try {
      const res = await scanScreenshots(files, (i, n) => {
        if (i < n) st.textContent = `Reading screenshot ${i + 1} of ${n}…`;
        bar.style.width = `${Math.round((i / n) * 70)}%`;
      });
      reading = false;
      if (!res.foundCard && !res.songs.length) return intro("Couldn't find Wrapped text in those images. Try the summary card screenshot, or type your top 5 instead.");
      st.textContent = 'Checking artist names…'; bar.style.width = '75%';
      await review(res, false, p => { bar.style.width = `${75 + Math.round(p * 25)}%`; });
    } catch (e) {
      reading = false;
      intro(e.message || 'Something went wrong reading those screenshots.');
    }
  }

  // ---- step 3: review & fix ----
  async function review(res, manual, onProgress = () => {}) {
    // resolve every artist we read
    const pieces = new Set(res.artists);
    for (const s of res.songs) splitArtists(s.artist).forEach(a => pieces.add(a));
    const checked = new Map();
    const list = [...pieces];
    let done = 0;
    await Promise.all(list.map(async raw => { checked.set(raw, await checkArtist(raw)); onProgress(++done / Math.max(1, list.length)); }));

    const top5 = Array.from({ length: 5 }, (_, i) => {
      const raw = res.artists[i] || '';
      const c = raw ? checked.get(raw) : null;
      return { name: c?.ok ? c.name : raw, picture: c?.picture || null, ok: !raw || !!c?.ok };
    });
    // songs: map artist strings through the checks; a cut-off trailing name with no match is dropped
    const fixes = new Map(); // read name → corrected name ('' = remove)
    const songs = res.songs.map(s => ({ name: s.name, rawArtists: splitArtists(s.artist) }));
    const songArtist = s => s.rawArtists.map((raw, j) => {
      if (fixes.has(raw)) return fixes.get(raw);
      const c = checked.get(raw);
      if (c?.ok) return c.name;
      return j > 0 ? '' : raw;
    }).filter(Boolean).join(', ');
    const flagged = () => [...new Set(songs.flatMap(s => s.rawArtists.filter((raw, j) => j === 0 && !fixes.has(raw) && !checked.get(raw)?.ok)))];
    const uniqueSongArtists = () => {
      const m = new Map();
      for (const s of songs) for (const a of splitArtists(songArtist(s))) m.set(a, (m.get(a) || 0) + 1);
      return [...m.entries()].sort((a, b) => b[1] - a[1]);
    };
    const picOf = n => { for (const c of checked.values()) if (c?.ok && c.name === n) return c.picture; return null; };

    let openSongs = false;
    function paint(err = '') {
      const fl = flagged();
      body.innerHTML = `
        <div class="k">Check it over</div>
        <h2>${manual ? 'Your top 5.' : 'Here’s what we read.'}</h2>
        <p>${manual ? 'Type your top 5 artists from Wrapped. Add your Top Songs screenshots any time later for better games.' : 'Fix anything that looks off. Names in red didn’t match a real artist.'}</p>
        ${!manual && !res.foundCard ? `<div class="warn">No summary card found, so type your top 5 artists below.</div>` : ''}
        <label class="f">Top 5 artists</label>
        <div class="t5">${top5.map((a, i) => `<div class="a"><span>0${i + 1}</span>${a.picture ? `<img class="sc-av" src="${esc(a.picture)}" alt="">` : '<span class="sc-av"></span>'}<input type="text" data-t5="${i}" value="${esc(a.name)}" placeholder="Artist" class="${a.ok ? '' : 'flag'}"></div>`).join('')}</div>
        <div class="g2">
          <div><label class="f">Minutes listened</label><input type="number" data-min value="${res.minutes ?? ''}" placeholder="e.g. 42000"></div>
          <div><label class="f">Top genre</label><input type="text" data-genre value="${esc(res.genre || '')}" placeholder="optional"></div>
        </div>
        ${true ? `
        <label class="f">Top songs · ${songs.length}${manual ? '' : ' read'}${fl.length ? ` · <span style="color:#ff8a7a">${fl.length} to check</span>` : ''}</label>
        ${fl.length ? `<p style="margin:0 0 4px;font-size:12px">Tap a red name to fix it (or clear it to drop those songs' artist).</p><div class="sc-chips">${fl.map(raw => `<button class="sc-chip flag" data-fix="${esc(raw)}"><span class="dot"></span>${esc(raw)}</button>`).join('')}</div>` : ''}
        ${songs.length ? '' : '<p style="margin:0;font-size:12px">Optional: add songs from your Top Songs playlist for better games.</p>'}
        <div class="sc-chips" style="margin-top:10px">${uniqueSongArtists().slice(0, 40).map(([n, c]) => `<span class="sc-chip">${picOf(n) ? `<img src="${esc(picOf(n))}" alt="">` : '<span class="dot"></span>'}${esc(n)} <small style="opacity:.5">${c}</small></span>`).join('')}</div>
        <details${openSongs || !songs.length ? ' open' : ''}><summary>${songs.length ? `See all ${songs.length} songs · add one` : 'Add a song'}</summary><div class="songs">${songs.map((s, i) => `<div class="s"><span>${i + 1}</span><input type="text" data-sn="${i}" value="${esc(s.name)}"><input type="text" data-sa="${i}" value="${esc(songArtist(s))}"><button data-del="${i}" aria-label="Remove">✕</button></div>`).join('')}</div>
          <div class="s add"><input type="number" data-ap min="1" max="${songs.length + 1}" placeholder="#${songs.length + 1}" aria-label="Position"><input type="text" data-an placeholder="Song" aria-label="Song"><input type="text" data-aa placeholder="Artist" aria-label="Artist"><button class="btn" data-add>Add</button></div></details>` : ''}
        <div class="row" style="margin-top:22px"><button class="btn solid" data-save>Save my Wrapped</button><button class="btn" data-again>Start over</button></div>
        <p class="err">${esc(err)}</p>`;

      body.querySelectorAll('[data-t5]').forEach(inp => inp.onchange = async () => {
        const i = +inp.dataset.t5, v = inp.value.trim();
        top5[i] = { name: v, picture: null, ok: true };
        if (v) { const c = await checkArtist(v); if (c?.ok) top5[i] = { name: c.name, picture: c.picture, ok: true }; else top5[i].ok = false; }
        keepFields(); paint();
      });
      body.querySelectorAll('[data-fix]').forEach(b => b.onclick = () => {
        const raw = b.dataset.fix;
        b.outerHTML = `<span class="sc-chip flag"><input type="text" value="${esc(raw)}" data-fixin="${esc(raw)}"><button class="btn" style="padding:4px 8px" data-ok>OK</button></span>`;
        const inp = body.querySelector('[data-fixin]');
        inp.focus(); inp.select();
        const apply = async () => {
          const v = inp.value.trim();
          if (!v) fixes.set(raw, '');
          else { const c = await checkArtist(v); fixes.set(raw, c?.ok ? c.name : v); if (c?.ok) checked.set(v, c); }
          keepFields(); paint();
        };
        inp.nextElementSibling.onclick = apply;
        inp.onkeydown = e => { if (e.key === 'Enter') apply(); };
      });
      body.querySelectorAll('[data-sn]').forEach(inp => inp.onchange = () => { songs[+inp.dataset.sn].name = inp.value.trim(); });
      body.querySelectorAll('[data-sa]').forEach(inp => inp.onchange = () => { const s = songs[+inp.dataset.sa]; s.rawArtists = splitArtists(inp.value); s.rawArtists.forEach(r => fixes.has(r) || checked.has(r) || checked.set(r, { name: r, ok: true })); });
      body.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { songs.splice(+b.dataset.del, 1); openSongs = true; keepFields(); paint(); });
      const addBtn = body.querySelector('[data-add]');
      if (addBtn) {
        const add = async () => {
          const nm = body.querySelector('[data-an]').value.trim(), ar = body.querySelector('[data-aa]').value.trim();
          const pos = Math.round(+body.querySelector('[data-ap]').value) || songs.length + 1;
          if (!nm || !ar) return body.querySelector(nm ? '[data-aa]' : '[data-an]').focus();
          addBtn.disabled = true;
          const pieces = await Promise.all(splitArtists(ar).map(async a => { const c = await checkArtist(a); const n = c?.ok ? c.name : a; checked.set(n, { name: n, picture: c?.picture || null, ok: true }); return n; }));
          songs.splice(Math.max(0, Math.min(songs.length, pos - 1)), 0, { name: nm, rawArtists: pieces });
          openSongs = true; keepFields(); paint();
          const box = body.querySelector('.songs'); box.scrollTop = Math.max(0, (pos - 3) * 38);
        };
        addBtn.onclick = add;
        body.querySelectorAll('.s.add input').forEach(i => i.onkeydown = e => { if (e.key === 'Enter') add(); });
      }
      body.querySelector('[data-again]').onclick = () => intro();
      body.querySelector('[data-save]').onclick = save;
    }
    function keepFields() {
      const m = body.querySelector('[data-min]'), g = body.querySelector('[data-genre]');
      if (m) res.minutes = m.value ? Math.max(0, Math.round(+m.value)) : null;
      if (g) res.genre = g.value.trim();
      body.querySelectorAll('[data-t5]').forEach(inp => { const i = +inp.dataset.t5; if (top5[i].name !== inp.value.trim()) top5[i] = { name: inp.value.trim(), picture: null, ok: true }; });
    }
    function save() {
      keepFields();
      const artists = top5.map(a => a.name).filter(Boolean);
      if (artists.length < 3) return paint('Add at least 3 of your top artists.');
      const card = {
        v: 1, kind: 'wrapped', name, year,
        totalMin: res.minutes || null, genre: (res.genre || '').slice(0, 40),
        topArtists: artists.slice(0, 5).map(n => ({ name: n })),
        topTracks: songs.map(s => ({ name: s.name, artist: songArtist(s) })).filter(s => s.name && s.artist).slice(0, 100),
      };
      close();
      onSave(card);
    }
    paint();
  }

  if (files && [...files].some(f => f.type.startsWith('image/'))) run([...files].filter(f => f.type.startsWith('image/')));
  else intro();
  return { close };
}

/**
 * Let people drop screenshots anywhere on a page: shows a full-screen "Drop to scan" hint,
 * then opens the scanner with those images. getOpts() returns openScan's options (name, onSave).
 */
export function enableDropToScan(getOpts) {
  let hint = null, depth = 0;
  const isFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  const show = on => {
    if (on && !hint) {
      hint = document.createElement('div');
      hint.style.cssText = 'position:fixed;inset:0;z-index:290;display:grid;place-items:center;background:rgba(6,5,10,.78);backdrop-filter:blur(6px);pointer-events:none;font:700 clamp(22px,4vw,40px) Inter,system-ui,sans-serif;color:#c6ff3d;letter-spacing:-.02em;border:2px dashed rgba(198,255,61,.6);';
      hint.textContent = 'Drop your Wrapped screenshots to scan them';
      document.body.appendChild(hint);
    } else if (!on && hint) { hint.remove(); hint = null; }
  };
  addEventListener('dragenter', e => { if (!isFiles(e) || document.querySelector('.scan-back')) return; depth++; show(true); });
  addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; show(false); } });
  addEventListener('dragover', e => { if (isFiles(e) && !document.querySelector('.scan-back')) e.preventDefault(); });
  addEventListener('drop', e => {
    depth = 0; show(false);
    if (document.querySelector('.scan-back') || e.defaultPrevented) return;
    const imgs = [...(e.dataTransfer?.files || [])].filter(f => f.type.startsWith('image/'));
    if (!imgs.length) return;
    e.preventDefault();
    openScan({ ...getOpts(), files: imgs });
  });
}
