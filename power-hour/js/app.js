// Screens, setup and the game loop.
import * as spotify from './spotify.js';
import { createPlayer } from './player.js';
import { buildQueue, startPosition, makeLists, formatTime, RoundClock } from './game.js';
import { lookUp, getMark, setMark } from './hook.js';
import { artColor, unlockAudio, coin, flash, keepAwake } from './effects.js';
import { isDemo, demoSpotify, demoPlayer } from './demo.js';

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const source = isDemo ? demoSpotify : spotify;
const store = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } },
};

function toast(message, ms = 4500) {
  $('toast').textContent = message;
  $('toast').classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => $('toast').classList.remove('show'), ms);
}

function fail(e) {
  console.error(e);
  toast(e.message, 7000);
  if (e instanceof spotify.SignedOutError) { stopGame(); showSignedOut(); show('welcome'); }
}

// ==================== Settings ====================

const settingsKey = isDemo ? 'ph_demo_settings' : 'ph_settings';
const settings = {
  mode: 'social', rounds: 60, roundSec: 60, revealSec: 45, random: true, even: false,
  startAt: 'middle', bestPart: false, showPlace: true, coin: true, flash: true, volume: 80, message: '',
  ...(isDemo && { roundSec: 20, revealSec: 10 }),
  ...store.get(settingsKey, {}),
};
if (settings.middle === false) settings.startAt = 'start'; // from an older version
delete settings.middle;

// The same setting can show in two places, so every change updates all of them.
function syncSettings() {
  settings.revealSec = Math.min(settings.revealSec, settings.roundSec - 5);
  for (const input of document.querySelectorAll('[data-set]')) {
    const key = input.dataset.set;
    if (key === 'revealSec') input.max = settings.roundSec - 5;
    if (input.type === 'checkbox') input.checked = settings[key];
    else input.value = settings[key];
  }
  for (const out of document.querySelectorAll('[data-out]')) {
    const v = settings[out.dataset.out];
    out.textContent = out.dataset.out === 'volume' ? `${v}%` : formatTime(v);
  }
  for (const r of document.getElementsByName('mode')) r.checked = r.value === settings.mode;
  document.body.classList.toggle('normal', settings.mode === 'normal');
  const rounds = settings.rounds || tracks.length;
  const minutes = Math.round((rounds * settings.roundSec) / 60);
  $('total').textContent = `${rounds} rounds, about ${minutes} minute${minutes === 1 ? '' : 's'}.`
    + (settings.rounds > tracks.length ? ' Some songs will play more than once.' : '');
  store.set(settingsKey, settings);
}

document.addEventListener('input', e => {
  const key = e.target.dataset.set;
  if (key) {
    settings[key] = e.target.type === 'checkbox' ? e.target.checked
      : ['message', 'startAt'].includes(key) ? e.target.value : Number(e.target.value);
    if (key === 'volume') player.setVolume(settings.volume / 100);
  } else if (e.target.name === 'mode') settings.mode = e.target.value;
  else return;
  syncSettings();
  if (game.on) draw();
});

// ==================== Screens ====================

let current = 'welcome';
function show(id, { push = true } = {}) {
  for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id;
  if (push && id !== current) history.pushState({ screen: id }, '');
  current = id;
  document.querySelector('meta[name=theme-color]').content = '#ffc61a';
  scrollTo(0, 0);
}

addEventListener('popstate', e => {
  let id = e.state?.screen || 'welcome';
  if ($('settings').open) $('settings').close();
  if (game.on) stopGame();
  if (id === 'game' || id === 'done') id = tracks.length ? 'setup' : 'welcome'; // no old games
  if (id === 'setup' && !tracks.length) id = 'playlists';
  if (id !== 'welcome' && !signedIn) id = 'welcome';
  show(id, { push: false });
  if (id === 'playlists') loadPlaylists();
});
for (const b of document.querySelectorAll('[data-back]')) b.onclick = () => history.back();

// ==================== Sign-in ====================

let signedIn = false;

function showSignedOut() {
  signedIn = false;
  playlists = null;
  $('connecting').hidden = true;
  $('signed-in').hidden = true;
  $('signed-out').hidden = false;
}

