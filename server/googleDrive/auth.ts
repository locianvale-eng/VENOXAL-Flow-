import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const GOOGLE_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
export const DRIVE_API = 'https://www.googleapis.com/drive/v3';
export const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3';

export function driveDir(): string {
  return path.resolve(process.env.VENOXAL_DRIVE_DIR || path.join(process.cwd(), '.venoxal-drive'));
}

export interface ClientInfo {
  clientId: string;
  clientSecret: string;
  file: string;
}

export function findClientFile(dir = driveDir()): string | null {
  const named = process.env.VENOXAL_GOOGLE_CLIENT_FILE;
  if (named) return fs.existsSync(named) ? path.resolve(named) : null;
  const folders = [dir, path.resolve(process.cwd(), '.venoxal-youtube')];
  for (const folder of folders) {
    if (!fs.existsSync(folder)) continue;
    const files = fs.readdirSync(folder).filter((file) => /^client_secret.*\.json$/i.test(file)).sort();
    if (files.length) return path.join(folder, files[0]);
  }
  return null;
}

export function readClient(dir = driveDir()): ClientInfo | null {
  const file = findClientFile(dir);
  if (!file) return null;
  let raw: { installed?: Record<string, unknown>; web?: Record<string, unknown> };
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    throw new Error(`${file} is not valid JSON.`);
  }
  const client = raw.installed ?? raw.web;
  if (!client || typeof client.client_id !== 'string' || typeof client.client_secret !== 'string') {
    throw new Error(`${file} has no client_id/client_secret.`);
  }
  if (!raw.installed) {
    throw new Error(`${path.basename(file)} is a Web application client. Use a Desktop app OAuth client.`);
  }
  return { clientId: client.client_id, clientSecret: client.client_secret, file };
}

export interface StoredToken {
  access_token: string;
  refresh_token?: string;
  expires_at: number;
  scope?: string;
  account?: { email?: string; name?: string };
}

const tokenFile = (dir = driveDir()) => path.join(dir, 'token.json');

export function readToken(dir = driveDir()): StoredToken | null {
  try {
    return JSON.parse(fs.readFileSync(tokenFile(dir), 'utf8')) as StoredToken;
  } catch {
    return null;
  }
}

export function saveToken(token: StoredToken, dir = driveDir()): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(tokenFile(dir), JSON.stringify(token, null, 2), { mode: 0o600 });
}

export function forgetToken(dir = driveDir()): boolean {
  const file = tokenFile(dir);
  if (!fs.existsSync(file)) return false;
  fs.unlinkSync(file);
  return true;
}

interface PendingLogin {
  verifier: string;
  redirectUri: string;
  createdAt: number;
}

const pending = new Map<string, PendingLogin>();
const b64url = (buffer: Buffer) => buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function startLogin(client: ClientInfo, appOrigin: string): { url: string; redirectUri: string } {
  const verifier = b64url(crypto.randomBytes(48));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const state = b64url(crypto.randomBytes(16));
  const redirectUri = `${appOrigin.replace(/\/$/, '')}/api/drive/callback`;
  for (const [key, value] of pending) if (Date.now() - value.createdAt > 15 * 60_000) pending.delete(key);
  pending.set(state, { verifier, redirectUri, createdAt: Date.now() });
  const query = new URLSearchParams({
    client_id: client.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: DRIVE_SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
  });
  return { url: `${GOOGLE_AUTH}?${query}`, redirectUri };
}

async function tokenRequest(fetcher: FetchLike, body: Record<string, string>): Promise<{ access_token: string; refresh_token?: string; expires_in?: number; scope?: string }> {
  const response = await fetcher(GOOGLE_TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
  });
  const json = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    const reason = String(json.error_description ?? json.error ?? response.status);
    throw new Error(json.error === 'invalid_grant'
      ? 'Google no longer accepts the saved sign-in. Connect Google Drive again.'
      : `Google sign-in failed: ${reason}`);
  }
  return json as { access_token: string; refresh_token?: string; expires_in?: number; scope?: string };
}

export async function finishLogin(state: string, code: string, fetcher: FetchLike = fetch, dir = driveDir()): Promise<StoredToken> {
  const login = pending.get(state);
  if (!login) throw new Error('This sign-in link is old or was not started here.');
  pending.delete(state);
  const client = readClient(dir);
  if (!client) throw new Error('The Google OAuth client file is missing.');
  const result = await tokenRequest(fetcher, {
    code,
    client_id: client.clientId,
    client_secret: client.clientSecret,
    redirect_uri: login.redirectUri,
    grant_type: 'authorization_code',
    code_verifier: login.verifier,
  });
  const old = readToken(dir);
  const token: StoredToken = {
    access_token: result.access_token,
    refresh_token: result.refresh_token ?? old?.refresh_token,
    expires_at: Date.now() + (result.expires_in ?? 3600) * 1000,
    scope: result.scope,
  };
  saveToken(token, dir);
  return token;
}

export async function accessToken(fetcher: FetchLike = fetch, dir = driveDir()): Promise<string> {
  const token = readToken(dir);
  if (!token) throw new Error('Google Drive is not connected.');
  if (token.expires_at - 60_000 > Date.now()) return token.access_token;
  if (!token.refresh_token) throw new Error('Google Drive sign-in expired. Connect it again.');
  const client = readClient(dir);
  if (!client) throw new Error('The Google OAuth client file is missing.');
  const result = await tokenRequest(fetcher, {
    client_id: client.clientId,
    client_secret: client.clientSecret,
    refresh_token: token.refresh_token,
    grant_type: 'refresh_token',
  });
  const next: StoredToken = {
    ...token,
    access_token: result.access_token,
    expires_at: Date.now() + (result.expires_in ?? 3600) * 1000,
  };
  saveToken(next, dir);
  return next.access_token;
}
