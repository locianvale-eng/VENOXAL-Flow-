/**
 * Free, copyright-safe music picked by mood. Searches Openverse
 * (https://openverse.org, run by WordPress.org), which indexes openly licensed
 * music from Jamendo, Free Music Archive, ccMixter, Wikimedia and more. No
 * account or key is needed. Only licenses that allow use in any video,
 * including monetised ones, are asked for: CC0, Public Domain Mark and CC BY
 * (credit the artist). Each track's license is kept in media/credits.json.
 * Openverse allows few searches a day per internet address, so when it refuses
 * or cannot be reached, Freesound is searched instead (free key FREESOUND_API_KEY).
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
const FREESOUND = 'https://freesound.org/apiv2';
const FREESOUND_FIELDS = 'id,name,url,previews,license,username,duration,tags';
const cache = new Map<string, MusicTrack>();

const freesoundKey = () => {
  const v = process.env.FREESOUND_API_KEY?.trim();
  return v && !v.startsWith('MY_') ? v : null;
};

/** The key goes in a header, so it can never show up in an address or an error text. */
const freesoundGet = (fetcher: FetchLike, path: string, key: string) =>
  getJson(fetcher, `${FREESOUND}${path}`, { Authorization: `Token ${key}` });

/** One Freesound sound as a music track. The high quality MP3 preview is used: originals need a login. */
export function parseFreesoundTrack(r: Obj): MusicTrack {
  const licenseUrl = str(r.license);
  const m = /creativecommons\.org\/(?:licenses\/([a-z-]+)|publicdomain\/(zero))\/([\d.]+)/i.exec(licenseUrl);
  const cc0 = !!m?.[2];
  const license = cc0 ? 'CC0' : m?.[1] ? `CC ${m[1].toUpperCase()} ${m[3]}` : licenseUrl || 'unknown';
  const title = str(r.name, 'Untitled');
  const creator = str(r.username, 'Unknown artist');
  const pageUrl = str(r.url);
  return {
    id: `freesound-${Number(r.id)}`,
    title,
    creator,
    creatorUrl: r.username ? `https://freesound.org/people/${encodeURIComponent(creator)}/` : undefined,
    durationSec: Math.round((Number(r.duration) || 0) * 10) / 10,
    genres: [],
    tags: Array.isArray(r.tags) ? (r.tags as unknown[]).map(String).slice(0, 8) : [],
    license,
    licenseVersion: m?.[3],
    licenseUrl: licenseUrl || undefined,
    attributionRequired: !cc0,
    attribution: `"${title}" by ${creator} (${license}, ${licenseUrl}) ${pageUrl}`,
    source: 'freesound',
    pageUrl,
    audioUrl: str((r.previews as Obj | undefined)?.['preview-hq-mp3']),
    fileType: 'mp3',
  };
}

const isSafe = (license: string) => /^(cc0|public domain mark|cc by( [\d.]+)?)$/i.test(license);

async function searchFreesound(s: MusicSearch, n: number, fetcher: FetchLike, key: string): Promise<MusicTrack[]> {
  const mood = MUSIC_MOODS.find((m) => m.id === s.mood);
  // Freesound needs every word to match, so one search word plus the tag "music" finds more than the full mood phrase.
  const query = s.query?.trim() || mood?.keywords[0] || '';
  const license = s.noAttribution ? '"Creative Commons 0"' : '("Creative Commons 0" OR "Attribution")';
  const filter = `tag:music duration:[${s.minDurationSec ?? 20} TO ${s.maxDurationSec ?? 900}] license:${license}`;
  const q = new URLSearchParams({ query, filter, fields: FREESOUND_FIELDS, page_size: String(Math.min(50, n * 4)) });
  const data = (await freesoundGet(fetcher, `/search/text/?${q}`, key)) as { results?: Obj[] };
  return filterTracks((data.results ?? []).map(parseFreesoundTrack), s).filter((t) => isSafe(t.license));
}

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
  let tracks: MusicTrack[];
  let from = '';
  try {
    const data = (await getJson(fetcher, url)) as { results?: Obj[] };
    tracks = filterTracks((data.results ?? []).map(parseOpenverseTrack), s).slice(0, n);
  } catch (err) {
    const why = `Could not reach the free music library (Openverse): ${err instanceof Error ? err.message : String(err)}`;
    const key = freesoundKey();
    if (!key) throw new Error(`${why} Openverse allows only a few searches a day; with a free FREESOUND_API_KEY music is searched on Freesound instead.`);
    try {
      tracks = (await searchFreesound(s, n, fetcher, key)).slice(0, n);
    } catch (e) {
      throw new Error(`${why} Freesound did not work either: ${e instanceof Error ? e.message : String(e)}`);
    }
    from = ' Openverse was not available, so these come from Freesound.';
  }
  for (const t of tracks) cache.set(t.id, t);
  return {
    query: q,
    results: tracks.map(({ audioUrl: _a, ...t }) => t),
    note:
      tracks.length === 0
        ? 'Nothing matched. Try another mood, fewer words, or drop the duration limits.'
        : `All tracks are free to use in any video. When attributionRequired is true, put the attribution line in the video description (get_credits gives the full list).${from}`,
  };
}

export async function lookupMusic(id: string, fetcher: FetchLike = defaultFetch): Promise<MusicTrack> {
  const hit = cache.get(id);
  if (hit) return hit;
  const fsId = /^freesound-(\d+)$/.exec(id.trim());
  if (fsId) {
    const key = freesoundKey();
    if (!key) throw new Error('FREESOUND_API_KEY is not set, so this Freesound track cannot be downloaded.');
    const track = parseFreesoundTrack((await freesoundGet(fetcher, `/sounds/${fsId[1]}/?fields=${FREESOUND_FIELDS}`, key)) as Obj);
    if (!isSafe(track.license)) throw new Error(`${id} has license ${track.license}, which is not safe for every video. Pick another track.`);
    cache.set(id, track);
    return track;
  }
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
    provider: t.id.startsWith('freesound-') ? 'freesound' : `openverse/${t.source}`,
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
  const name = safeFileName(`${track.title.slice(0, 50)}_${track.creator.slice(0, 30)}_${id.replace(/^[a-z]+-/, '').slice(0, 8)}.${track.fileType}`);
  const filePath = await downloadOnce(fetcher, track.audioUrl, assetDir('music', name));
  const credit = musicCredit(track, path.relative(process.cwd(), filePath));
  recordCredit(credit);
  return { track, filePath, credit };
}
