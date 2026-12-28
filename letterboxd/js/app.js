import { readFiles, makeMeta, joinMeta, demoUsers } from './data.js';
import * as S from './stats.js';
import { gameView, stopGame } from './game.js';

const $ = s => document.querySelector(s);
export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const star = r => '★'.repeat(Math.floor(r)) + (r % 1 ? '½' : '');
const pct = x => x == null ? '-' : (x * 100).toFixed(0) + '%', n2 = x => x == null ? '-' : x.toFixed(2);
const TABS = { overview: 'Overview', explore: 'Explore', compare: 'Compare', films: 'Films', game: 'Game' };
const MAX = 8;
const st = { users: new Map(), slots: Array(MAX).fill(null), tab: 'overview', f: {}, raw: null, meta: () => null,
  ex: { dim: 'genre', measure: 'mean', min: 5, top: 15, sort: 'value', open: null }, cmp: { a: null, b: null, cell: null, who: null, min: 4 },
  films: { q: '', preset: 'all', sort: 'mean', dir: -1, limit: 100 } };

// ---- saved people (this browser only) ----
const db = new Promise(ok => { try { const r = indexedDB.open('lblab', 1); r.onupgradeneeded = () => r.result.createObjectStore('users', { keyPath: 'id' }); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); } catch { ok(null); } });
const store = async (fn, mode = 'readwrite') => { const d = await db; if (!d) return null; return new Promise(ok => { const t = d.transaction('users', mode), r = fn(t.objectStore('users')); t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => ok(null); }); };
const save = u => store(s => s.put({ ...u, films: [...u.films.values()].map(({ meta, ...f }) => f) }));
function savePrefs() { try { localStorage.setItem('lblab', JSON.stringify({ slots: st.slots, tab: st.tab, ex: { ...st.ex, open: null } })); } catch { /* storage is off */ } }

// ---- selection ----
export const color = id => `var(--c${st.slots.indexOf(id)})`;
const selected = () => st.slots.filter(id => id && st.users.has(id)).map(id => st.users.get(id));
const people = () => selected().map(user => ({ user, rows: S.applyFilter([...user.films.values()], st.f) }));
function toggle(id, on) {
  const i = st.slots.indexOf(id);
  if (i >= 0) { if (!on) st.slots[i] = null; return true; }
  const free = st.slots.indexOf(null); if (free < 0) { say(`Select ${MAX} people or fewer.`); return false; }
  st.slots[free] = id; return true;
}
const say = t => { $('#status').textContent = t; };
function add(users) {
  for (const u of users) { joinMeta(u, st.meta); st.users.set(u.id, u); toggle(u.id, true); if (u.source !== 'demo') save(u); }
}
function dropDemo() { for (const u of [...st.users.values()]) if (u.source === 'demo') remove(u.id); }
function remove(id) { toggle(id, false); st.users.delete(id); store(s => s.delete(id)); }
async function load(files) {
  say('Reading files...');
  const { users, errors } = await readFiles([...files]);
  if (users.length) { dropDemo(); add(users); $('#load').open = false; }
  render(); say([users.length ? `Loaded ${users.map(u => `${u.name} (${u.films.size} films)`).join(', ')}.` : '', ...errors].filter(Boolean).join(' '));
}

// ---- small parts ----
const dot = u => `<span class="dot" style="background:${color(u.id)}"></span>`;
const legend = P => P.length < 2 ? '' : `<div class="legend">${P.map(p => `<span>${dot(p.user)}${esc(p.user.name)}</span>`).join('')}</div>`;
export const filmLink = f => { const u = f.slug ? `https://letterboxd.com/film/${encodeURIComponent(f.slug)}/` : f.url || `https://letterboxd.com/search/films/${encodeURIComponent(f.title)}/`; return `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(f.title)}</a>${f.year ? ` <span class="sub">${f.year}</span>` : ''}`; };
const opts = (o, v) => Object.entries(o).map(([k, l]) => `<option value="${esc(k)}"${String(v) === k ? ' selected' : ''}>${esc(l)}</option>`).join('');
const tipOf = (P, g, i, M) => `${P[i].user.name}, ${g.label}\n${M.label}: ${M.fmt(g.cells[i].value)}\n${g.cells[i].n} film${g.cells[i].n === 1 ? '' : 's'}`;