async function loadUser() {
  $('signed-out').hidden = true;
  $('connecting').hidden = false;
  try {
    me = await source.getMe();
    $('me').textContent = me.name;
    signedIn = true;
    $('connecting').hidden = true;
    $('signed-in').hidden = false;
    player.load();
  } catch (e) {
    showSignedOut();
    if (e.status === 403) e = new Error('This Spotify account is not on the guest list for the app. Ask the app owner to add it.');
    fail(e);
  }
}

$('login').onclick = () => {
  if (isDemo) return loadUser();
  spotify.login().catch(fail);
};
$('logout').onclick = () => {
  player.disconnect();
  if (!isDemo) spotify.logout();
  showSignedOut();
};
$('go-playlists').onclick = () => { show('playlists'); loadPlaylists(); };

// ==================== Playlists ====================

let me = null;
let playlists = null;
let playlist = null;
let tracks = [];

const thumb = (src, cls = '') => {
  if (!src) return el('span', { className: `noart ${cls}` });
  const img = el('img', { src, alt: '', loading: 'lazy' });
  img.onerror = () => { img.style.visibility = 'hidden'; };
  return img;
};
const gridMessage = text => $('playlist-grid').replaceChildren(el('p', { className: 'message', textContent: text }));
const linkId = text => text.match(/playlist[/:]([A-Za-z0-9]{16,})/)?.[1];

async function loadPlaylists() {
  if (playlists) return drawPlaylists();
  gridMessage('Loading your playlists…');
  try {
    playlists = await source.getPlaylists();
    drawPlaylists();
  } catch (e) { gridMessage('Your playlists did not load. Go back, then try again.'); fail(e); }
}

function drawPlaylists() {
  if (!playlists) return;
  const text = $('search').value.trim();
  const id = linkId(text);
  if (id) {
    const b = el('button', { className: 'big', textContent: 'Use this playlist link' });
    b.style.textAlign = 'center';
    b.style.display = 'block';
    b.onclick = async () => {
      try { choose(await source.getPlaylist(id)); } catch (e) { fail(e.status === 404 ? new Error('Spotify did not find that playlist. It can be private.') : e); }
    };
    return $('playlist-grid').replaceChildren(b);
  }
  const found = playlists.filter(p => p.name.toLowerCase().includes(text.toLowerCase()));
  if (!found.length) return gridMessage(playlists.length ? `No playlist has "${text}" in its name.` : 'You have no playlists yet. Make one in Spotify, or paste a link above.');
  $('playlist-grid').replaceChildren(...found.map(p => {
    const b = el('button', {}, thumb(p.image), el('b', { textContent: p.name }),
      el('span', { textContent: p.count === null ? p.owner : `${p.count} songs` }));
    b.onclick = () => choose(p);
    return b;
  }));
}
$('search').oninput = drawPlaylists;

let choosing = 0;
async function choose(p) {
  const id = ++choosing;
  toast(`Loading ${p.name}…`, 60000);
  try {
    const list = await source.getTracks(p.id, (n, total) => {
      if (id === choosing) toast(`Loading ${p.name}: ${n}${total ? ` of ${total}` : ''}`, 60000);
    });
    if (id !== choosing) return;
    if (!list.length) return toast('This playlist has no songs that can play here.');
    await prepare(p, list);
    if (id !== choosing || current !== 'playlists') return;
    $('toast').classList.remove('show');
    show('setup');
  } catch (e) {
    if (id !== choosing) return;
    fail(e.status === 403 || e.status === 404 ? new Error('Spotify does not let the app read the songs in this playlist.') : e);
  }
}

// ==================== Setup ====================

const namesKey = isDemo ? 'ph_demo_names' : 'ph_names';
const names = store.get(namesKey, {}); // Spotify user ID -> name to show
const configs = store.get(isDemo ? 'ph_demo_lists' : 'ph_lists', {}); // playlist ID -> { by, size, names }
let config = null;
let lists = [];

