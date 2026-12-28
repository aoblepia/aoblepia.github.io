// Spotify sign-in (PKCE) and Web API calls.

const CLIENT_ID = '1b18fcead5db49a2a6b8cf814411cb01'; // public value, not a secret
const SCOPES = [
  'streaming', 'user-read-email', 'user-read-private',
  'user-read-playback-state', 'user-modify-playback-state',
  'playlist-read-private', 'playlist-read-collaborative',
].join(' ');
const API = 'https://api.spotify.com/v1';
const TOKEN_URL = 'https://accounts.spotify.com/api/token';

// This must match a redirect URI in the Spotify dashboard exactly.
const redirectUri = () => new URL('callback.html', location.href.split(/[?#]/)[0]).href;

export class SignedOutError extends Error {}

const wait = ms => new Promise(r => setTimeout(r, ms));

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

// ---------- Sign-in ----------

export async function login() {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(64)));
  const state = base64url(crypto.getRandomValues(new Uint8Array(16)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  sessionStorage.setItem('pkce_v', verifier);
  sessionStorage.setItem('pkce_state', state);
  location.assign('https://accounts.spotify.com/authorize?' + new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: 'code',
    redirect_uri: redirectUri(),
    scope: SCOPES,
    state,
    code_challenge_method: 'S256',
    code_challenge: base64url(new Uint8Array(digest)),
  }));
}

// callback.html puts the result in sessionStorage. Returns true if a sign-in was completed.
export async function finishLogin() {
  const take = key => {
    const v = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    return v;
  };
  const error = take('spotify_auth_error');
  const code = take('spotify_auth_code');
  const returned = take('spotify_auth_state');
  if (!code && !error) return false;
  const verifier = take('pkce_v');
  const expected = take('pkce_state');
  if (error) throw new Error(error === 'access_denied' ? 'Spotify sign-in was cancelled.' : `Spotify sign-in failed: ${error}`);
  if (!verifier || returned !== expected) throw new Error('The sign-in did not match this tab. Connect again.');
  const res = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirectUri(), code_verifier: verifier });
  const data = await res.json().catch(() => ({}));
  if (!data.access_token) throw new Error(`Spotify sign-in failed: ${data.error_description || data.error || res.status}`);
  saveToken(data);
  return true;
}

function tokenRequest(fields) {
  return fetch(TOKEN_URL, { method: 'POST', body: new URLSearchParams({ client_id: CLIENT_ID, ...fields }) });
}

function saveToken(d) {
  localStorage.setItem('sp_token', d.access_token);
  localStorage.setItem('sp_expiry', Date.now() + d.expires_in * 1000);
  if (d.refresh_token) localStorage.setItem('sp_refresh', d.refresh_token);
}

export const hasSession = () => !!localStorage.getItem('sp_refresh') || !!localStorage.getItem('sp_token');

export function logout() {
  for (const k of ['sp_token', 'sp_expiry', 'sp_refresh']) localStorage.removeItem(k);
}

let refreshing = null; // one refresh at a time, because Spotify can rotate the refresh token
export async function getToken(force = false) {
  const fresh = Date.now() < (Number(localStorage.getItem('sp_expiry')) || 0) - 60000;
  if (fresh && !force) return localStorage.getItem('sp_token');
  refreshing ??= refresh().finally(() => { refreshing = null; });
  return refreshing;
}

async function refresh() {
  const token = localStorage.getItem('sp_refresh');
  if (!token) throw new SignedOutError('Your Spotify session ended. Connect again.');
  const res = await tokenRequest({ grant_type: 'refresh_token', refresh_token: token });
  if (res.status === 400 || res.status === 401) {
    logout();
    throw new SignedOutError('Your Spotify session ended. Connect again.');
  }
  if (!res.ok) throw new Error('Spotify did not answer. Try again.');
  const data = await res.json();
  saveToken(data);
  return data.access_token;
}

// ---------- API ----------

export async function api(path, { method = 'GET', body } = {}) {
  const url = path.startsWith('https://') ? path : API + path;
  for (let attempt = 0; ; attempt++) {
    const token = await getToken();
    let res;
    try {
      res = await fetch(url, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body && { 'Content-Type': 'application/json' }) },
        body: body && JSON.stringify(body),
      });
    } catch {
      throw new Error('No connection to Spotify. Check your network.');
    }
    if (res.status === 401 && attempt === 0) { await getToken(true); continue; }
    if (res.status === 429 && attempt < 3) {
      const after = Number(res.headers.get('Retry-After')) || 2;
      if (after > 20) throw new Error('Spotify is limiting requests. Wait a few minutes, then try again.');
      await wait(after * 1000);
      continue;
    }
    if (res.status >= 500 && attempt < 2) { await wait(600 * (attempt + 1)); continue; }
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* player calls can return plain text */ }
    if (!res.ok) {
      const err = new Error(data?.error?.message || `Spotify error ${res.status}`);
      err.status = res.status;
      err.reason = data?.error?.reason;
      throw err;
    }
    return data;
  }
}

async function allPages(path, onPage) {
  let out = [];
  for (let url = path; url;) {
    const d = await api(url);
    out = out.concat(d.items || []);
    onPage?.(out.length, d.total);
    url = d.next;
  }
  return out;
}

const pickImage = (images, min) => {
  const sorted = [...(images || [])].sort((a, b) => (a.width || 0) - (b.width || 0));
  return (sorted.find(i => (i.width || 0) >= min) || sorted.at(-1))?.url || '';
};

const toPlaylist = p => ({
  id: p.id,
  name: p.name || 'Untitled playlist',
  owner: p.owner?.display_name || '',
  image: pickImage(p.images, 200),
  count: (p.items ?? p.tracks)?.total ?? null, // "tracks" was renamed "items" in February 2026
});

export async function getMe() {
  const p = await api('/me');
  return { id: p.id, name: p.display_name || p.id, image: pickImage(p.images, 60) };
}

export const getPlaylists = async () =>
  (await allPages('/me/playlists?limit=50')).filter(Boolean).map(toPlaylist);

export const getPlaylist = async id => toPlaylist(await api(`/playlists/${encodeURIComponent(id)}`));

export async function getTracks(playlistId, onProgress) {
  const items = await allPages(`/playlists/${encodeURIComponent(playlistId)}/items?limit=50`, onProgress);
  return items.flatMap((entry, position) => {
    const t = entry?.item ?? entry?.track; // new name first, old name as a fallback
    if (!t?.uri || t.is_local || (t.type && t.type !== 'track')) return [];
    return [{
      position, // skipped entries still count, so list places stay correct
      uri: t.uri,
      name: t.name,
      artist: (t.artists || []).map(a => a.name).join(', ') || 'Unknown artist',
      mainArtist: t.artists?.[0]?.name || '',
      art: pickImage(t.album?.images, 600),
      thumb: pickImage(t.album?.images, 60),
      durationMs: t.duration_ms || 0,
      addedBy: entry.added_by?.id || null,
    }];
  });
}

// Spotify removed public profiles for personal apps, so this can fail.
// In that case the user types the names.
let profilesWork = true;
export async function getUserName(id) {
  if (!profilesWork) return null;
  try {
    return (await api(`/users/${encodeURIComponent(id)}`)).display_name || null;
  } catch (e) {
    if (e instanceof SignedOutError) throw e;
    profilesWork = false;
    return null;
  }
}
