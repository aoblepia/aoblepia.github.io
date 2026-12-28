// Reading files (lb.py JSON, Letterboxd export ZIP or CSV) and joining film metadata. No DOM here.

export const norm = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function splitName(name) {
  const m = /^(.*?)\s*\((\d{4})\)\s*$/.exec(name || '');
  return m ? { title: m[1], year: +m[2] } : { title: String(name || ''), year: null };
}
const cleanRating = r => { const v = Math.round(parseFloat(r) * 2) / 2; return v >= .5 && v <= 5 ? v : null; };
const safeUrl = u => /^https:\/\/(boxd\.it|letterboxd\.com)\//.test(u || '') ? u : null;

function blankUser(name, fetched, source) { return { id: name.toLowerCase(), name: name.toLowerCase(), fetched, source, films: new Map() }; }
function film(user, title, year, slug) {
  let key = norm(title) + '|' + (year || '');
  const have = user.films.get(key);
  if (have && slug && have.slug && have.slug !== slug) key += '|' + slug; // two films with one title and year
  let f = user.films.get(key);
  if (!f) user.films.set(key, f = { key, title, year, slug: slug || null, url: null, rating: null, liked: false, dates: [], rewatch: 0, reviewed: false });
  return f;
}

export function fromJSON(doc) {
  const list = doc && doc.users ? Object.values(doc.users) : doc && doc.ratings ? [doc] : [];
  const out = [];
  for (const u of list) {
    if (!u || typeof u.username !== 'string' || !Array.isArray(u.ratings)) continue;
    const user = blankUser(u.username, String(u.fetched || '').slice(0, 10), 'JSON');
    for (const r of u.ratings) {
      if (!r || !(r.name || r.slug)) continue;
      const { title, year } = splitName(r.name || r.slug);
      const f = film(user, title, year, r.slug && String(r.slug));
      f.rating = cleanRating(r.rating); f.liked = !!r.liked;
    }
    if (user.films.size) out.push(user);
  }
  return out;
}

export function parseCSV(text) {
  const rows = []; let row = [], cell = '', q = false;
  text = text.replace(/^\ufeff/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const head = rows.shift() || [];
  return rows.filter(r => r.length > 1).map(r => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ''])));
}

// files: { 'ratings.csv': text, 'diary.csv': text, ... } as named in the Letterboxd export.
export function fromExport(files, fallbackName) {
  const prof = files['profile.csv'] ? parseCSV(files['profile.csv'])[0] : null;
  const user = blankUser((prof && prof.Username) || fallbackName, new Date().toISOString().slice(0, 10), 'export');
  const each = (name, fn) => { if (files[name]) for (const r of parseCSV(files[name])) {
    if (!r.Name) continue;
    const f = film(user, r.Name, +r.Year || null); f.url = f.url || (name === 'diary.csv' || name === 'reviews.csv' ? null : safeUrl(r['Letterboxd URI'])); fn(f, r);
  } };
  each('watched.csv', () => {});
  each('ratings.csv', (f, r) => { f.rating = cleanRating(r.Rating); });
  each('likes/films.csv', f => { f.liked = true; });
  each('reviews.csv', f => { f.reviewed = true; });
  each('diary.csv', (f, r) => {
    const d = r['Watched Date'] || r.Date; if (/^\d{4}-\d\d-\d\d$/.test(d)) f.dates.push(d);
    if (/yes/i.test(r.Rewatch)) f.rewatch++;
    if (f.rating == null) f.rating = cleanRating(r.Rating);
  });
  return user.films.size ? [user] : [];
}

const WANT = ['profile.csv', 'watched.csv', 'ratings.csv', 'diary.csv', 'reviews.csv', 'likes/films.csv'];
export async function unzip(buf) {
  const v = new DataView(buf), u8 = new Uint8Array(buf), td = new TextDecoder(), out = {};
  let e = buf.byteLength - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('not a ZIP file');
  let p = v.getUint32(e + 16, true); const n = v.getUint16(e + 10, true);
  for (let i = 0; i < n; i++) {
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true),
      skip = v.getUint16(p + 30, true) + v.getUint16(p + 32, true), at = v.getUint32(p + 42, true),
      name = td.decode(u8.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + skip;
    // Some tools add one outer folder. "deleted/" and "orphaned/" copies must not match.
    const want = WANT.find(w => name === w || (name.endsWith('/' + w) && /^letterboxd-[^/]*\/$/.test(name.slice(0, -w.length))));
    if (!want) continue;
    const start = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), raw = u8.subarray(start, start + size);
    if (method === 0) out[want] = td.decode(raw);
    else if (method === 8) out[want] = await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    else throw new Error('unsupported ZIP compression');
  }
  return out;
}