function columns(P, dim, measure, minFilms = 1) {
  const M = S.MEASURES[measure], { groups } = S.pivot(P, dim, measure, { sort: 'axis', top: 40, minFilms }), order = S.DIMS[dim].order;
  if (groups.length && Array.isArray(order)) groups.splice(0, groups.length, ...order.map(label => groups.find(g => g.label === label) || { label, cells: P.map(() => ({ value: null, n: 0 })) }));
  if (!groups.length) return '<p class="hint">No data for this chart.</p>';
  const top = M.max || Math.max(...groups.flatMap(g => g.cells.map(c => c.value ?? 0))) || 1;
  return `<div class="ymax">${M.fmt(top)}</div><div class="cols" role="img" aria-label="${esc(M.label)} by ${esc(S.DIMS[dim].label)}">${groups.map(g => `<div class="colg">${g.cells.map((c, i) => c.value == null ? '<i></i>' : `<i data-t="${esc(tipOf(P, g, i, M))}"><b style="height:${c.value / top * 100}%;background:${color(P[i].user.id)}"></b></i>`).join('')}</div>`).join('')}</div>
    <div class="xl">${groups.map(g => `<span>${esc(g.label)}</span>`).join('')}</div>`;
}
function bars(P, groups, M) {
  const top = M.max || Math.max(...groups.flatMap(g => g.cells.map(c => Math.abs(c.value ?? 0)))) || 1;
  return `<div class="bars">${groups.map(g => `<button type="button" class="barg" data-open="${esc(g.label)}" aria-expanded="${st.ex.open === g.label}"><span>${esc(g.label)}</span><span class="bl">${g.cells.map((c, i) => {
    if (c.value == null) return P.length > 1 ? `<span class="b"><span class="t${M.signed ? ' s' : ''}"></span><span>-</span></span>` : '';
    const w = Math.abs(c.value) / top * (M.signed ? 50 : 100), neg = M.signed && c.value < 0;
    return `<span class="b" data-t="${esc(tipOf(P, g, i, M))}"><span class="t${M.signed ? ' s' : ''}"><u class="${neg ? 'l' : ''}" style="${neg ? 'right:50%' : `left:${M.signed ? 50 : 0}%`};width:${w}%;background:${color(P[i].user.id)}"></u></span><span>${M.fmt(c.value)}</span></span>`;
  }).join('')}</span></button>`).join('')}</div>`;
}
const best = (p, dim, min, ctx) => { const { groups } = S.pivot([p], dim, 'adj', { minFilms: min, top: 1 }); return groups[0] ? `${groups[0].label} (${groups[0].cells[0].n})` : '-'; };

