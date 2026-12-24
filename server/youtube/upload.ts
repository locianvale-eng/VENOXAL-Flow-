/**
 * Uploads a video file to the owner's channel with the YouTube Data API
 * (resumable upload), then sets the thumbnail if one is given.
 */
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { accessToken, GOOGLE, type FetchLike, type GoogleEndpoints } from './auth';
import type { CleanMetadata } from './metadata';

const VIDEO_TYPES: Record<string, string> = { '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.m4v': 'video/mp4' };

export function videoMime(file: string): string {
  const t = VIDEO_TYPES[path.extname(file).toLowerCase()];
  if (!t) throw new Error(`${path.basename(file)} is not a video YouTube takes here (mp4, mov, webm).`);
  return t;
}

async function apiError(res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as { error?: { message?: string; errors?: { reason?: string }[] } } | null;
  const reason = body?.error?.errors?.[0]?.reason;
  const msg = body?.error?.message ?? `HTTP ${res.status}`;
  if (reason === 'quotaExceeded') return 'The free daily YouTube upload quota of this Google Cloud project is used up. Try again tomorrow (it resets at midnight Pacific time).';
  if (reason === 'uploadLimitExceeded') return 'YouTube says this channel has reached its upload limit for now. Try again later.';
  if (reason === 'youtubeSignupRequired') return 'This Google account has no YouTube channel yet. Create one on youtube.com first.';
  if (res.status === 401) return 'Google did not accept the sign-in. Run youtube_connect again.';
  return `YouTube refused the upload: ${msg}${reason ? ` (${reason})` : ''}`;
}

export interface UploadResult {
  videoId: string;
  privacyStatus?: string;
  uploadStatus?: string;
  thumbnail?: 'set' | string;
}

export async function uploadVideo(
  file: string,
  metadata: CleanMetadata,
  opts: { thumbnail?: string; fetcher?: FetchLike; endpoints?: GoogleEndpoints; dir?: string } = {}
): Promise<UploadResult> {
  const fetcher = opts.fetcher ?? fetch;
  const endpoints = opts.endpoints ?? GOOGLE;
  const mime = videoMime(file);
  const size = fs.statSync(file).size;
  const access = await accessToken(fetcher, endpoints, opts.dir);

  const start = await fetcher(`${endpoints.upload}/videos?uploadType=resumable&part=snippet,status`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${access}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Length': String(size),
      'X-Upload-Content-Type': mime,
    },
    body: JSON.stringify(metadata),
  });
  if (!start.ok) throw new Error(await apiError(start));
  const location = start.headers.get('location');
  if (!location) throw new Error('YouTube did not return an upload address.');

  const put = await fetcher(location, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${access}`, 'Content-Type': mime, 'Content-Length': String(size) },
    body: Readable.toWeb(fs.createReadStream(file)) as unknown as BodyInit,
    // Node's fetch needs this to stream a request body.
    duplex: 'half',
  } as RequestInit);
  if (!put.ok) throw new Error(await apiError(put));
  const video = (await put.json()) as { id: string; status?: { privacyStatus?: string; uploadStatus?: string } };

  const result: UploadResult = { videoId: video.id, privacyStatus: video.status?.privacyStatus, uploadStatus: video.status?.uploadStatus };
  if (opts.thumbnail) {
    try {
      const img = fs.readFileSync(opts.thumbnail);
      if (img.length > 2 * 1024 * 1024) throw new Error('the thumbnail is over 2 MB');
      const type = /\.jpe?g$/i.test(opts.thumbnail) ? 'image/jpeg' : 'image/png';
      const res = await fetcher(`${endpoints.upload}/thumbnails/set?videoId=${encodeURIComponent(video.id)}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${access}`, 'Content-Type': type },
        body: img,
      });
      result.thumbnail = res.ok ? 'set' : `not set: ${await apiError(res)} (custom thumbnails need a phone-verified channel)`;
    } catch (err) {
      result.thumbnail = `not set: ${err instanceof Error ? err.message : String(err)}`;
    }
  }
  return result;
}