async function prepare(p, list) {
  for (const id of new Set(list.map(t => t.addedBy).filter(Boolean))) {
    names[id] ||= id === me.id ? me.name : (await source.getUserName(id)) || '';
  }
  playlist = p;
  // Playlists are one top 100 after another. A short playlist has no second list,
  // so there the person who added each song is the better guess.
  config = { by: list.length > 100 ? 'blocks' : 'adder', size: 100, names: {}, ...configs[p.id] };
  tracks = list;
  $('picked-name').textContent = p.name;
  $('picked-count').textContent = `${list.length} song${list.length === 1 ? '' : 's'}`;
  $('picked-art').src = p.image || list[0].thumb;
  $('tag').open = false;
  $('list-by').value = config.by;
  $('list-size').value = config.size;
  regroup();
}

function saveConfig() {
  configs[playlist.id] = config;
  store.set(isDemo ? 'ph_demo_lists' : 'ph_lists', configs);
}

function regroup() {
  ({ tracks, lists } = makeLists(tracks, config));
  if (config.by === 'blocks') suggestNames();
  $('size-row').hidden = config.by !== 'blocks';
  $('songs').replaceChildren();
  if ($('tag').open) drawSongs();
  drawPeople();
  syncSettings();
}

// If each list was added by a different person on Spotify, use those names.
function suggestNames() {
  const owners = lists.map(l => {
    const ids = new Set(tracks.filter(t => t.list === l.key).map(t => t.addedBy));
    return ids.size === 1 ? [...ids][0] : null;
  });
  const clear = new Set(owners).size === lists.length;
  lists.forEach((l, i) => { l.fallback = (clear && names[owners[i]]) || `Person ${l.number}`; });
}

$('list-by').onchange = () => { config.by = $('list-by').value; saveConfig(); regroup(); };
$('list-size').onchange = () => {
  config.size = Math.min(1000, Math.max(1, Math.round(Number($('list-size').value)) || 100));
  $('list-size').value = config.size;
  saveConfig();
  regroup();
};

const listName = key => (config.by === 'blocks'
  ? config.names[key]?.trim() || lists.find(l => l.key === key)?.fallback
  : names[key]) || '';

// A tag on one song wins over the name of the person who added it.
const playerOf = t => (t.tag ?? listName(t.list)).trim();
const allPlayers = () => [...new Set(tracks.map(playerOf).filter(Boolean))];

function drawPeople() {
  const blocks = config.by === 'blocks';
  $('people').replaceChildren(...lists.filter(l => l.key).map((l, i) => {
    const input = el('input', {
      id: `person-${i}`, autocomplete: 'off', maxLength: 40,
      value: (blocks ? config.names[l.key] : names[l.key]) || '',
      placeholder: blocks ? l.fallback : `Name for ${l.key}`,
    });
    const range = blocks ? `${l.from} to ${l.to}` : `${l.songs} song${l.songs === 1 ? '' : 's'}`;
    input.setAttribute('aria-label', blocks ? `Name for songs ${range}` : `Name for Spotify user ${l.key}`);
    input.oninput = () => {
      if (blocks) { config.names[l.key] = input.value; saveConfig(); }
      else { names[l.key] = input.value; store.set(namesKey, names); }
      peopleNote();
    };
    return el('label', {}, input, el('span', { textContent: range }));
  }));
  peopleNote();
}

function peopleNote() {
  const missing = tracks.filter(t => !playerOf(t)).length;
  $('people-note').textContent =
    lists.length <= 1 ? 'All these songs are on one list. Change the options above, or tag songs, so there is something to guess.'
      : config.by === 'blocks' ? `The first ${config.size} songs are the first person's list, the next ${config.size} are the second person's, and so on. Type their names.`
        : missing ? `Type a name for each player. ${missing} songs have no name yet.`
          : 'These people added the songs. Change a name if you want a nickname.';
  $('names').replaceChildren(...allPlayers().map(value => el('option', { value })));
}

