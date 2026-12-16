// Encodes a summary into a short URL-safe code (gzip + base64url) and back.

function b64u(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64u(str) {
  str = str.replace(/-/g, '+').replace(/_/g, '/');
  while (str.length % 4) str += '=';
  const bin = atob(str), u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}

export async function encode(obj) {
  const json = JSON.stringify(obj);
  if ('CompressionStream' in window) {
    const s = new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'));
    return 'g' + b64u(new Uint8Array(await new Response(s).arrayBuffer()));
  }
  return 'j' + b64u(new TextEncoder().encode(json));
}

export async function decode(input) {
  let code = String(input).trim();
  const i = code.indexOf('add=');
  if (i >= 0) code = code.slice(i + 4);
  code = code.split(/[&\s]/)[0];
  const kind = code[0], body = unb64u(code.slice(1));
  let json;
  if (kind === 'g') {
    const s = new Blob([body]).stream().pipeThrough(new DecompressionStream('gzip'));
    json = await new Response(s).text();
  } else if (kind === 'j') json = new TextDecoder().decode(body);
  else throw new Error('Unrecognized code');
  return validate(JSON.parse(json));
}

const str = (x, n = 120) => String(x ?? '').slice(0, n);
const num = x => (Number.isFinite(+x) ? +x : 0);
const arr = (x, n) => (Array.isArray(x) && x.length === n ? x.map(num) : null);

// Friends' codes are untrusted input: keep only known fields with sane types.
export function validate(o) {
  if (!o || o.v !== 1 || !Array.isArray(o.topArtists)) throw new Error('Not an Encore card');
  return {
    v: 1, kind: ['api', 'wrapped'].includes(o.kind) ? o.kind : 'export',
    genre: str(o.genre, 40),
    name: str(o.name, 24) || 'Friend', year: num(o.year) || new Date().getFullYear(),
    wrappedUrl: safeWrappedUrl(o.wrappedUrl),
    totalMin: o.totalMin != null ? num(o.totalMin) : null,
    plays: o.plays != null ? num(o.plays) : null,
    uniqueArtists: o.uniqueArtists != null ? num(o.uniqueArtists) : null,
    uniqueTracks: o.uniqueTracks != null ? num(o.uniqueTracks) : null,
    skipRate: o.skipRate != null ? num(o.skipRate) : null,
    streak: o.streak != null ? num(o.streak) : null,
    hours: arr(o.hours, 24), weekdays: arr(o.weekdays, 7), months: arr(o.months, 12), days: arr(o.days, 366), newArtists: arr(o.newArtists, 12),
    topArtists: o.topArtists.slice(0, 50).map(a => ({ name: str(a.name), min: a.min != null ? num(a.min) : undefined, plays: a.plays != null ? num(a.plays) : undefined, first: /^\d{4}-\d\d-\d\d$/.test(a.first) ? a.first : undefined, active: a.active != null ? num(a.active) : undefined, months: arr(a.months, 12) || undefined })),
    topTracks: (Array.isArray(o.topTracks) ? o.topTracks : []).slice(0, 100).map(t => ({ name: str(t.name), artist: str(t.artist, 200), plays: t.plays != null ? num(t.plays) : undefined, min: t.min != null ? num(t.min) : undefined, peakDay: t.peakDay != null ? num(t.peakDay) : -1, peakPlays: num(t.peakPlays) })),
    loyal: o.loyal ? { name: str(o.loyal.name), active: num(o.loyal.active) } : null,
    binge: o.binge ? { day: num(o.binge.day), min: num(o.binge.min) } : null,
  };
}

export function safeWrappedUrl(u) {
  try {
    const url = new URL(String(u || '').trim());
    if (url.protocol !== 'https:') return '';
    const h = url.hostname;
    if (h === 'spotify.com' || h.endsWith('.spotify.com') || h === 'spotify.link' || h.endsWith('.spotify.link')) return url.href;
  } catch { /* not a URL */ }
  return '';
}
