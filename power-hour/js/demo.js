// Demo mode: made-up songs and no sound. Open the page with ?demo to use it.
// It lets you check the design without a Spotify account.

const people = [['p1', 'Riley'], ['p2', 'Sam'], ['p3', 'Jo'], ['p4', 'Casey'], ['p5', null]];
const songs = [
  ['Last Call for Gravity', 'The Night Buses', 8], ['Paper Lanterns', 'Mira Coast', 330],
  ['Kitchen Floor Disco', 'Tall Order', 48], ['Seventeen Missed Calls', 'Neon Dentist', 285],
  ['Hold My Jacket', 'Dana & the Doors', 150], ['Slow Elevator', 'Club Vestibule', 205],
  ['Somebody Lost a Shoe', 'Parking Lot Choir', 25], ['Every Song Is About You (Even the One About the Boat)', 'Harbor Street', 230],
  ['Two Dollar Tambourine', 'Rosa Quick', 355], ['Afterparty at the Laundromat', 'Spin Cycle', 180],
  ['Good Knees', 'Uncle Tempo', 95], ['Wrong House, Great Party', 'The Uninvited', 310],
];

function cover(hue, i) {
  const shapes = [
    `<circle cx="300" cy="300" r="190" fill="hsl(${hue + 40} 90% 62%)"/><circle cx="300" cy="300" r="80" fill="hsl(${hue} 70% 22%)"/>`,
    `<path d="M0 600 600 0V600Z" fill="hsl(${hue + 30} 85% 60%)"/><circle cx="170" cy="170" r="90" fill="hsl(${hue + 60} 90% 75%)"/>`,
    [0, 1, 2, 3, 4].map(n => `<rect x="${60 + n * 100}" y="${120 + ((n * 97) % 220)}" width="64" height="420" rx="32" fill="hsl(${hue + n * 14} 85% ${48 + n * 7}%)"/>`).join(''),
  ][i % 3];
  return 'data:image/svg+xml,' + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="600" height="600" fill="hsl(${hue} 72% 38%)"/>${shapes}</svg>`);
}

const tracks = songs.map(([name, artist, hue], i) => {
  const art = cover(hue, i);
  return { position: i, uri: `demo:${i}`, name, artist, art, thumb: art, durationMs: 200000, addedBy: people[i % people.length][0] };
});
// Sample data for top 100 lists: 430 songs, so the fifth list is short.
const A = ['Midnight', 'Plastic', 'Golden', 'Borrowed', 'Electric', 'Lonely', 'Summer', 'Broken', 'Velvet', 'Second-hand'];
const B = ['Highway', 'Telephone', 'Parade', 'Sweater', 'Weather', 'Kingdom', 'Balcony', 'Radio', 'Motel', 'Orchard'];
const top100s = Array.from({ length: 430 }, (_, i) => ({
  ...tracks[(i * 7) % tracks.length],
  uri: `demo:top${i}`, position: i, addedBy: 'p1',
  name: `${A[i % 10]} ${B[Math.floor(i / 10) % 10]}${i >= 100 ? ` ${Math.floor(i / 100) + 1}` : ''}`,
}));
const lists = [['Everyone\'s top 100', 430, 6], ['Friday night', 12, 0], ['Road trip, everyone adds five', 12, 3], ['Kitchen classics', 12, 8], ['New year warm-up', 12, 5]]
  .map(([name, count, i]) => ({ id: `demo${i}`, name, count, owner: 'Demo', image: tracks[i].art }));

export const isDemo = new URLSearchParams(location.search).has('demo') || document.documentElement.hasAttribute('data-demo');

export const demoSpotify = {
  getMe: async () => ({ id: 'p1', name: 'Demo player', image: '' }),
  getPlaylists: async () => lists,
  getPlaylist: async () => lists[0],
  getTracks: async id => (id === 'demo6' ? top100s : tracks).map(t => ({ ...t })),
  getUserName: async id => people.find(p => p[0] === id)?.[1] ?? null,
};

export const demoPlayer = () => ({
  load() {}, unlock() {}, setVolume() {}, disconnect() {},
  play: async () => true, pause: async () => {}, resume: async () => {},
  devices: async () => [{ id: 'browser', name: 'This browser (demo, no sound)' }],
  target: 'browser', setTarget: async () => {},
});
