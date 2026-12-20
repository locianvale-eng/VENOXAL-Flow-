/**
 * Free, copyright-safe music picked by mood. Searches Openverse
 * (https://openverse.org, run by WordPress.org), which indexes openly licensed
 * music from Jamendo, Free Music Archive, ccMixter, Wikimedia and more. No
 * account or key is needed. Only licenses that allow use in any video,
 * including monetised ones, are asked for: CC0, Public Domain Mark and CC BY
 * (credit the artist). Each track's license is kept in media/credits.json.
 */
import path from 'path';
import { assetDir, defaultFetch, downloadOnce, getJson, recordCredit, safeFileName, type AssetCredit, type FetchLike } from './freeAssets';

export interface MusicMood {
  id: string;
  label: string;
  /** Words searched for. */
  keywords: string[];
}

export const MUSIC_MOODS: MusicMood[] = [
  { id: 'happy', label: 'Happy / cheerful', keywords: ['happy', 'cheerful', 'upbeat'] },
  { id: 'energetic', label: 'Energetic / workout', keywords: ['energetic', 'workout', 'powerful'] },
  { id: 'calm', label: 'Calm / relaxing', keywords: ['calm', 'relaxing', 'ambient'] },
  { id: 'lofi', label: 'Lo-fi / chill / study', keywords: ['lofi', 'chill', 'hip hop'] },
  { id: 'sad', label: 'Sad / emotional', keywords: ['sad', 'emotional', 'melancholic'] },
  { id: 'romantic', label: 'Romantic / love', keywords: ['romantic', 'love', 'piano'] },
  { id: 'epic', label: 'Epic / cinematic / trailer', keywords: ['epic', 'cinematic', 'orchestral'] },
  { id: 'inspiring', label: 'Inspiring / motivational', keywords: ['inspiring', 'motivational', 'uplifting'] },
  { id: 'suspense', label: 'Dark / suspense / horror', keywords: ['suspense', 'dark', 'tension'] },
  { id: 'funny', label: 'Funny / quirky / comedy', keywords: ['funny', 'quirky', 'comedy'] },
  { id: 'indian', label: 'Indian / desi (sitar, tabla, flute)', keywords: ['indian', 'sitar', 'tabla'] },
  { id: 'devotional', label: 'Devotional / meditation', keywords: ['meditation', 'spiritual', 'mantra'] },
  { id: 'corporate', label: 'Corporate / tech / explainer', keywords: ['corporate', 'technology', 'background'] },
  { id: 'travel', label: 'Travel / vlog / acoustic', keywords: ['acoustic', 'travel', 'guitar'] },
  { id: 'electronic', label: 'Electronic / EDM / dance', keywords: ['electronic', 'dance', 'edm'] },
];

export const MUSIC_MOOD_IDS = MUSIC_MOODS.map((m) => m.id) as [string, ...string[]];

/** Licenses that allow use in any video (also monetised): no NC, no ND. */
export const SAFE_LICENSES = ['cc0', 'pdm', 'by'] as const;

export interface MusicTrack {
  id: string;
  title: string;
  creator: string;
  creatorUrl?: string;
  durationSec: number;
  genres: string[];
  tags: string[];
  license: string;
  licenseVersion?: string;
  licenseUrl?: string;
  attributionRequired: boolean;
  attribution: string;
  source: string;
  pageUrl: string;
  audioUrl: string;
  fileType: string;
}

type Obj = Record<string, unknown>;
const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d);

export function parseOpenverseTrack(r: Obj): MusicTrack {
  const license = str(r.license).toLowerCase();
  const version = str(r.license_version) || undefined;
  const title = str(r.title, 'Untitled');
  const creator = str(r.creator, 'Unknown artist');
  const pageUrl = str(r.foreign_landing_url) || str(r.detail_url);
  const licenseLabel = license === 'cc0' ? 'CC0' : license === 'pdm' ? 'Public Domain Mark' : `CC ${license.toUpperCase()}${version ? ` ${version}` : ''}`;
  const attributionRequired = license !== 'cc0' && license !== 'pdm';
  const audioUrl = str(r.url);
  const fileType = (str(r.filetype) || /\.([a-z0-9]{2,4})(?:$|\?)/i.exec(audioUrl)?.[1] || 'mp3').toLowerCase();
  return {
    id: `openverse-${str(r.id)}`,
    title,
    creator,
    creatorUrl: str(r.creator_url) || undefined,
    durationSec: Math.round(Number(r.duration) / 100) / 10 || 0,
    genres: Array.isArray(r.genres) ? (r.genres as unknown[]).map(String) : [],
    tags: Array.isArray(r.tags) ? (r.tags as Obj[]).map((t) => str(t.name)).filter(Boolean).slice(0, 8) : [],
    license: licenseLabel,
    licenseVersion: version,
    licenseUrl: str(r.license_url) || undefined,
    attributionRequired,
    attribution: `"${title}" by ${creator} (${licenseLabel}${str(r.license_url) ? `, ${str(r.license_url)}` : ''}) ${pageUrl}`.trim(),
    source: str(r.source) || str(r.provider),
    pageUrl,
    audioUrl,
    fileType: fileType === 'mpeg' ? 'mp3' : fileType,
  };
}

