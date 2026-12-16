// Reads a Spotify data export (zip or JSON files) into a flat list of plays.
// A play is { t: epoch ms, ms: ms played, artist, track, skip: boolean }.

export async function readFiles(fileList) {
  const texts = [];
  for (const file of fileList) {
    const name = file.name.toLowerCase();
    if (name.endsWith('.zip')) {
      for (const entry of await unzipJson(await file.arrayBuffer())) texts.push(entry);
    } else if (name.endsWith('.json')) {
      texts.push({ name: file.name, text: await file.text() });
    }
  }
  const relevant = texts.filter(f => isHistoryFile(f.name));
  if (!relevant.length) {
    throw new Error("Couldn't find any streaming history in that upload. Look for files named Streaming_History_Audio_… or StreamingHistory_music_…");
  }

  const extended = [], basic = [];
  for (const f of relevant) {
    let arr;
    try { arr = JSON.parse(f.text); } catch { continue; }
    if (!Array.isArray(arr)) continue;
    if (arr.length && arr[0].ts !== undefined) extended.push(...arr); else basic.push(...arr);
  }
  // Extended history covers everything the basic export has, so prefer it when both are present.
  const plays = extended.length ? fromExtended(extended) : fromBasic(basic);
  if (!plays.length) throw new Error('The files loaded, but they contain no music plays.');
  return dedupe(plays);
}

function isHistoryFile(name) {
  const base = name.split('/').pop();
  if (!base.toLowerCase().endsWith('.json')) return false;
  if (/video/i.test(base)) return false;
  return /^Streaming_History_Audio/i.test(base) || /^StreamingHistory_music/i.test(base) || /^StreamingHistory\d/i.test(base) || /^endsong/i.test(base);
}

function fromExtended(rows) {
  const out = [];
  for (const r of rows) {
    const artist = r.master_metadata_album_artist_name, track = r.master_metadata_track_name;
    if (!artist || !track) continue; // podcasts, audiobooks, local gaps
    const t = Date.parse(r.ts);
    if (!Number.isFinite(t)) continue;
    const ms = r.ms_played || 0;
    out.push({ t, ms, artist, track, skip: r.skipped === true || r.reason_end === 'fwdbtn' });
  }
  return out;
}

function fromBasic(rows) {
  const out = [];
  for (const r of rows) {
    if (!r.artistName || !r.trackName || r.artistName === 'Unknown Artist') continue;
    // endTime looks like "2024-03-01 21:14" in UTC
    const t = Date.parse(String(r.endTime).replace(' ', 'T') + ':00Z');
    if (!Number.isFinite(t)) continue;
    const ms = r.msPlayed || 0;
    out.push({ t: t - ms, ms, artist: r.artistName, track: r.trackName, skip: ms < 30000 });
  }
  return out;
}

function dedupe(plays) {
  const seen = new Set(), out = [];
  for (const p of plays) {
    const k = p.t + '|' + p.track;
    if (seen.has(k)) continue;
    seen.add(k); out.push(p);
  }
  return out.sort((a, b) => a.t - b.t);
}

// Minimal zip reader: walks the central directory and inflates JSON entries
// with the browser's built-in DecompressionStream.
async function unzipJson(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("That file doesn't look like a valid .zip.");
  const count = dv.getUint16(eocd + 10, true);
  let off = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const out = [];
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(off, true) !== 0x02014b50) break;
    const method = dv.getUint16(off + 10, true);
    const csize = dv.getUint32(off + 20, true);
    const nameLen = dv.getUint16(off + 28, true), extraLen = dv.getUint16(off + 30, true), commLen = dv.getUint16(off + 32, true);
    const local = dv.getUint32(off + 42, true);
    const name = dec.decode(u8.subarray(off + 46, off + 46 + nameLen));
    off += 46 + nameLen + extraLen + commLen;
    if (!isHistoryFile(name)) continue;
    const lnl = dv.getUint16(local + 26, true), lel = dv.getUint16(local + 28, true);
    const start = local + 30 + lnl + lel;
    const data = u8.subarray(start, start + csize);
    let text;
    if (method === 0) text = dec.decode(data);
    else if (method === 8) {
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      text = await new Response(stream).text();
    } else continue;
    out.push({ name, text });
  }
  return out;
}