// ---- views ----
function overview(P) {
  const ctx = S.contexts(P), info = P.map((p, i) => {
    const r = S.rated(p.rows), v = r.map(x => x.rating), years = p.rows.map(x => x.year).filter(Boolean), cnt = S.STARS.map(s => v.filter(x => x === s).length),
      shared = r.filter(x => ctx[i].others.has(x.key));
    return { p, n: p.rows.length, r: r.length, mean: S.mean(v), median: S.median(v), mode: v.length ? S.STARS[cnt.indexOf(Math.max(...cnt))] : null, sd: S.sd(v), hi: v.length ? v.filter(x => x >= 4).length / v.length : null,
      lo: v.length ? v.filter(x => x <= 2).length / v.length : null, five: cnt[9], half: v.length ? v.filter(x => x % 1).length / v.length : null, liked: p.rows.length ? p.rows.filter(x => x.liked).length / p.rows.length : null,
      myear: S.median(years), old: years.length ? Math.min(...years) : null, shared: shared.length, gap: S.mean(shared.map(x => Math.abs(x.rating - ctx[i].others.get(x.key)))), bias: S.mean(shared.map(x => x.rating - ctx[i].others.get(x.key))), d: S.diary(p.rows),
      only: p.rows.filter(x => P.every(o => o === p || !o.user.films.has(x.key))).length };
  });
  const any = info.some(i => i.d), many = P.length > 1;
  const lines = [['Films', i => i.n], ['Rated films', i => i.r], ['Average rating', i => n2(i.mean)], ['Median rating', i => i.median ?? '-'], ['Most used rating', i => i.mode ? star(i.mode) : '-'], ['Spread (std dev)', i => n2(i.sd)],
    ['Rated 4 or more', i => pct(i.hi)], ['Rated 2 or less', i => pct(i.lo)], ['Five-star films', i => i.five], ['Half-star ratings', i => pct(i.half)], ['Liked', i => pct(i.liked)],
    ['Median release year', i => i.myear ? Math.round(i.myear) : '-'], ['Oldest film', i => i.old ?? '-'],
    ['Favourite genre', i => esc(best(i.p, 'genre', 5))], ['Favourite director', i => esc(best(i.p, 'director', 3))], ['Favourite actor', i => esc(best(i.p, 'actor', 4))], ['Favourite decade', i => esc(best(i.p, 'decade', 5))],
    ...(many ? [['Films that the others also rated', i => i.shared], ['Films that only they have', i => i.only], ['Average gap from the group', i => n2(i.gap)], ['Higher or lower than the group', i => i.bias == null ? '-' : (i.bias > 0 ? '+' : '') + n2(i.bias)]] : []),
    ...(any ? [['Diary entries', i => i.d?.entries ?? '-'], ['Rewatches', i => i.d?.rewatches ?? '-'], ['Longest daily streak', i => i.d ? i.d.streak + ' days' : '-'], ['Busiest day', i => i.d ? `${i.d.busy} (${i.d.busyN})` : '-']] : [])];
  const awards = [];
  if (many) {
    const pick = (k, dir) => info.filter(i => i[k] != null).sort((a, b) => dir * (a[k] - b[k]))[0], aw = (t, i, v) => i && awards.push([t, i.p.user.name, v(i)]);
    aw('Most generous', pick('mean', -1), i => n2(i.mean) + ' average'); aw('Harshest', pick('mean', 1), i => n2(i.mean) + ' average'); aw('Contrarian', pick('gap', -1), i => n2(i.gap) + ' stars from the group');
    aw('Uses the full scale', pick('sd', -1), i => n2(i.sd) + ' spread'); aw('Time traveller', pick('myear', 1), i => 'median year ' + Math.round(i.myear)); aw('Deep cuts', pick('only', -1), i => i.only + ' films no one else has');
    const prs = P.flatMap((a, i) => P.slice(i + 1).map(b => ({ a, b, s: S.pair(a.rows, b.rows) }))).filter(x => x.s.r != null && x.s.n >= 10).sort((x, y) => y.s.r - x.s.r);
    if (prs.length) { const t = prs[0]; awards.push(['Closest taste', `${t.a.user.name} + ${t.b.user.name}`, 'correlation ' + n2(t.s.r)]); if (prs.length > 1) { const l = prs.at(-1); awards.push(['Least alike', `${l.a.user.name} + ${l.b.user.name}`, 'correlation ' + n2(l.s.r)]); } }
  }
  return `${awards.length ? `<section class="panel"><h2>Awards</h2><div class="facts">${awards.map(([t, w, v]) => `<div><span>${t}</span><b>${esc(w)}</b><span>${esc(v)}</span></div>`).join('')}</div></section>` : ''}
    <section class="panel"><h2>How often each rating is used</h2>${legend(P)}${columns(P, 'rating', 'share')}</section>
    <section class="panel"><h2>Average rating by release decade</h2>${legend(P)}${columns(P, 'decade', 'mean', 3)}<p class="hint">Decades with 3 films or more.</p></section>
    ${any ? `<section class="panel"><h2>Films by month watched</h2>${legend(P)}${columns(P, 'wmonth', 'count')}</section>` : ''}
    <section class="panel"><h2>All numbers</h2><div class="scroll"><table><thead><tr><th></th>${P.map(p => `<th class="num">${dot(p.user)} ${esc(p.user.name)}</th>`).join('')}</tr></thead><tbody>${lines.map(([l, f]) => `<tr><td>${l}</td>${info.map(i => `<td class="num">${f(i)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <p class="hint">Favourites use the adjusted average: 5 films at the person’s own average are added to each group. The number of films is in parentheses.</p></section>`;
}

function explore(P) {
  const e = st.ex, M = S.MEASURES[e.measure], D = S.DIMS[e.dim];
  const { groups, total } = S.pivot(P, e.dim, e.measure, { minFilms: e.min, top: e.top, sort: e.sort }), open = groups.find(g => g.label === e.open);
  const PRE = [['Favourite directors', 'director', 'adj', 3, 'value'], ['Favourite actors', 'actor', 'adj', 4, 'value'], ['Genres you disagree on', 'genre', 'mean', 5, 'split'], ['Most watched actors', 'actor', 'count', 1, 'films'], ['Harsher or kinder than the group', 'genre', 'gap', 5, 'value'], ['Weekday habit', 'wday', 'share', 1, 'axis'], ['Old or new films', 'age', 'mean', 3, 'axis']];
  const none = ['wyear', 'wmonth', 'wday', 'age'].includes(e.dim) ? 'This view needs diary dates. Load a Letterboxd export ZIP file.' : e.measure === 'gap' && P.length < 2 ? 'Select two people or more for this measure.' : 'No group has this many films. Decrease the minimum.';
  return `<section class="panel"><h2>Build a chart</h2><div class="row" id="exc">
    <label>Show <select data-ex="measure">${opts(Object.fromEntries(Object.entries(S.MEASURES).map(([k, v]) => [k, v.label])), e.measure)}</select></label>
    <label>by <select data-ex="dim">${opts(Object.fromEntries(Object.entries(S.DIMS).map(([k, v]) => [k, v.label])), e.dim)}</select></label>
    <label>Order <select data-ex="sort">${opts({ value: 'Highest first', low: 'Lowest first', films: 'Most films', split: 'Largest disagreement', axis: 'Natural order' }, e.sort)}</select></label>
    <label>Min films <select data-ex="min">${opts({ 1: '1', 2: '2', 3: '3', 4: '4', 5: '5', 10: '10', 20: '20' }, e.min)}</select></label>
    <label>Rows <select data-ex="top">${opts({ 10: '10', 15: '15', 30: '30', 60: '60', 150: '150' }, e.top)}</select></label></div>
    <div class="row" style="margin-top:12px">${PRE.map((p, i) => `<button type="button" data-pre='${esc(JSON.stringify(p.slice(1)))}'>${p[0]}</button>`).join('')}</div></section>
    <section class="panel"><h2>${esc(M.label)} by ${esc(D.label.toLowerCase())}</h2>${M.help ? `<p class="hint">${M.help}</p>` : ''}${legend(P)}${groups.length ? bars(P, groups, M) : `<p>${none}</p>`}
    <p class="hint">${groups.length} of ${total} groups. Select a row to see its films.</p></section>
    ${open ? `<section class="panel" id="openg"><h2>${esc(open.label)}</h2><div class="grid2">${open.cells.map((c, i) => `<div><h3>${dot(P[i].user)} ${esc(P[i].user.name)}</h3><ol class="recs">${[...c.rows].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0)).slice(0, 25).map(r => `<li>${filmLink(r)} ${r.rating ? star(r.rating) : ''}</li>`).join('')}</ol>${c.n > 25 ? `<p class="hint">25 of ${c.n} films</p>` : ''}</div>`).join('')}</div></section>` : ''}`;
}

const mix = (c, t) => `color-mix(in srgb,${c} ${Math.round(t * 100)}%,var(--neutral))`;
function compare(P) {
  if (P.length < 2) return '<section class="panel"><p>Select two people or more to compare them.</p></section>';
  const c = st.cmp, ids = P.map(p => p.user.id);
  if (!ids.includes(c.a)) c.a = ids[0]; if (!ids.includes(c.b) || c.b === c.a) c.b = ids.find(i => i !== c.a); if (!ids.includes(c.who)) c.who = ids[0];
  const A = P[ids.indexOf(c.a)], B = P[ids.indexOf(c.b)], s = S.pair(A.rows, B.rows), names = Object.fromEntries(P.map(p => [p.user.id, p.user.name]));
  const cor = P.length > 2 ? `<section class="panel"><h2>Taste match for all people</h2><p class="hint">Correlation of ratings: 1 is the same order of preference, 0 is no relation, -1 is opposite. Select a cell to compare that pair.</p><div class="scroll"><table class="heat"><tr><th></th>${P.map(p => `<th>${esc(p.user.name)}</th>`).join('')}</tr>${P.map((a, i) => `<tr><th>${esc(a.user.name)}</th>${P.map((b, j) => { if (i === j) return '<td></td>'; const x = S.pair(a.rows, b.rows); return `<td style="background:${x.r == null ? 'none' : mix(x.r < 0 ? 'var(--neg)' : 'var(--pos)', Math.min(1, Math.abs(x.r)) * .6)}"><button type="button" data-pair="${esc(a.user.id)}|${esc(b.user.id)}" data-t="${esc(`${a.user.name} and ${b.user.name}\n${x.n} shared films`)}">${n2(x.r)}</button></td>`; }).join('')}</tr>`).join('')}</table></div></section>` : '';
  const cells = new Map(); s.P.forEach(p => { const k = p.a + '|' + p.b; cells.set(k, [...(cells.get(k) || []), p]); });
  const mx = Math.max(1, ...[...cells.values()].map(v => v.length)), list = c.cell && cells.get(c.cell) || [...s.P].sort((x, y) => Math.abs(y.a - y.b) - Math.abs(x.a - x.b)).slice(0, 12);
  const me = P[ids.indexOf(c.who)], rec = S.watchNext(P, ids.indexOf(c.who), c.min);
  return `${cor}<section class="panel"><h2>Two people</h2><div class="row"><select data-cmp="a" aria-label="First person">${opts(names, c.a)}</select> and <select data-cmp="b" aria-label="Second person">${opts(names, c.b)}</select></div>
    ${s.n ? `<div class="facts">${[['Taste match', s.r == null ? '-' : n2(s.r)], ['Shared films', s.n], ['Same rating', pct(s.exact)], ['Within half a star', pct(s.near)], ['Average gap', n2(s.gap)], [`${esc(A.user.name)} average`, n2(s.ma)], [`${esc(B.user.name)} average`, n2(s.mb)]].map(([l, v]) => `<div><span>${l}</span><b>${v}</b></div>`).join('')}</div>${s.n < 30 ? '<p class="hint">Few shared films: the taste match is not very reliable.</p>' : ''}
    <div class="grid2"><div class="scroll"><table class="heat" aria-label="Shared films by both ratings">${[...S.STARS].reverse().map(b => `<tr><th>${b}</th>${S.STARS.map(a => { const v = cells.get(a + '|' + b) || [], t = v.length ? .15 + .55 * Math.sqrt(v.length / mx) : 0; return `<td class="${a === b ? 'diag' : ''}" style="background:${v.length ? mix('var(--pos)', t) : 'var(--line2)'}">${v.length ? `<button type="button" data-cell="${a}|${b}" data-t="${esc(`${A.user.name} ${star(a)}, ${B.user.name} ${star(b)}\n${v.slice(0, 5).map(x => x.film.title).join('\n')}${v.length > 5 ? `\n+${v.length - 5} more` : ''}`)}">${v.length}</button>` : ''}</td>`; }).join('')}</tr>`).join('')}<tr><th></th>${S.STARS.map(a => `<th>${a}</th>`).join('')}</tr></table><p class="hint">Across: ${esc(A.user.name)}. Up: ${esc(B.user.name)}. Outlined cells show the same rating.</p></div>
    <div><h3>${c.cell && cells.get(c.cell) ? `${star(+c.cell.split('|')[0])} and ${star(+c.cell.split('|')[1])} <button type="button" data-cell="">Clear</button>` : 'Largest disagreements'}</h3><div class="scroll"><table><tr><th>Film</th><th class="num">${esc(A.user.name)}</th><th class="num">${esc(B.user.name)}</th></tr>${list.map(p => `<tr><td>${filmLink(p.film)}</td><td class="num">${star(p.a)}</td><td class="num">${star(p.b)}</td></tr>`).join('')}</table></div></div></div>` : '<p>These two people have no shared rated films with these filters.</p>'}</section>
    <section class="panel"><h2>Watch next</h2><div class="row"><label>For <select data-cmp="who">${opts(names, c.who)}</select></label><label>Others gave at least <select data-cmp="min">${opts({ 3: '3', 3.5: '3.5', 4: '4', 4.5: '4.5', 5: '5' }, c.min)}</select></label></div>
    <p class="hint">Films that ${esc(me.user.name)} does not have. The estimate gives more weight to people with similar taste.</p>
    <div class="scroll"><table><tr><th>Film</th><th class="num">Estimate</th><th>Rated by</th></tr>${rec.slice(0, 25).map(r => `<tr><td>${filmLink(r.film)}</td><td class="num">${r.score.toFixed(1)}</td><td>${r.by.map(b => `${esc(b.user.name)} ${star(b.rating)}`).join(', ')}</td></tr>`).join('')}</table></div>${rec.length ? `<p class="hint">${Math.min(25, rec.length)} of ${rec.length} films</p>` : '<p>No films match.</p>'}</section>`;
}

const PRESET = { all: ['All films', () => true], every: ['Rated by everyone', (f, n) => f.n === n], one: ['Only one person has it', f => f.seen === 1], loved: ['Rated 4 or more by all who rated it', f => f.n > 1 && f.by.every(r => !r || r.rating == null || r.rating >= 4)], split: ['Split by 2 stars or more', f => f.spread >= 2], unrated: ['Watched, not rated', f => f.n === 0] };
let filmRows = [];
function films(P) {
  const o = st.films, q = o.q.trim().toLowerCase(), val = { title: f => f.film.title.toLowerCase(), year: f => f.film.year, mean: f => f.mean, spread: f => f.spread };
  const get = val[o.sort] || (f => { const i = P.findIndex(p => 'u:' + p.user.id === o.sort); return i < 0 ? f.mean : f.by[i]?.rating ?? null; });
  filmRows = S.filmTable(P).filter(f => PRESET[o.preset][1](f, P.length) && (!q || f.film.title.toLowerCase().includes(q)))
    .sort((a, b) => { const x = get(a), y = get(b); if (x == null || y == null) return (x == null) - (y == null); return (x < y ? -1 : x > y ? 1 : 0) * o.dir || b.n - a.n || a.film.title.localeCompare(b.film.title); });
  const h = (k, l, num) => `<th class="${num ? 'num' : ''}" aria-sort="${o.sort === k ? (o.dir > 0 ? 'ascending' : 'descending') : 'none'}"><button type="button" data-sort="${esc(k)}">${l}${o.sort === k ? (o.dir > 0 ? ' ▲' : ' ▼') : ''}</button></th>`;
  return `<section class="panel"><div class="row"><input type="search" id="fq" placeholder="Find a film" aria-label="Find a film" value="${esc(o.q)}"><select id="fp" aria-label="Which films">${opts(Object.fromEntries(Object.entries(PRESET).map(([k, v]) => [k, v[0]])), o.preset)}</select><button type="button" id="csv">Download CSV</button></div>
    <div class="scroll" style="margin-top:12px"><table><thead><tr>${h('title', 'Film')}${h('year', 'Year', 1)}${P.map(p => h('u:' + p.user.id, esc(p.user.name), 1)).join('')}${P.length > 1 ? h('mean', 'Average', 1) + h('spread', 'Gap', 1) : ''}</tr></thead>
    <tbody>${filmRows.slice(0, o.limit).map(f => `<tr><td>${filmLink({ ...f.film, year: null })}</td><td class="num">${f.film.year ?? '-'}</td>${f.by.map(r => `<td class="num">${r ? (r.rating ? star(r.rating) : 'seen') + (r.liked ? ' ♥' : '') : '-'}</td>`).join('')}${P.length > 1 ? `<td class="num">${n2(f.mean)}</td><td class="num">${f.spread ?? '-'}</td>` : ''}</tr>`).join('')}</tbody></table></div>
    <p class="hint">${Math.min(o.limit, filmRows.length)} of ${filmRows.length} films</p>${filmRows.length > o.limit ? '<button type="button" id="more">Show 100 more</button>' : ''}</section>`;
}
function downloadCSV() {
  const P = selected(), q = v => { v = String(v ?? ''); if (/^[=+@\-\t]/.test(v) && isNaN(v)) v = "'" + v; return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const text = [['Film', 'Year', ...P.map(u => u.name), 'Average', 'Gap'], ...filmRows.map(f => [f.film.title, f.film.year, ...f.by.map(r => r?.rating), f.mean?.toFixed(2), f.spread])].map(r => r.map(q).join(',')).join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/csv' })); a.download = 'letterboxd-compare.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---- render ----
function renderChips() {
  $('#chips').innerHTML = [...st.users.values()].map(u => { const on = st.slots.includes(u.id); return `<span class="chipset"><button type="button" class="chip" data-u="${esc(u.id)}" aria-pressed="${on}"><span class="dot" style="${on ? `background:${color(u.id)}` : ''}"></span>${esc(u.name)} <span class="sub">${u.films.size}</span></button><button type="button" class="x" data-x="${esc(u.id)}" aria-label="Remove ${esc(u.name)}">×</button></span>`; }).join('');
}
function renderView() {
  stopGame();
  const P = people(), v = $('#view');
  $('#tabs').innerHTML = Object.entries(TABS).map(([k, l]) => `<button type="button" role="tab" aria-selected="${st.tab === k}" data-tab="${k}">${l}</button>`).join('');
  const all = P.flatMap(p => p.rows), hit = all.filter(r => r.meta).length, uniqN = new Set(all.map(r => r.key)).size;
  $('#filterNote').textContent = `${uniqN} different films. ${all.length ? pct(hit / all.length) : '0%'} have genre, director or cast data.`;
  if (!all.length) v.innerHTML = '<section class="panel"><p>No films match these filters.</p></section>';
  else if (st.tab === 'game') gameView(v, P);
  else v.innerHTML = { overview, explore, compare, films }[st.tab](P);
  savePrefs();
}
function render() {
  renderChips(); const has = selected().length > 0; $('#main').hidden = !has; if (!st.users.size) $('#load').open = true;
  if (!has) { stopGame(); savePrefs(); return; }
  const g = new Set(), n = new Map(); for (const u of selected()) for (const f of u.films.values()) if (f.meta) { f.meta.genres.forEach(x => g.add(x)); [...f.meta.directors, ...f.meta.cast].forEach(x => n.set(x, (n.get(x) || 0) + 1)); }
  $('[data-f=genre]').innerHTML = '<option value="">Any</option>' + [...g].sort().map(x => `<option${st.f.genre === x ? ' selected' : ''}>${esc(x)}</option>`).join('');
  if (st.f.genre && !g.has(st.f.genre)) st.f.genre = '';
  $('#names').innerHTML = [...n].sort((a, b) => b[1] - a[1]).slice(0, 400).map(([x]) => `<option value="${esc(x)}">`).join('');
  renderView();
}

// ---- events ----
$('#chips').onclick = e => { const x = e.target.closest('[data-x]'), u = e.target.closest('[data-u]'); if (x) remove(x.dataset.x); else if (u) toggle(u.dataset.u, !st.slots.includes(u.dataset.u)); else return; render(); };
$('#pick').onclick = () => $('#file').click(); $('#file').onchange = async e => { await load(e.target.files); e.target.value = ''; };
const dz = document.body; let depth = 0;
dz.addEventListener('dragover', e => e.preventDefault()); dz.addEventListener('dragenter', () => { depth++; $('#load').open = true; $('#drop').classList.add('over'); });
dz.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; $('#drop').classList.remove('over'); } }); dz.addEventListener('drop', e => { e.preventDefault(); depth = 0; $('#drop').classList.remove('over'); if (e.dataTransfer.files.length) load(e.dataTransfer.files); });
const demo = () => { if (!st.raw) return say('The film data did not load, so there is no demo.'); add(demoUsers(st.raw)); render(); say('These are invented people with invented ratings. Add your own files to replace them.'); };
$('#demo').onclick = demo; $('#forget').onclick = () => { if (confirm('Remove all people from this browser?')) { [...st.users.keys()].forEach(remove); render(); say('All people are removed.'); } };
const star0 = '<option value="">Any</option>' + S.STARS.map(s => `<option value="${s}">${s}</option>`).join(''); $('[data-f=min]').innerHTML = $('[data-f=max]').innerHTML = star0;
$('#filterBox').open = innerWidth > 700;
let timer; $('#filters').oninput = e => { const k = e.target.dataset.f; if (!k) return; st.f[k] = e.target.type === 'checkbox' ? e.target.checked : k === 'genre' || k === 'person' ? e.target.value : +e.target.value || 0; clearTimeout(timer); timer = setTimeout(renderView, 200); };
$('#reset').onclick = () => { st.f = {}; document.querySelectorAll('[data-f]').forEach(i => i.type === 'checkbox' ? i.checked = false : i.value = ''); renderView(); };
$('#tabs').onclick = e => { const b = e.target.closest('[data-tab]'); if (b) { st.tab = b.dataset.tab; renderView(); $(`[data-tab=${st.tab}]`).focus(); } };
$('#tabs').onkeydown = e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return; const k = Object.keys(TABS); st.tab = k[(k.indexOf(st.tab) + d + k.length) % k.length]; renderView(); $(`[data-tab=${st.tab}]`).focus(); };
$('#view').addEventListener('click', e => {
  const t = a => e.target.closest(`[data-${a}]`); let b;
  if (b = t('open')) { st.ex.open = st.ex.open === b.dataset.open ? null : b.dataset.open; renderView(); $('#openg')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
  else if (b = t('pre')) { const [dim, measure, min, sort] = JSON.parse(b.dataset.pre); Object.assign(st.ex, { dim, measure, min, sort, open: null }); renderView(); }
  else if (b = t('pair')) { [st.cmp.a, st.cmp.b] = b.dataset.pair.split('|'); st.cmp.cell = null; renderView(); }
  else if (b = t('cell')) { st.cmp.cell = b.dataset.cell || null; renderView(); }
  else if (b = t('sort')) { const o = st.films, k = b.dataset.sort; if (o.sort === k) o.dir *= -1; else { o.sort = k; o.dir = k === 'title' ? 1 : -1; } renderView(); }
  else if (e.target.id === 'more') { st.films.limit += 100; renderView(); } else if (e.target.id === 'csv') downloadCSV();
});
$('#view').addEventListener('change', e => {
  const d = e.target.dataset;
  if (d.ex) { st.ex[d.ex] = ['min', 'top'].includes(d.ex) ? +e.target.value : e.target.value; st.ex.open = null; if (d.ex === 'dim' && S.DIMS[e.target.value].order) st.ex.sort = 'axis'; else if (d.ex === 'dim' && st.ex.sort === 'axis') st.ex.sort = 'value'; renderView(); $(`[data-ex=${d.ex}]`).focus(); }
  else if (d.cmp) { const c = st.cmp; if (d.cmp === 'min') c.min = +e.target.value; else { const old = c[d.cmp]; c[d.cmp] = e.target.value; if (c.a === c.b) c[d.cmp === 'a' ? 'b' : 'a'] = old; } c.cell = null; renderView(); $(`[data-cmp=${d.cmp}]`).focus(); }
  else if (e.target.id === 'fp') { st.films.preset = e.target.value; st.films.limit = 100; renderView(); }
});
$('#view').addEventListener('input', e => { if (e.target.id !== 'fq') return; st.films.q = e.target.value; st.films.limit = 100; const at = e.target.selectionStart; renderView(); const n = $('#fq'); n.focus(); n.setSelectionRange(at, at); });
const tip = $('#tip');
document.addEventListener('pointermove', e => { const t = e.target.closest?.('[data-t]'); if (!t) { tip.style.display = 'none'; return; } tip.textContent = t.dataset.t; tip.style.display = 'block'; tip.style.left = Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, e.clientX + 12)) + 'px'; tip.style.top = Math.min(innerHeight - tip.offsetHeight - 8, e.clientY + 14) + 'px'; });
document.addEventListener('scroll', () => { tip.style.display = 'none'; }, true);

// ---- start ----
(async () => {
  say('Loading film data...');
  const [raw, saved] = await Promise.all([fetch('data/films.json').then(r => r.ok ? r.json() : null).catch(() => null), store(s => s.getAll(), 'readonly')]);
  st.raw = raw; if (raw) st.meta = makeMeta(raw);
  let pref = {}; try { pref = JSON.parse(localStorage.getItem('lblab')) || {}; } catch { /* first visit */ }
  for (const u of saved || []) st.users.set(u.id, joinMeta({ ...u, films: new Map(u.films.map(f => [f.key, f])) }, st.meta));
  if (TABS[pref.tab]) st.tab = pref.tab;
  if (pref.ex && S.DIMS[pref.ex.dim] && S.MEASURES[pref.ex.measure]) Object.assign(st.ex, pref.ex);
  if (st.users.size) { (pref.slots || []).slice(0, MAX).forEach((id, i) => { if (st.users.has(id)) st.slots[i] = id; }); if (!st.slots.some(Boolean)) [...st.users.keys()].slice(0, MAX).forEach(id => toggle(id, true)); render(); say(raw ? '' : 'The film data did not load. Genre, director and cast views are empty.'); }
  else demo();
})();