const PLAYABLE = new Set(['mp3', 'ogg', 'oga', 'wav', 'flac', 'm4a', 'aac', 'opus']);

export interface MusicSearch {
  mood?: string;
  query?: string;
  minDurationSec?: number;
  maxDurationSec?: number;
  /** Only tracks that need no credit (CC0 / public domain). */
  noAttribution?: boolean;
  count?: number;
}

export function musicQuery(s: MusicSearch): string {
  const mood = s.mood ? MUSIC_MOODS.find((m) => m.id === s.mood) : undefined;
  if (s.mood && !mood) throw new Error(`Unknown mood "${s.mood}". Use one of: ${MUSIC_MOOD_IDS.join(', ')}.`);
  const words = [s.query?.trim(), mood?.keywords.slice(0, s.query ? 1 : 2).join(' ')].filter(Boolean);
  if (words.length === 0) throw new Error('Give a mood or a query.');
  return words.join(' ');
}

const OPENVERSE = 'https://api.openverse.org/v1/audio/';
const cache = new Map<string, MusicTrack>();

export function filterTracks(tracks: MusicTrack[], s: MusicSearch): MusicTrack[] {
  return tracks.filter((t) => {
    if (!t.audioUrl || !PLAYABLE.has(t.fileType)) return false;
    if (s.noAttribution && t.attributionRequired) return false;
    if (s.minDurationSec && t.durationSec && t.durationSec < s.minDurationSec) return false;
    if (s.maxDurationSec && t.durationSec > s.maxDurationSec) return false;
    return true;
  });
}

export async function searchMusic(s: MusicSearch, fetcher: FetchLike = defaultFetch) {
  const n = Math.max(1, Math.min(20, s.count ?? 6));
  const q = musicQuery(s);
  const licenses = s.noAttribution ? 'cc0,pdm' : SAFE_LICENSES.join(',');
  const url = `${OPENVERSE}?q=${encodeURIComponent(q)}&license=${licenses}&category=music&page_size=${Math.min(50, n * 4)}`;
  let data: { results?: Obj[] };
  try {
    data = (await getJson(fetcher, url)) as { results?: Obj[] };
  } catch (err) {
    throw new Error(`Could not reach the free music library (Openverse): ${err instanceof Error ? err.message : String(err)}`);
  }
  const tracks = filterTracks((data.results ?? []).map(parseOpenverseTrack), s).slice(0, n);
  for (const t of tracks) cache.set(t.id, t);
  return {
    query: q,
    results: tracks.map(({ audioUrl: _a, ...t }) => t),
    note:
      tracks.length === 0
        ? 'Nothing matched. Try another mood, fewer words, or drop the duration limits.'
        : 'All tracks are free to use in any video. When attributionRequired is true, put the attribution line in the video description (get_credits gives the full list).',
  };
}

export async function lookupMusic(id: string, fetcher: FetchLike = defaultFetch): Promise<MusicTrack> {
  const hit = cache.get(id);
  if (hit) return hit;
  const m = /^openverse-([0-9a-f-]{36})$/i.exec(id.trim());
  if (!m) throw new Error(`"${id}" is not a music id from search_music.`);
  const track = parseOpenverseTrack((await getJson(fetcher, `${OPENVERSE}${m[1]}/`)) as Obj);
  const lic = track.license.toLowerCase();
  if (!(lic === 'cc0' || lic === 'public domain mark' || /^cc by( |$)/.test(lic))) {
    throw new Error(`${id} has license ${track.license}, which is not safe for every video. Pick another track.`);
  }
  cache.set(id, track);
  return track;
}

export function musicCredit(t: MusicTrack, file: string): AssetCredit {
  return {
    id: t.id,
    provider: `openverse/${t.source}`,
    kind: 'music',
    title: t.title,
    creator: t.creator,
    creatorUrl: t.creatorUrl,
    pageUrl: t.pageUrl,
    license: t.license,
    licenseUrl: t.licenseUrl,
    attribution: t.attribution,
    attributionRequired: t.attributionRequired,
    file,
    addedAt: new Date().toISOString(),
  };
}

export async function downloadMusic(id: string, fetcher: FetchLike = defaultFetch) {
  const track = await lookupMusic(id, fetcher);
  const name = safeFileName(`${track.title.slice(0, 50)}_${track.creator.slice(0, 30)}_${id.slice(10, 18)}.${track.fileType}`);
  const filePath = await downloadOnce(fetcher, track.audioUrl, assetDir('music', name));
  const credit = musicCredit(track, path.relative(process.cwd(), filePath));
  recordCredit(credit);
  return { track, filePath, credit };
}
