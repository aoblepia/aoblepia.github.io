// Plays songs in this browser (Web Playback SDK) or on another Spotify device (Connect).
import { api, getToken } from './spotify.js';

const wait = ms => new Promise(r => setTimeout(r, ms));
const HERE = 'browser';

export function createPlayer({ onState, onMessage }) {
  let sdk = null;
  let sdkId = null;
  let sdkError = '';
  let target = HERE;
  let volume = 0.8;
  let call = 0; // number of the newest play() call; older calls stop when it changes
  let waiters = [];

  const settle = () => { waiters.forEach(w => w()); waiters = []; };

  function load() {
    if (document.getElementById('sp-sdk')) return;
    window.onSpotifyWebPlaybackSDKReady = () => {
      sdk = new Spotify.Player({
        name: 'Power Hour',
        getOAuthToken: cb => getToken().then(cb).catch(e => onMessage(e.message)),
        volume,
      });
      const fail = message => { sdkError = message; settle(); if (target === HERE) onMessage(message); };
      sdk.addListener('ready', ({ device_id }) => { sdkId = device_id; sdkError = ''; settle(); });
      sdk.addListener('not_ready', () => { sdkId = null; });
      sdk.addListener('initialization_error', () => fail('This browser cannot play Spotify. Open Settings and choose another device.'));
      sdk.addListener('authentication_error', () => fail('Spotify did not accept the sign-in. Disconnect, then connect again.'));
      sdk.addListener('account_error', () => fail('Spotify Premium is necessary to play songs.'));
      sdk.addListener('playback_error', () => onMessage('Spotify could not play this song. Skip to the next one.'));
      sdk.addListener('autoplay_failed', () => { onMessage('Tap play to start the music.'); onState({ paused: true, ended: false }); });
      sdk.addListener('player_state_changed', s => {
        if (s && target === HERE) onState({ paused: s.paused, ended: s.paused && s.position === 0 });
      });
      sdk.connect();
    };
    const s = document.createElement('script');
    s.id = 'sp-sdk';
    s.src = 'https://sdk.scdn.co/spotify-player.js';
    s.onerror = () => { sdkError = 'The Spotify player did not load. Check your network or ad blocker.'; settle(); s.remove(); };
    document.head.append(s);
  }

  async function deviceId() {
    if (target !== HERE) return target;
    if (!sdkId && !sdkError) await Promise.race([new Promise(r => waiters.push(r)), wait(10000)]);
    if (!sdkId) throw new Error(sdkError || 'The Spotify player is not ready. Tap play to try again.');
    return sdkId;
  }

  async function startOn(id, uri, position) {
    const go = () => api(`/me/player/play?device_id=${id}`, { method: 'PUT', body: { uris: [uri], position_ms: position } });
    try {
      await go();
    } catch (e) {
      if (e.status !== 404) throw e;
      // A device that was idle is sometimes not found the first time.
      await api('/me/player', { method: 'PUT', body: { device_ids: [id], play: false } }).catch(() => {});
      await wait(800);
      await go();
    }
  }

  // Wait until the browser player is really at the start point.
  // The sound is off during this time, so nobody hears the start of the song.
  async function settleAt(uri, position, mine) {
    for (let i = 0; i < 50 && mine(); i++) {
      await wait(60);
      const s = await sdk.getCurrentState();
      if (!s || s.paused || s.loading) continue;
      const track = s.track_window.current_track;
      const same = track.uri === uri || track.linked_from?.uri === uri || i > 25;
      if (!same) continue;
      if (Math.abs(s.position - position) > 4000) await sdk.seek(position);
      return;
    }
  }

  return {
    load,

    // Call this directly from a tap: mobile browsers block sound without it.
    unlock() { if (target === HERE) sdk?.activateElement?.(); },

    async play(uri, position) {
      const id = ++call;
      const mine = () => id === call;
      const device = await deviceId();
      if (!mine()) return false;
      const local = target === HERE;
      const mute = local && position > 0;
      try {
        if (mute) await sdk.setVolume(0);
        await startOn(device, uri, position);
        if (mute) await settleAt(uri, position, mine);
      } finally {
        if (mute && mine()) await sdk.setVolume(volume);
      }
      return mine();
    },

    async pause() {
      call++;
      if (target === HERE) { await sdk?.pause(); await sdk?.setVolume(volume); }
      else await api(`/me/player/pause?device_id=${target}`, { method: 'PUT' }).catch(e => { if (e.status !== 403) throw e; });
    },

    async resume() {
      if (target === HERE) await sdk?.resume();
      else await api(`/me/player/play?device_id=${target}`, { method: 'PUT' });
    },

    setVolume(v) { volume = v; if (target === HERE) sdk?.setVolume(v); },

    async devices() {
      const d = await api('/me/player/devices');
      const others = (d?.devices || []).filter(x => x.id && !x.is_restricted && x.id !== sdkId);
      return [{ id: HERE, name: 'This browser' }, ...others.map(x => ({ id: x.id, name: x.name }))];
    },
    get target() { return target; },
    async setTarget(id) {
      if (id === target) return;
      await this.pause().catch(() => {});
      target = id;
    },
    disconnect() { sdk?.disconnect(); sdk = null; sdkId = null; document.getElementById('sp-sdk')?.remove(); },
  };
}