function drawSongs() {
  $('songs').replaceChildren(...tracks.map((t, i) => {
    const input = el('input', { id: `song-${i}`, value: playerOf(t), placeholder: 'Name', autocomplete: 'off', maxLength: 40 });
    input.setAttribute('list', 'names');
    input.setAttribute('aria-label', `Who added ${t.name}`);
    input.onchange = () => { const v = input.value.trim(); t.tag = v && v !== listName(t.list) ? v : undefined; peopleNote(); };
    return el('div', { className: 'tagrow' }, thumb(t.thumb),
      el('div', {}, el('b', { textContent: t.name }), el('span', { textContent: t.artist })), input);
  }));
}
$('tag').ontoggle = () => { if ($('tag').open) drawSongs(); };

// ==================== Game ====================

const clock = new RoundClock();
const game = { on: false, queue: [], index: 0, shown: false, loading: false, completed: 0, played: [], turn: 0, players: [] };

const player = (isDemo ? demoPlayer : createPlayer)({
  onMessage: m => toast(m, 7000),
  // Somebody can also pause from the Spotify app or the lock screen.
  onState({ paused, ended }) {
    if (!game.on || game.loading) return;
    if (paused && !ended && clock.running) setRunning(false);
    else if (!paused && !clock.running) setRunning(true);
  },
});
player.setVolume(settings.volume / 100);

function startGame() {
  player.unlock();
  unlockAudio();
  const social = settings.mode === 'social';
  // A tagged song is not from this list, so it has no place.
  const list = tracks.map(t => ({ ...t, player: social ? playerOf(t) : '', place: social && !t.tag && playerOf(t) ? t.place : 0 }));
  Object.assign(game, {
    on: true, index: 0, completed: 0, played: [],
    queue: buildQueue(list, { rounds: settings.rounds, random: settings.random, even: social && settings.even }),
    players: social ? allPlayers() : [],
  });
  // One tick for each round. A very long game gets one plain bar, because the ticks do not fit.
  game.ticks = game.queue.length <= 120;
  $('hour').replaceChildren(...(game.ticks ? game.queue : [0]).map(() => el('i')));
  $('hour').classList.toggle('plain', !game.ticks);
  show('game');
  keepAwake(true);
  playRound();
}
$('start').onclick = startGame;
$('again').onclick = startGame;
$('other').onclick = () => { show('playlists'); loadPlaylists(); };

// Seconds into the song: a saved mark first, then the chosen setting.
async function wantedStart(song, patience) {
  const mark = getMark(song);
  if (mark !== undefined) return mark;
  let best = null;
  if (settings.bestPart && !isDemo) {
    best = await Promise.race([lookUp(song), new Promise(r => setTimeout(r, patience, null))]);
  }
  return best ?? (settings.startAt === 'start' ? 0 : song.durationMs / 2000);
}

async function playRound() {
  const turn = ++game.turn;
  const song = game.queue[game.index];
  clock.reset();
  game.shown = false;
  game.loading = true;
  game.started = false;
  drawSong(song);
  setRunning(false, true);
  try {
    const wanted = await wantedStart(song, 2500);
    if (turn !== game.turn || !game.on) return;
    game.startMs = startPosition(song.durationMs, settings.roundSec, wanted);
    const ok = await player.play(song.uri, game.startMs);
    if (!ok || turn !== game.turn || !game.on) return;
    game.loading = false;
    game.started = true;
    game.played[game.index] = song;
    setRunning(true);
    if (settings.coin) coin($('cover'));
  } catch (e) {
    if (turn !== game.turn || !game.on) return;
    game.loading = false;
    setRunning(false);
    fail(e.reason === 'PREMIUM_REQUIRED' ? new Error('Spotify Premium is necessary to play songs.') : e);
  }
}

function setRunning(on, loading = false) {
  if (on) clock.start(); else clock.pause();
  $('game').classList.toggle('paused', !on && !loading);
  $('play').querySelector('use').setAttribute('href', on || loading ? '#i-pause' : '#i-play');
  $('play').setAttribute('aria-label', on || loading ? 'Pause' : 'Play');
  draw();
}

