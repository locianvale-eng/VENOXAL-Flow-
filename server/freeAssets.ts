/**
 * Shared plumbing for free stock media and music: where downloads go, how they
 * are fetched, and the credits file that keeps the license of everything used.
 *
 * Files land in VENOXAL_ASSET_DIR (default: ./media), e.g. media/stock/… and
 * media/music/…, next to media/credits.json and media/CREDITS.txt.
 */
import fs from 'fs';
import path from 'path';

export interface AssetCredit {
  /** Our id, e.g. "pexels-video-123456". */
  id: string;
  provider: string;
  kind: 'video' | 'photo' | 'music' | '3d' | 'sfx' | 'voice' | 'image';
  title: string;
  creator: string;
  creatorUrl?: string;
  pageUrl: string;
  license: string;
  licenseUrl?: string;
  /** Ready-to-paste credit line for a video description. */
  attribution: string;
  /** True when the license asks you to credit the creator. */
  attributionRequired: boolean;
  file: string;
  addedAt: string;
}

export const USER_AGENT = 'VenoxalFlow/0.1 (free local video editor)';
const MAX_DOWNLOAD_BYTES = 600 * 1024 ** 2;

export function assetDir(...parts: string[]): string {
  const root = path.resolve(process.env.VENOXAL_ASSET_DIR || path.join(process.cwd(), 'media'));
  return path.join(root, ...parts);
}

export type FetchLike = (url: string, init?: { headers?: Record<string, string> }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  arrayBuffer(): Promise<ArrayBuffer>;
  headers: { get(name: string): string | null };
}>;

export const defaultFetch: FetchLike = (url, init) => fetch(url, init) as ReturnType<FetchLike>;

export async function getJson(fetcher: FetchLike, url: string, headers: Record<string, string> = {}): Promise<unknown> {
  const res = await fetcher(url, { headers: { 'User-Agent': USER_AGENT, ...headers } });
  if (res.status === 401 || res.status === 403) throw new Error(`The service refused the request (${res.status}). Check the API key in .env.`);
  if (res.status === 429) throw new Error('Too many requests to the free service right now. Wait a minute and try again.');
  if (!res.ok) throw new Error(`The service answered ${res.status}.`);
  return res.json();
}

export function safeFileName(name: string): string {
  return name.replace(/[^\w.\-]+/g, '_').replace(/_+/g, '_').slice(0, 120);
}

/** Downloads a URL to a file once; returns the path (reuses an earlier download). */
export async function downloadOnce(fetcher: FetchLike, url: string, filePath: string): Promise<string> {
  if (fs.existsSync(filePath) && fs.statSync(filePath).size > 0) return filePath;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const res = await fetcher(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(`Download failed (${res.status}) for ${url}`);
  const size = Number(res.headers.get('content-length') || 0);
  if (size > MAX_DOWNLOAD_BYTES) throw new Error(`File is too big (${Math.round(size / 1024 ** 2)} MB). Pick a smaller quality.`);
  const buf = Buffer.from(await res.arrayBuffer());
  const tmp = `${filePath}.part`;
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, filePath);
  return filePath;
}

export function readCredits(): AssetCredit[] {
  try {
    const raw = JSON.parse(fs.readFileSync(assetDir('credits.json'), 'utf8'));
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

/** Plain-text credits, ready to paste into a YouTube/Instagram description. */
export function creditsText(credits: AssetCredit[]): string {
  if (credits.length === 0) return 'No stock media or music used yet.';
  const needed = credits.filter((c) => c.attributionRequired);
  const thanks = credits.filter((c) => !c.attributionRequired);
  const lines: string[] = [];
  if (needed.length) {
    lines.push('Credits (required by the license):');
    for (const c of needed) lines.push(`- ${c.attribution}`);
  }
  if (thanks.length) {
    if (lines.length) lines.push('');
    lines.push('Thanks to (credit not required, but appreciated):');
    for (const c of thanks) lines.push(`- ${c.attribution}`);
  }
  return lines.join('\n');
}

/** Adds (or refreshes) a credit and rewrites credits.json and CREDITS.txt. */
export function recordCredit(credit: AssetCredit): void {
  const all = readCredits().filter((c) => c.id !== credit.id);
  all.push(credit);
  fs.mkdirSync(assetDir(), { recursive: true });
  fs.writeFileSync(assetDir('credits.json'), JSON.stringify(all, null, 2));
  fs.writeFileSync(assetDir('CREDITS.txt'), creditsText(all) + '\n');
}
