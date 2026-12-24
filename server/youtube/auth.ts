/**
 * The owner's own Google sign-in for YouTube uploads (OAuth for a desktop app,
 * loopback redirect to this app server). The client file and the token stay
 * on this computer in .venoxal-youtube/ and are never sent anywhere but Google.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export const YT_SCOPES = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly'];

export interface GoogleEndpoints {
  auth: string;
  token: string;
  api: string;
  upload: string;
}

export const GOOGLE: GoogleEndpoints = {
  auth: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token',
  api: 'https://www.googleapis.com/youtube/v3',
  upload: 'https://www.googleapis.com/upload/youtube/v3',
};

export function youtubeDir(): string {
  return path.resolve(process.env.VENOXAL_YOUTUBE_DIR || path.join(process.cwd(), '.venoxal-youtube'));
}

export interface ClientInfo {
  clientId: string;
  clientSecret: string;
  file: string;
}

/** Finds the OAuth client JSON downloaded from Google Cloud (any client_secret*.json in the folder). */
export function findClientFile(dir = youtubeDir()): string | null {
  const named = process.env.VENOXAL_YOUTUBE_CLIENT_FILE;
  if (named) return fs.existsSync(named) ? path.resolve(named) : null;
  if (!fs.existsSync(dir)) return null;
  const files = fs.readdirSync(dir).filter((f) => /^client_secret.*\.json$/i.test(f)).sort();
  return files.length ? path.join(dir, files[0]) : null;
}

export function readClient(dir = youtubeDir()): ClientInfo | null {
  const file = findClientFile(dir);
  if (!file) return null;
  let raw: { installed?: Record<string, unknown>; web?: Record<string, unknown> };
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    throw new Error(`${file} is not valid JSON. Download it again from Google Cloud (OAuth client, type "Desktop app").`);
  }
  const c = raw.installed ?? raw.web;
  if (!c || typeof c.client_id !== 'string' || typeof c.client_secret !== 'string') {
    throw new Error(`${file} has no client_id/client_secret. Use the JSON of an OAuth client of type "Desktop app".`);
  }
  if (!raw.installed) {
    throw new Error(`${path.basename(file)} is a "Web application" client. Create an OAuth client of type "Desktop app" instead, so the local sign-in works.`);
  }
  return { clientId: c.client_id, clientSecret: c.client_secret, file };
}

export interface StoredToken {
  access_token: string;
  refresh_token?: string;
  expires_at: number;
  scope?: string;
  channel?: { id: string; title: string };
}

const tokenFile = (dir = youtubeDir()) => path.join(dir, 'token.json');

export function readToken(dir = youtubeDir()): StoredToken | null {
  try {
    return JSON.parse(fs.readFileSync(tokenFile(dir), 'utf8')) as StoredToken;
  } catch {
    return null;
  }
}

export function saveToken(token: StoredToken, dir = youtubeDir()): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(tokenFile(dir), JSON.stringify(token, null, 2), { mode: 0o600 });
}

export function forgetToken(dir = youtubeDir()): boolean {
  const f = tokenFile(dir);
  if (!fs.existsSync(f)) return false;
  fs.unlinkSync(f);
  return true;
}

// ---------------------------------------------------------------- sign-in

interface PendingLogin {
  verifier: string;
  redirectUri: string;
  createdAt: number;
}
const pending = new Map<string, PendingLogin>();
const b64url = (buf: Buffer) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Builds the Google consent link (PKCE + state). The redirect comes back to this app server. */
export function startLogin(client: ClientInfo, appOrigin: string, endpoints = GOOGLE): { url: string; state: string; redirectUri: string } {
  const verifier = b64url(crypto.randomBytes(48));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const state = b64url(crypto.randomBytes(16));
  const redirectUri = `${appOrigin.replace(/\/$/, '')}/api/youtube/callback`;
  for (const [k, v] of pending) if (Date.now() - v.createdAt > 15 * 60_000) pending.delete(k);
  pending.set(state, { verifier, redirectUri, createdAt: Date.now() });
  const q = new URLSearchParams({
    client_id: client.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: YT_SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
  });
  return { url: `${endpoints.auth}?${q}`, state, redirectUri };
}

async function tokenRequest(fetcher: FetchLike, endpoints: GoogleEndpoints, body: Record<string, string>) {
  const res = await fetcher(endpoints.token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const why = String(json.error_description ?? json.error ?? res.status);
    throw new Error(
      json.error === 'invalid_grant'
        ? 'Google no longer accepts the saved sign-in (it expires after 7 days while the Google Cloud app is in "Testing"). Run youtube_connect again.'
        : `Google sign-in failed: ${why}`
    );
  }
  return json as { access_token: string; refresh_token?: string; expires_in?: number; scope?: string };
}

/** Called by the callback route: swaps the one-time code for tokens and saves them. */
export async function finishLogin(
  state: string,
  code: string,
  fetcher: FetchLike = fetch,
  endpoints = GOOGLE,
  dir = youtubeDir()
): Promise<StoredToken> {
  const p = pending.get(state);
  if (!p) throw new Error('This sign-in link is old or was not started here. Ask Claude to run youtube_connect again.');
  pending.delete(state);
  const client = readClient(dir);
  if (!client) throw new Error('The Google client file is missing.');
  const t = await tokenRequest(fetcher, endpoints, {
    code,
    client_id: client.clientId,
    client_secret: client.clientSecret,
    redirect_uri: p.redirectUri,
    grant_type: 'authorization_code',
    code_verifier: p.verifier,
  });
  const old = readToken(dir);
  const token: StoredToken = {
    access_token: t.access_token,
    refresh_token: t.refresh_token ?? old?.refresh_token,
    expires_at: Date.now() + (t.expires_in ?? 3600) * 1000,
    scope: t.scope,
  };
  try {
    token.channel = await fetchChannel(token.access_token, fetcher, endpoints);
  } catch {
    // Channel name is a nice-to-have.
  }
  saveToken(token, dir);
  return token;
}

/** A valid access token, refreshed when it is about to expire. */
export async function accessToken(fetcher: FetchLike = fetch, endpoints = GOOGLE, dir = youtubeDir()): Promise<string> {
  const token = readToken(dir);
  if (!token) throw new Error('YouTube is not connected yet. Run youtube_connect first.');
  if (token.expires_at - 60_000 > Date.now()) return token.access_token;
  if (!token.refresh_token) throw new Error('The YouTube sign-in has expired. Run youtube_connect again.');
  const client = readClient(dir);
  if (!client) throw new Error('The Google client file is missing from .venoxal-youtube/.');
  const t = await tokenRequest(fetcher, endpoints, {
    client_id: client.clientId,
    client_secret: client.clientSecret,
    refresh_token: token.refresh_token,
    grant_type: 'refresh_token',
  });
  const next: StoredToken = { ...token, access_token: t.access_token, expires_at: Date.now() + (t.expires_in ?? 3600) * 1000 };
  saveToken(next, dir);
  return next.access_token;
}

export async function fetchChannel(access: string, fetcher: FetchLike = fetch, endpoints = GOOGLE): Promise<{ id: string; title: string } | undefined> {
  const res = await fetcher(`${endpoints.api}/channels?part=snippet&mine=true`, { headers: { Authorization: `Bearer ${access}` } });
  if (!res.ok) return undefined;
  const json = (await res.json()) as { items?: { id: string; snippet?: { title?: string } }[] };
  const c = json.items?.[0];
  return c ? { id: c.id, title: c.snippet?.title ?? c.id } : undefined;
}
