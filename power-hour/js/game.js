// Pure game rules. No DOM and no Spotify here, so this file is easy to test.

export function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// One pass through the tracks, taking one song from each player in turn.
function evenPass(tracks, random) {
  const groups = new Map();
  for (const t of tracks) {
    const key = t.player || '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  }
  let piles = [...groups.values()].map(g => (random ? shuffle(g) : [...g]));
  const out = [];
  while (piles.length) {
    const order = random ? shuffle(piles) : piles;
    for (const pile of order) out.push(pile.shift());
    piles = piles.filter(p => p.length);
  }
  return out;
}

// rounds = 0 means "play every song once".
// If there are fewer songs than rounds, the list repeats in a new order.
export function buildQueue(tracks, { rounds = 60, random = true, even = false } = {}) {
  if (!tracks.length) return [];
  const pass = () => (even ? evenPass(tracks, random) : random ? shuffle(tracks) : [...tracks]);
  const want = rounds || tracks.length;
  const queue = [];
  while (queue.length < want) {
    const next = pass();
    // Do not play the same song two times in a row where two passes meet.
    if (random && next.length > 1 && queue.length && queue.at(-1).uri === next[0].uri) {
      next.push(next.shift());
    }
    queue.push(...next);
  }
  return queue.slice(0, want);
}

// Start at the time that is given, but leave enough of the song to fill the round.
export function startPosition(durationMs, roundSec, wantedSec) {
  const latest = durationMs - roundSec * 1000 - 2000;
  return Math.max(0, Math.floor(Math.min(wantedSec * 1000, latest)));
}

// Put each song on a person's list, and give it its place on that list.
// by 'blocks': the playlist is one list after another, `size` songs each.
//   With 100 songs each, song 105 is number 5 on the second list.
// by 'adder': one list for each person who added songs on Spotify.
// `position` is the real place in the playlist (from 0), so a missing song does not move the others.
export function makeLists(tracks, { by, size }) {
  const lists = new Map();
  const end = Math.max(0, ...tracks.map(t => t.position + 1));
  const placed = tracks.map(t => {
    const n = Math.floor(t.position / size);
    const key = by === 'blocks' ? `list${n + 1}` : t.addedBy || '';
    if (!lists.has(key)) {
      lists.set(key, by === 'blocks'
        ? { key, number: n + 1, from: n * size + 1, to: Math.min((n + 1) * size, end), songs: 0, length: Math.min(size, end - n * size) }
        : { key, songs: 0, length: 0 });
    }
    const list = lists.get(key);
    list.songs++;
    if (by !== 'blocks') list.length++;
    return { ...t, list: key, place: by === 'blocks' ? (t.position % size) + 1 : list.songs };
  });
  return { tracks: placed.map(t => ({ ...t, listLength: lists.get(t.list).length })), lists: [...lists.values()] };
}

export function formatTime(sec) {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// Counts real elapsed time, so a slow or sleeping timer cannot make a round longer.
export class RoundClock {
  constructor(now = () => performance.now()) {
    this.now = now;
    this.reset();
  }
  reset() { this.banked = 0; this.since = null; }
  start() { if (this.since === null) this.since = this.now(); }
  pause() { this.banked = this.elapsedMs; this.since = null; }
  get running() { return this.since !== null; }
  get elapsedMs() { return this.banked + (this.since === null ? 0 : this.now() - this.since); }
}
