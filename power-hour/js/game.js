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

// Start in the middle, but leave enough of the song to fill the round.
export function startPosition(durationMs, roundSec, fromMiddle) {
  if (!fromMiddle || !durationMs) return 0;
  const latest = durationMs - roundSec * 1000 - 2000;
  return Math.max(0, Math.floor(Math.min(durationMs / 2, latest)));
}

// Give each name an equal block of songs, in playlist order.
export function splitByOrder(count, names) {
  return Array.from({ length: count }, (_, i) => names[Math.floor((i * names.length) / count)]);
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
