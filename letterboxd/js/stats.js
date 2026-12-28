// Calculations only. A "row" is one film as one person saw it.
export const STARS = [.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
const sum = a => a.reduce((x, y) => x + y, 0);
export const mean = a => a.length ? sum(a) / a.length : null;
export const sd = a => { if (!a.length) return null; const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))); };
export const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
export const rated = rows => rows.filter(r => r.rating != null);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], DAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const uniq = a => [...new Set(a)];

// Group-by choices. get() gives zero or more labels for a film. order = fixed axis order.
export const DIMS = {
  genre: { label: 'Genre', get: f => f.meta?.genres || [] },
  director: { label: 'Director', get: f => f.meta?.directors || [] },
  actor: { label: 'Actor', get: f => f.meta?.cast || [] },
  decade: { label: 'Release decade', get: f => f.year ? [Math.floor(f.year / 10) * 10 + 's'] : [], order: 'text' },
  year: { label: 'Release year', get: f => f.year ? [String(f.year)] : [], order: 'text' },
  rating: { label: 'Star rating', get: f => f.rating != null ? [String(f.rating)] : [], order: STARS.map(String) },
  wyear: { label: 'Year watched', get: f => uniq(f.dates.map(d => d.slice(0, 4))), order: 'text' },
  wmonth: { label: 'Month watched', get: f => uniq(f.dates.map(d => MON[+d.slice(5, 7) - 1])), order: MON },
  wday: { label: 'Weekday watched', get: f => uniq(f.dates.map(d => DAY[(new Date(d + 'T00:00Z').getUTCDay() + 6) % 7])), order: DAY },
  age: { label: 'Film age when watched', get: f => f.year ? uniq(f.dates.map(d => { const a = d.slice(0, 4) - f.year; return a <= 1 ? 'New (0-1 y)' : a <= 5 ? '2-5 y' : a <= 20 ? '6-20 y' : a <= 50 ? '21-50 y' : 'Over 50 y'; })) : [], order: ['New (0-1 y)', '2-5 y', '6-20 y', '21-50 y', 'Over 50 y'] },
  words: { label: 'Words in title', get: f => { const n = f.title.trim().split(/\s+/).length; return [n >= 7 ? '7+' : String(n)]; }, order: ['1', '2', '3', '4', '5', '6', '7+'] },
  letter: { label: 'First letter', get: f => { const c = f.title.replace(/^(the|a|an)\s+/i, '').normalize('NFD')[0]?.toUpperCase(); return [/[A-Z]/.test(c) ? c : '#']; }, order: 'text' },
};
const pct = v => (v * 100).toFixed(0) + '%', n2 = v => v.toFixed(2), sgn = v => (v > 0 ? '+' : '') + v.toFixed(2);
// calc(rows, ctx): ctx = { all: every row of this person, others: key -> mean rating of the other people }
export const MEASURES = {
  count: { label: 'Films', fmt: String, calc: r => r.length },
  share: { label: 'Share of their films', fmt: v => (v * 100).toFixed(1) + '%', calc: (r, c) => r.length / c.all.length },
  mean: { label: 'Average rating', fmt: n2, max: 5, calc: r => mean(rated(r).map(x => x.rating)) },
  adj: { label: 'Adjusted average', fmt: n2, max: 5, help: 'Adds 5 films at the person’s own average, so that a small group cannot win on one film.',
    calc: (r, c) => { const x = rated(r), m = c.mean; return x.length ? (sum(x.map(y => y.rating)) + 5 * m) / (x.length + 5) : null; } },
  delta: { label: 'Difference from own average', fmt: sgn, signed: true, calc: (r, c) => { const x = rated(r); return x.length ? mean(x.map(y => y.rating)) - c.mean : null; } },
  gap: { label: 'Difference from the group', fmt: sgn, signed: true, help: 'Uses only films that another selected person also rated.',
    calc: (r, c) => mean(rated(r).filter(x => c.others.has(x.key)).map(x => x.rating - c.others.get(x.key))) },
  high: { label: 'Rated 4 or more', fmt: pct, max: 1, calc: r => { const x = rated(r); return x.length ? x.filter(y => y.rating >= 4).length / x.length : null; } },
  liked: { label: 'Liked', fmt: pct, max: 1, calc: r => r.filter(x => x.liked).length / r.length },
  sd: { label: 'Spread (std dev)', fmt: n2, calc: r => { const x = rated(r); return x.length > 1 ? sd(x.map(y => y.rating)) : null; } },
};

export function applyFilter(rows, f) {
  const p = (f.person || '').trim().toLowerCase();
  return rows.filter(r => (!f.from || (r.year && r.year >= f.from)) && (!f.to || (r.year && r.year <= f.to)) &&
    (!f.genre || r.meta?.genres.includes(f.genre)) && (!f.min || r.rating >= f.min) && (!f.max || (r.rating != null && r.rating <= f.max)) &&
    (!f.liked || r.liked) && (!p || [...(r.meta?.directors || []), ...(r.meta?.cast || [])].some(x => x.toLowerCase().includes(p))));
}
// people: [{ user, rows }]
export function contexts(people) {
  return people.map(p => {
    const acc = new Map();
    for (const o of people) if (o !== p) for (const r of rated(o.rows)) { const a = acc.get(r.key) || [0, 0]; a[0] += r.rating; a[1]++; acc.set(r.key, a); }
    return { all: p.rows, mean: mean(rated(p.rows).map(r => r.rating)) ?? 0, others: new Map([...acc].map(([k, a]) => [k, a[0] / a[1]])) };
  });
}
export function groupBy(rows, dim) { const m = new Map(); for (const r of rows) for (const g of DIMS[dim].get(r)) { if (!m.has(g)) m.set(g, []); m.get(g).push(r); } return m; }