function drawSong(song) {
  $('round-label').textContent = `Round ${game.index + 1} of ${game.queue.length}`;
  $('title').textContent = song.name;
  $('artist').textContent = song.artist;
  $('art').src = song.art;
  $('guess').classList.remove('shown');
  $('guess-label').textContent = 'Who added it?';
  $('answer').textContent = '';
  // With many players the names do not fit, so only the question shows.
  $('chips').replaceChildren(...(game.players.length <= 10 ? game.players : []).map(textContent => el('span', { textContent })));
  if (game.ticks) [...$('hour').children].forEach((tick, i) => tick.style.setProperty('--fill', i < game.index ? '100%' : '0%'));
  if (song.art) {
    artColor(song.art).then(({ hue, strength }) => {
      if (game.queue[game.index] !== song) return;
      $('game').style.setProperty('--hue', hue.toFixed(1));
      $('game').style.setProperty('--c', (0.02 + 0.09 * strength).toFixed(3));
      if (current === 'game') document.querySelector('meta[name=theme-color]').content = '#1a1a1a';
    }).catch(() => { /* keep the last colour */ });
  }
  const next = game.queue[game.index + 1];
  if (next?.art) new Image().src = next.art;
  if (settings.bestPart && !isDemo) {
    for (const s of game.queue.slice(game.index, game.index + 4)) if (getMark(s) === undefined) lookUp(s);
  }
  drawMark(song);
}

function drawMark(song) {
  const on = getMark(song) !== undefined;
  $('mark').setAttribute('aria-pressed', on);
  $('mark').setAttribute('aria-label', on ? 'Remove the saved start of this song' : 'Start this song here next time');
  $('mark').title = $('mark').getAttribute('aria-label');
}

function toggleMark() {
  if (!game.on || !game.started) return;
  const song = game.queue[game.index];
  if (getMark(song) !== undefined) {
    setMark(song, null);
    toast('The saved start is removed.');
  } else {
    // People press the button after they hear the good part, so go back a little.
    const sec = Math.max(0, Math.round((game.startMs + clock.elapsedMs) / 1000) - 5);
    setMark(song, sec);
    toast(`Next time, this song starts at ${formatTime(sec)}.`);
  }
  drawMark(song);
}
$('mark').onclick = toggleMark;

function draw() {
  if (!game.on) return;
  const round = settings.roundSec;
  const sec = Math.min(clock.elapsedMs / 1000, round);
  const left = Math.ceil(round - sec);
  const text = left > 99 ? formatTime(left) : String(left);
  if ($('count').textContent !== text) $('count').textContent = text;
  $('count').classList.toggle('last', left <= 5 && clock.running);
  $('border').style.strokeDashoffset = -(sec / round);
  if (game.ticks) $('hour').children[game.index]?.style.setProperty('--fill', `${(sec / round) * 100}%`);
  else $('hour').firstChild.style.setProperty('--fill', `${((game.index + sec / round) / game.queue.length) * 100}%`);
  if (settings.mode === 'social' && !game.shown && game.started && sec >= settings.revealSec) reveal();
}

function reveal() {
  game.shown = true;
  const { player: name, place, listLength } = game.queue[game.index];
  $('answer').replaceChildren(el('span', { textContent: name || 'Nobody knows' }));
  if (place && settings.showPlace) $('answer').append(' ', el('b', { textContent: `#${place} of ${listLength}` }));
  $('guess-label').textContent = name ? ['Added by', settings.message].filter(Boolean).join('. ') : 'This song has no name';
  $('guess').classList.add('shown');
}

setInterval(() => {
  if (!game.on || !clock.running) return;
  draw();
  if (clock.elapsedMs >= settings.roundSec * 1000) {
    game.completed++;
    if (settings.flash) flash($('flash'));
    move(1);
  }
}, 100);

function move(step) {
  if (!game.on) return;
  const to = game.index + step;
  if (to >= game.queue.length) return finish();
  game.index = Math.max(0, to);
  playRound();
}

async function togglePlay() {
  if (!game.on || game.loading) return;
  player.unlock();
  unlockAudio();
  if (!game.started) return playRound(); // the last try failed
  const on = !clock.running;
  setRunning(on);
  try { await (on ? player.resume() : player.pause()); } catch (e) { fail(e); }
}