// Reads one drop of files. CSV files dropped together become one person.
export async function readFiles(files) {
  const users = [], errors = [], csv = {};
  for (const f of files) {
    try {
      let got = [];
      if (/\.zip$/i.test(f.name)) got = fromExport(await unzip(await f.arrayBuffer()), (/^letterboxd-(.+?)-\d{4}-/.exec(f.name) || [])[1] || f.name.replace(/\.zip$/i, ''));
      else if (/\.csv$/i.test(f.name)) { const n = f.name.toLowerCase(); csv[n === 'films.csv' ? 'likes/films.csv' : n] = await f.text(); continue; }
      else got = fromJSON(JSON.parse(await f.text()));
      if (got.length) users.push(...got); else errors.push(`${f.name}: no films found`);
    } catch (e) { errors.push(`${f.name}: ${e instanceof SyntaxError ? 'not valid JSON' : e.message}`); }
  }
  if (Object.keys(csv).length) { const got = fromExport(csv, 'csv-import'); if (got.length) users.push(...got); else errors.push('CSV files: no films found'); }
  return { users, errors };
}

// ---- film metadata ----
const ALIAS = { 'se7en|1995': 'seven|1995' };
export function makeMeta(raw) {
  const map = new Map();
  for (const [title, year, g, d, c] of raw.films) map.set(norm(title) + '|' + year,
    { genres: g.map(i => raw.genres[i]), directors: d.map(i => raw.people[i]), cast: c.map(i => raw.people[i]) });
  const memo = new Map();
  return (title, year) => {
    if (!year) return null;
    const t = norm(title), k = t + '|' + year;
    if (memo.has(k)) return memo.get(k);
    const head = title.includes(':') ? norm(title.split(':')[0]) : null;
    const hit = map.get(ALIAS[k] || k) || map.get(t + '|' + (year + 1)) || map.get(t + '|' + (year - 1)) || (head && map.get(head + '|' + year)) || null;
    memo.set(k, hit); return hit;
  };
}
export function joinMeta(user, meta) { for (const f of user.films.values()) f.meta = meta(f.title, f.year); return user; }

// Invented people, so that the page works before a file is loaded. Same result each time.
export function demoUsers(raw) {
  let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const known = {}; for (const f of raw.films) for (const c of f[4]) known[c] = (known[c] || 0) + 1;
  const pool = raw.films.filter(f => f[1] >= 1960 && f[3].length && f[4].length > 4)
    .map(f => ({ f, w: f[4].reduce((a, c) => a + known[c], 0), q: rnd() })).sort((a, b) => b.w - a.w).slice(0, 900);
  const people = [['demo-ana', { Drama: .5, Horror: -.8 }, 3.4], ['demo-ben', { 'Science Fiction': .7, Action: .5, Romance: -.6 }, 3.7],
    ['demo-cam', { Horror: .9, Comedy: .3, Drama: -.3 }, 3.0], ['demo-dee', { Drama: .4, Comedy: .4, Action: -.7 }, 3.5]];
  return people.map(([name, likes, base]) => {
    const u = blankUser(name, '', 'demo');
    for (const { f, q } of pool) {
      if (rnd() > .42) continue;
      const x = film(u, f[0], f[1]), g = f[2].reduce((a, i) => a + (likes[raw.genres[i]] || 0), 0);
      x.rating = Math.min(5, Math.max(.5, Math.round((base + g + (q - .5) * 2.4 + (rnd() - .5) * 1.6) * 2) / 2)); x.liked = x.rating >= 4 && rnd() < .6;
      x.dates = [new Date(Date.UTC(2023, 0, 1) + Math.floor(rnd() * 1090) * 864e5).toISOString().slice(0, 10)];
    }
    return u;
  });
}
