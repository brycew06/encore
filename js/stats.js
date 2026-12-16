// Turns raw plays into a compact, shareable year summary.

export function yearsIn(plays) {
  const s = new Set();
  for (const p of plays) s.add(new Date(p.t).getFullYear());
  return [...s].sort((a, b) => b - a);
}

export function isoDay(t) {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function summarize(plays, year, meta = {}) {
  const first = new Map();
  for (const p of plays) {
    const f = first.get(p.artist);
    if (f === undefined || p.t < f) first.set(p.artist, p.t);
  }
  const y0 = new Date(year, 0, 1).getTime(), y1 = new Date(year + 1, 0, 1).getTime();
  const hours = Array(24).fill(0), weekdays = Array(7).fill(0), months = Array(12).fill(0), days = Array(366).fill(0);
  const A = new Map(), T = new Map();
  let ms = 0, plays30 = 0, skips = 0, entries = 0;

  for (const p of plays) {
    if (p.t < y0 || p.t >= y1) continue;
    const d = new Date(p.t), m = p.ms / 60000, mo = d.getMonth();
    entries++; if (p.skip) skips++;
    ms += p.ms;
    const counted = p.ms >= 30000;
    if (counted) plays30++;
    hours[d.getHours()] += m;
    weekdays[(d.getDay() + 6) % 7] += m;
    months[mo] += m;
    const di = Math.round((new Date(d.getFullYear(), mo, d.getDate()) - y0) / 864e5);
    days[di] += m;

    let a = A.get(p.artist);
    if (!a) { a = { name: p.artist, min: 0, plays: 0, months: Array(12).fill(0) }; A.set(p.artist, a); }
    a.min += m; a.months[mo] += m; if (counted) a.plays++;

    const k = p.artist + '\u0001' + p.track;
    let t = T.get(k);
    if (!t) { t = { name: p.track, artist: p.artist, min: 0, plays: 0, byDay: new Map() }; T.set(k, t); }
    t.min += m;
    if (counted) { t.plays++; t.byDay.set(di, (t.byDay.get(di) || 0) + 1); }
  }
  if (!entries) return null;

  const r = Math.round;
  const artists = [...A.values()].sort((a, b) => b.min - a.min);
  const topArtists = artists.slice(0, 50).map((a, i) => {
    const o = { name: a.name, min: r(a.min), plays: a.plays, first: isoDay(first.get(a.name)), active: a.months.filter(x => x > 0.5).length };
    if (i < 10) o.months = a.months.map(r);
    return o;
  });
  const topTracks = [...T.values()].sort((a, b) => b.plays - a.plays || b.min - a.min).slice(0, 50).map(t => {
    let peakDay = -1, peakPlays = 0;
    for (const [d, c] of t.byDay) if (c > peakPlays) { peakPlays = c; peakDay = d; }
    return { name: t.name, artist: t.artist, plays: t.plays, min: r(t.min), peakDay, peakPlays };
  });

  const newArtists = Array(12).fill(0);
  for (const t of first.values()) if (t >= y0 && t < y1) newArtists[new Date(t).getMonth()]++;

  let streak = 0, cur = 0;
  for (const v of days) { if (v > 0) { cur++; if (cur > streak) streak = cur; } else cur = 0; }

  let loyal = null;
  for (const a of topArtists) if (!loyal || a.active > loyal.active || (a.active === loyal.active && a.min > loyal.min)) loyal = a;

  let bingeDay = 0;
  days.forEach((v, i) => { if (v > days[bingeDay]) bingeDay = i; });

  return {
    v: 1, kind: 'export',
    name: meta.name || 'You', year, wrappedUrl: meta.wrappedUrl || '',
    totalMin: r(ms / 60000), plays: plays30,
    uniqueArtists: A.size, uniqueTracks: T.size,
    skipRate: Math.round((skips / entries) * 1000) / 1000,
    streak,
    hours: hours.map(r), weekdays: weekdays.map(r), months: months.map(r), days: days.map(r),
    newArtists,
    topArtists, topTracks,
    loyal: loyal ? { name: loyal.name, active: loyal.active } : null,
    binge: { day: bingeDay, min: r(days[bingeDay]) },
  };
}

// ---- Derived descriptions ----

export function persona(hours) {
  const sum = hours.reduce((a, b) => a + b, 0) || 1;
  const share = hs => hs.reduce((a, h) => a + hours[h], 0) / sum;
  const buckets = [
    { name: 'Night Owl', hs: [22, 23, 0, 1, 2, 3, 4], blurb: 'Most of your listening happens after the world goes quiet.' },
    { name: 'Early Riser', hs: [5, 6, 7, 8, 9], blurb: 'You soundtrack sunrises. Coffee and headphones, every day.' },
    { name: 'Nine-to-Five Streamer', hs: [10, 11, 12, 13, 14, 15, 16], blurb: 'Your music gets you through the workday, one focus playlist at a time.' },
    { name: 'Golden-Hour Listener', hs: [17, 18, 19, 20, 21], blurb: 'Your listening peaks in the evening: commutes, dinners and wind-downs.' },
  ];
  // weight per hour so bigger buckets don't win by default
  let best = buckets[0], bestScore = -1;
  for (const b of buckets) { const s = share(b.hs) / b.hs.length; if (s > bestScore) { bestScore = s; best = b; } }
  let peak = 0; hours.forEach((v, i) => { if (v > hours[peak]) peak = i; });
  return { ...best, peak, peakShare: hours[peak] / sum, nightShare: share([22, 23, 0, 1, 2, 3, 4]), morningShare: share([5, 6, 7, 8, 9]) };
}

export function dayToDate(year, di) { return new Date(year, 0, 1 + di); }