function stopGame() {
  if (!game.on) return;
  game.on = false;
  game.turn++;
  clock.pause();
  keepAwake(false);
  player.pause().catch(() => {});
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

const songItem = (s, n) => el('li', {}, el('b', { textContent: n }),
  el('div', {}, el('b', { textContent: s.name }), el('span', { textContent: s.artist })), el('em', { textContent: [s.player, s.player && s.place && settings.showPlace ? `#${s.place}` : ''].filter(Boolean).join(' ') }));

function finish() {
  stopGame();
  const played = game.played.filter(Boolean);
  const full = game.completed >= game.queue.length;
  $('done-title').textContent = full ? 'That was the hour' : 'Last call';
  $('done-text').textContent = `${played.length} song${played.length === 1 ? '' : 's'} from ${playlist.name}.`;
  const counts = new Map();
  for (const s of played) if (s.player) counts.set(s.player, (counts.get(s.player) || 0) + 1);
  const most = Math.max(...counts.values(), 1);
  $('done-people').replaceChildren(...(counts.size ? [el('h3', { textContent: 'Songs from each player' })] : []),
    ...[...counts].sort((a, b) => b[1] - a[1]).map(([name, n]) => {
      const bar = el('i', { textContent: n });
      bar.style.width = `${(n / most) * 100}%`;
      return el('div', {}, name, bar);
    }));
  $('done-songs').replaceChildren(...played.map((s, i) => songItem(s, i + 1)));
  show('done');
}

$('play').onclick = togglePlay;
$('next').onclick = () => { player.unlock(); move(1); };
$('prev').onclick = () => { player.unlock(); move(-1); };
$('end').onclick = finish;

if (!document.fullscreenEnabled) $('fullscreen').hidden = true;
const toggleFullscreen = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
$('fullscreen').onclick = toggleFullscreen;

addEventListener('keydown', e => {
  if (current !== 'game' || $('settings').open || e.ctrlKey || e.metaKey || e.altKey) return;
  const action = { ' ': togglePlay, ArrowRight: () => move(1), ArrowLeft: () => move(-1), f: toggleFullscreen, s: toggleMark }[e.key];
  if (!action || e.repeat) return;
  e.preventDefault();
  action();
});
// Space on a focused button would also click it when the key goes up.
addEventListener('keyup', e => { if (e.key === ' ' && current === 'game' && !$('settings').open) e.preventDefault(); });

// ==================== Settings panel ====================

$('open-settings').onclick = async () => {
  // Show the name only if everybody has already seen it.
  $('played').replaceChildren(...game.queue.slice(0, game.index + 1)
    .map((s, i) => songItem(i === game.index && !game.shown ? { ...s, player: '' } : s, i + 1)));
  $('upcoming').replaceChildren(...game.queue.slice(game.index + 1).map((s, i) => songItem({ ...s, player: '' }, game.index + 2 + i)));
  $('settings').showModal();
  try {
    const list = await player.devices();
    $('device').replaceChildren(...list.map(d => el('option', { value: d.id, textContent: d.name })));
    $('device').value = player.target;
  } catch (e) { fail(e); }
};
$('close-settings').onclick = () => $('settings').close();
$('settings').onclick = e => { if (e.target === $('settings')) $('settings').close(); };
$('device').onchange = async () => {
  try {
    await player.setTarget($('device').value);
    player.unlock();
    playRound(); // start this round again on the new device
  } catch (e) { fail(e); }
};

// ==================== Start ====================

document.querySelector('.bubbles').append(...Array.from({ length: 16 }, (_, i) => {
  const b = el('i');
  const size = 8 + ((i * 7) % 22);
  b.style.cssText = `left:${(i * 37 + 5) % 98}%;width:${size}px;height:${size}px;animation-duration:${6 + ((i * 5) % 8)}s;animation-delay:${-i * 1.3}s`;
  return b;
}));
history.replaceState({ screen: 'welcome' }, '');
syncSettings();

(async () => {
  if (isDemo) return loadUser();
  try {
    if ((await spotify.finishLogin()) || spotify.hasSession()) await loadUser();
  } catch (e) { fail(e); }
})();
