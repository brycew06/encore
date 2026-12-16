// Optional Spotify login (Authorization Code + PKCE, no server needed).
import { SPOTIFY_CLIENT_ID } from './config.js';

const redirectUri = () => location.origin + location.pathname;
export const spotifyEnabled = () => !!SPOTIFY_CLIENT_ID;

function b64u(buf) {
  return btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function startAuth() {
  const bytes = crypto.getRandomValues(new Uint8Array(48));
  const verifier = b64u(bytes);
  const challenge = b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  sessionStorage.setItem('encore.pkce', verifier);
  const q = new URLSearchParams({
    client_id: SPOTIFY_CLIENT_ID, response_type: 'code', redirect_uri: redirectUri(),
    code_challenge_method: 'S256', code_challenge: challenge, scope: 'user-top-read',
  });
  location.href = 'https://accounts.spotify.com/authorize?' + q;
}

// Returns null when this page load isn't a Spotify redirect.
export async function handleCallback() {
  const q = new URLSearchParams(location.search);
  const code = q.get('code'), err = q.get('error');
  if (!code && !err) return null;
  history.replaceState(null, '', redirectUri() + location.hash);
  if (err) throw new Error('Spotify login was cancelled.');
  const verifier = sessionStorage.getItem('encore.pkce');
  sessionStorage.removeItem('encore.pkce');
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: SPOTIFY_CLIENT_ID, grant_type: 'authorization_code', code, redirect_uri: redirectUri(), code_verifier: verifier || '' }),
  });
  if (!res.ok) throw new Error('Spotify login failed. Check that your account is on the app\'s user list.');
  const { access_token } = await res.json();
  const get = async path => {
    const r = await fetch('https://api.spotify.com/v1' + path, { headers: { Authorization: 'Bearer ' + access_token } });
    if (!r.ok) throw new Error(`Spotify returned ${r.status} for ${path}`);
    return r.json();
  };
  const [me, artists, tracks] = await Promise.all([
    get('/me').catch(() => ({})),
    get('/me/top/artists?time_range=long_term&limit=50'),
    get('/me/top/tracks?time_range=long_term&limit=50'),
  ]);
  return {
    v: 1, kind: 'api', name: me.display_name || 'You', year: new Date().getFullYear(), wrappedUrl: '',
    topArtists: (artists.items || []).map(a => ({ name: a.name })),
    topTracks: (tracks.items || []).map(t => ({ name: t.name, artist: t.artists?.[0]?.name || '' })),
  };
}