export function pivot(people, dim, measure, { minFilms = 1, top = 20, sort = 'value' } = {}) {
  const ctx = contexts(people), M = MEASURES[measure], D = DIMS[dim], groups = people.map(p => groupBy(p.rows, dim));
  let out = [...new Set(groups.flatMap(g => [...g.keys()]))].map(label => {
    const cells = groups.map((g, i) => { const r = g.get(label) || []; return { n: r.length, rows: r, value: r.length >= minFilms && r.length ? M.calc(r, ctx[i]) : null }; });
    const vals = cells.map(c => c.value).filter(v => v != null);
    return { label, cells, score: vals.length ? mean(vals) : null, n: sum(cells.map(c => c.n)) };
  }).filter(g => g.score != null);
  const total = out.length, byAxis = (a, b) => Array.isArray(D.order) ? D.order.indexOf(a.label) - D.order.indexOf(b.label) : a.label.localeCompare(b.label);
  const by = { value: (a, b) => b.score - a.score || b.n - a.n, low: (a, b) => a.score - b.score || b.n - a.n, films: (a, b) => b.n - a.n, axis: byAxis,
    split: (a, b) => spread(b) - spread(a) }[sort];
  const spread = g => { const v = g.cells.map(c => c.value).filter(x => x != null); return v.length > 1 ? Math.max(...v) - Math.min(...v) : -1; };
  return { groups: out.sort(by).slice(0, top), total };
}

export function pair(a, b) {
  const m = new Map(rated(b).map(r => [r.key, r]));
  const P = rated(a).filter(r => m.has(r.key)).map(r => ({ key: r.key, film: r, a: r.rating, b: m.get(r.key).rating })), n = P.length;
  if (!n) return { P, n, r: null };
  const x = P.map(p => p.a), y = P.map(p => p.b), mx = mean(x), my = mean(y), den = Math.sqrt(sum(x.map(v => (v - mx) ** 2)) * sum(y.map(v => (v - my) ** 2)));
  return { P, n, r: n >= 3 && den ? sum(P.map(p => (p.a - mx) * (p.b - my))) / den : null, exact: P.filter(p => p.a === p.b).length / n,
    near: P.filter(p => Math.abs(p.a - p.b) <= .5).length / n, gap: mean(P.map(p => Math.abs(p.a - p.b))), ma: mx, mb: my };
}

// Predicted rating: own average plus the taste-weighted difference of each other person from their own average.
export function watchNext(people, i, minRating = 4) {
  const me = people[i], seen = new Set(me.user.films.keys()), my = mean(rated(me.rows).map(r => r.rating)) ?? 3, acc = new Map();
  people.forEach((o, j) => {
    if (j === i) return;
    const s = pair(me.rows, o.rows), w = Math.max(.05, (s.r ?? 0) * s.n / (s.n + 10)), om = mean(rated(o.rows).map(r => r.rating));
    for (const r of rated(o.rows)) if (!seen.has(r.key)) { const a = acc.get(r.key) || { film: r, num: 0, den: 0, by: [] }; a.num += w * (r.rating - om); a.den += w; a.by.push({ user: o.user, rating: r.rating }); acc.set(r.key, a); }
  });
  return [...acc.values()].filter(a => mean(a.by.map(b => b.rating)) >= minRating)
    .map(a => ({ film: a.film, by: a.by, score: Math.min(5, Math.max(.5, my + a.num / (a.den + .3))) }))
    .sort((a, b) => b.score - a.score || b.by.length - a.by.length || a.film.title.localeCompare(b.film.title));
}

export function filmTable(people) {
  const m = new Map();
  people.forEach((p, i) => { for (const r of p.rows) { let f = m.get(r.key); if (!f) m.set(r.key, f = { key: r.key, film: r, by: people.map(() => null) }); f.by[i] = r; if (!f.film.slug && r.slug) f.film = r; } });
  for (const f of m.values()) { const v = f.by.filter(r => r && r.rating != null).map(r => r.rating); f.seen = f.by.filter(Boolean).length; f.n = v.length; f.mean = mean(v); f.spread = v.length > 1 ? Math.max(...v) - Math.min(...v) : null; }
  return [...m.values()];
}

// Longest run of days in a row, and busiest day.
export function diary(rows) {
  const d = rows.flatMap(r => r.dates).sort(); if (!d.length) return null;
  const c = {}; d.forEach(x => c[x] = (c[x] || 0) + 1);
  const days = Object.keys(c).sort(); let best = 1, run = 1;
  for (let i = 1; i < days.length; i++) { run = Date.parse(days[i]) - Date.parse(days[i - 1]) === 864e5 ? run + 1 : 1; best = Math.max(best, run); }
  const busy = days.reduce((a, b) => c[b] > c[a] ? b : a);
  return { entries: d.length, streak: best, busy, busyN: c[busy], rewatches: sum(rows.map(r => r.rewatch)) };
}
