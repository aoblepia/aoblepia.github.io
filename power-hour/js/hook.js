// Finds the best part of a song: the chorus, or the drop after it.
// Spotify does not give this data to new apps, so this uses timed lyrics from lrclib.net.
// Only the start times are kept. The lyrics are never shown or saved.

const WINDOW = 45; // seconds of the song that are compared
const LEAD = 5; // seconds before the chorus, so people hear it arrive

const plain = s => s.toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();
// "Song - Radio Edit" and "Song (feat. Someone)" become "Song".
export const cleanTitle = s => s.replace(/\s+-\s+.*$/, '').replace(/\s*[([](feat|ft|with)\b.*?[)\]]/i, '').trim() || s;

// Returns the start time in seconds, or null if the lyrics do not show a chorus.
export function findHook(lrc, title, duration) {
  const lines = (lrc || '').split('\n').flatMap(row => {
    const m = row.match(/^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)/);
    return m ? [{ at: m[1] * 60 + Number(m[2]), text: plain(m[3]) }] : [];
  }).sort((a, b) => a.at - b.at);
  const seen = {};
  for (const { text } of lines) if (text) seen[text] = (seen[text] || 0) + 1;
  const name = plain(cleanTitle(title));

  // Cut the song into parts, each with a value per second.
  const parts = [];
  lines.forEach(({ at, text }, i) => {
    const end = lines[i + 1]?.at ?? duration;
    const sung = text ? Math.min(end, at + 8) : at;
    const value = text ? Math.log2(Math.min(seen[text], 6)) + (name && text.includes(name) ? 0.7 : 0) : 0;
    if (text) parts.push({ from: at, to: sung, value });
    // A long break after a repeated line is usually the drop.
    const before = text || lines[i - 1]?.text;
    if (end - sung >= 7 && end < duration && seen[before] > 1) parts.push({ from: sung, to: Math.min(end, sung + 16), value: 1.8 });
  });
  if (!Object.values(seen).some(n => n > 1)) return null;

  let best = null;
  for (const { at, text } of lines) {
    if (!text || at + WINDOW > duration) continue;
    let score = 0;
    for (const p of parts) {
      const overlap = Math.min(p.to, at + WINDOW) - Math.max(p.from, at);
      // The first seconds count more, so the chorus comes early in the round.
      if (overlap > 0) score += overlap * p.value * (p.from - at < 15 ? 1.4 : 1);
    }
    if (at < duration * 0.12) score *= 0.7; // a first verse, not a chorus
    if (!best || score > best.score * 1.03) best = { at, score };
  }
  return best && Math.max(0, Math.round(best.at - LEAD));
}

// ---------- Lookup and saved times ----------

const read = key => { try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage is full or off */ } };
const found = read('ph_hooks'); // uri -> seconds, or -1 if there is no result
const marks = read('ph_marks'); // uri -> seconds that the user chose
const running = new Map();

export const getMark = song => marks[song.uri];
export function setMark(song, sec) {
  if (sec === null) delete marks[song.uri]; else marks[song.uri] = sec;
  write('ph_marks', marks);
}

let line = Promise.resolve(); // one request at a time, because the service limits fast requests
export function lookUp(song) {
  const known = () => (found[song.uri] < 0 ? null : found[song.uri]);
  if (song.uri in found) return Promise.resolve(known());
  if (!running.has(song.uri)) {
    line = line.then(() => search(song));
    running.set(song.uri, line);
    line.then(() => running.delete(song.uri));
  }
  return running.get(song.uri).then(known).then(v => v ?? null);
}

async function search(song) {
  const duration = Math.round(song.durationMs / 1000);
  const ask = async (path, fields) => {
    const res = await fetch(`https://lrclib.net/api/${path}?` + new URLSearchParams(fields), { signal: AbortSignal.timeout(8000) });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`lrclib ${res.status}`);
    return res.json();
  };
  try {
    let hit = await ask('get', { track_name: song.name, artist_name: song.mainArtist, duration });
    if (!hit?.syncedLyrics && !hit?.instrumental) {
      // Look for another copy with the same length, so that the times still agree.
      const list = await ask('search', { track_name: cleanTitle(song.name), artist_name: song.mainArtist });
      hit = (list || []).find(x => x.syncedLyrics && Math.abs(x.duration - duration) <= 3);
    }
    found[song.uri] = findHook(hit?.syncedLyrics, song.name, duration) ?? -1;
    write('ph_hooks', found);
  } catch { /* no network, or too many requests: try again in a later game */ }
}
