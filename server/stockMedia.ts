/**
 * Free stock clips and photos from Pexels and Pixabay. Both are free with a
 * free account: put PEXELS_API_KEY and/or PIXABAY_API_KEY in .env (see
 * README "Free stock media and music"). Search results are remembered so a
 * later add can download them; unknown ids are looked up again by id.
 */
import path from 'path';
import { assetDir, defaultFetch, downloadOnce, getJson, recordCredit, safeFileName, type AssetCredit, type FetchLike } from './freeAssets';

export type StockProvider = 'pexels' | 'pixabay';
export type StockKind = 'video' | 'photo';
export type Orientation = 'any' | 'landscape' | 'portrait' | 'square';
export type StockQuality = 'sd' | 'hd' | 'full_hd' | '4k';

export interface StockFile {
  url: string;
  width: number;
  height: number;
  ext: string;
}

export interface StockItem {
  id: string;
  provider: StockProvider;
  kind: StockKind;
  title: string;
  width: number;
  height: number;
  durationSec?: number;
  thumbnailUrl?: string;
  pageUrl: string;
  creator: string;
  creatorUrl?: string;
  files: StockFile[];
}

export const STOCK_LICENSES: Record<StockProvider, { name: string; url: string }> = {
  pexels: { name: 'Pexels License (free, no attribution required)', url: 'https://www.pexels.com/license/' },
  pixabay: { name: 'Pixabay Content License (free, no attribution required)', url: 'https://pixabay.com/service/license-summary/' },
};

const KEY_ENV: Record<StockProvider, string> = { pexels: 'PEXELS_API_KEY', pixabay: 'PIXABAY_API_KEY' };

export function stockKey(provider: StockProvider): string | null {
  const v = process.env[KEY_ENV[provider]]?.trim();
  return v ? v : null;
}

export function configuredProviders(): StockProvider[] {
  return (['pexels', 'pixabay'] as StockProvider[]).filter((p) => stockKey(p));
}

export const NO_KEY_HELP =
  'No stock media key is set up. The owner adds a free key once: make a free account at https://www.pexels.com/api/ ' +
  'and/or https://pixabay.com/api/docs/, then put PEXELS_API_KEY=... and/or PIXABAY_API_KEY=... in the .env file next to package.json ' +
  'and restart `npm run dev` (steps in README, "Free stock media and music"). Never ask for the key in chat.';

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d);
const extFromUrl = (url: string, fallback: string) => {
  const m = /\.([a-z0-9]{2,4})(?:$|\?)/i.exec(new URL(url, 'https://x').pathname);
  return (m?.[1] ?? fallback).toLowerCase();
};

// ---------------------------------------------------------------- parsing

type Obj = Record<string, unknown>;

export function parsePexelsVideo(v: Obj): StockItem {
  const user = (v.user ?? {}) as Obj;
  const files = (Array.isArray(v.video_files) ? (v.video_files as Obj[]) : [])
    .filter((f) => str(f.link) && (str(f.file_type) === 'video/mp4' || /\.mp4/i.test(str(f.link))))
    .map((f) => ({ url: str(f.link), width: num(f.width), height: num(f.height), ext: 'mp4' }));
  const slug = str(v.url).split('/').filter(Boolean).pop() ?? '';
  return {
    id: `pexels-video-${v.id}`,
    provider: 'pexels',
    kind: 'video',
    title: slug.replace(/-\d+$/, '').replace(/-/g, ' ') || `Pexels video ${v.id}`,
    width: num(v.width),
    height: num(v.height),
    durationSec: num(v.duration),
    thumbnailUrl: str(v.image) || undefined,
    pageUrl: str(v.url),
    creator: str(user.name, 'Pexels creator'),
    creatorUrl: str(user.url) || undefined,
    files,
  };
}

export function parsePexelsPhoto(p: Obj): StockItem {
  const src = (p.src ?? {}) as Obj;
  const w = num(p.width);
  const h = num(p.height);
  const files: StockFile[] = [];
  const original = str(src.original);
  if (original) files.push({ url: original, width: w, height: h, ext: extFromUrl(original, 'jpg') });
  const large2x = str(src.large2x);
  if (large2x && w > 0) {
    const scale = Math.min(1, 1880 / w);
    files.push({ url: large2x, width: Math.round(w * scale), height: Math.round(h * scale), ext: 'jpg' });
  }
  return {
    id: `pexels-photo-${p.id}`,
    provider: 'pexels',
    kind: 'photo',
    title: str(p.alt) || `Pexels photo ${p.id}`,
    width: w,
    height: h,
    thumbnailUrl: str(src.medium) || str(src.small) || undefined,
    pageUrl: str(p.url),
    creator: str(p.photographer, 'Pexels photographer'),
    creatorUrl: str(p.photographer_url) || undefined,
    files,
  };
}

export function parsePixabayVideo(v: Obj): StockItem {
  const sizes = (v.videos ?? {}) as Record<string, Obj>;
  const files = ['large', 'medium', 'small', 'tiny']
    .map((k) => sizes[k])
    .filter((f): f is Obj => !!f && !!str(f.url))
    .map((f) => ({ url: str(f.url), width: num(f.width), height: num(f.height), ext: 'mp4' }));
  const best = files[0];
  const thumb = str(sizes.medium?.thumbnail) || str(sizes.small?.thumbnail) || (v.picture_id ? `https://i.vimeocdn.com/video/${v.picture_id}_640x360.jpg` : '');
  return {
    id: `pixabay-video-${v.id}`,
    provider: 'pixabay',
    kind: 'video',
    title: str(v.tags) || `Pixabay video ${v.id}`,
    width: best?.width ?? 0,
    height: best?.height ?? 0,
    durationSec: num(v.duration),
    thumbnailUrl: thumb || undefined,
    pageUrl: str(v.pageURL),
    creator: str(v.user, 'Pixabay creator'),
    creatorUrl: v.user && v.user_id ? `https://pixabay.com/users/${v.user}-${v.user_id}/` : undefined,
    files,
  };
}

export function parsePixabayPhoto(p: Obj): StockItem {
  const w = num(p.imageWidth);
  const h = num(p.imageHeight);
  const files: StockFile[] = [];
  const large = str(p.largeImageURL);
  if (large && w > 0) {
    const scale = Math.min(1, 1280 / Math.max(w, h));
    files.push({ url: large, width: Math.round(w * scale), height: Math.round(h * scale), ext: extFromUrl(large, 'jpg') });
  }
  const web = str(p.webformatURL);
  if (web) files.push({ url: web, width: num(p.webformatWidth, 640), height: num(p.webformatHeight, 427), ext: extFromUrl(web, 'jpg') });
  return {
    id: `pixabay-photo-${p.id}`,
    provider: 'pixabay',
    kind: 'photo',
    title: str(p.tags) || `Pixabay photo ${p.id}`,
    width: w,
    height: h,
    thumbnailUrl: str(p.previewURL) || web || undefined,
    pageUrl: str(p.pageURL),
    creator: str(p.user, 'Pixabay creator'),
    creatorUrl: p.user && p.user_id ? `https://pixabay.com/users/${p.user}-${p.user_id}/` : undefined,
    files,
  };
}

// ---------------------------------------------------------------- choosing

export function orientationOf(w: number, h: number): Exclude<Orientation, 'any'> {
  if (!w || !h) return 'landscape';
  const r = w / h;
  if (r > 1.15) return 'landscape';
  if (r < 0.87) return 'portrait';
  return 'square';
}

const SHORT_SIDE: Record<StockQuality, number> = { sd: 720, hd: 1080, full_hd: 1080, '4k': 2160 };

/** Largest file whose short side fits the quality; else the smallest one. */
export function pickFile(item: StockItem, quality: StockQuality = 'hd'): StockFile | null {
  if (item.files.length === 0) return null;
  const limit = SHORT_SIDE[quality];
  const short = (f: StockFile) => Math.min(f.width || 0, f.height || 0) || Math.max(f.width, f.height);
  const sorted = [...item.files].sort((a, b) => short(b) - short(a));
  return sorted.find((f) => short(f) <= limit) ?? sorted[sorted.length - 1];
}

// ---------------------------------------------------------------- search

export interface StockSearch {
  query: string;
  kind: StockKind;
  provider?: StockProvider | 'all';
  orientation?: Orientation;
  minDurationSec?: number;
  maxDurationSec?: number;
  count?: number;
}

const cache = new Map<string, StockItem>();

function pexelsOrientation(o: Orientation): string {
  return o === 'any' ? '' : `&orientation=${o}`;
}

async function searchPexels(f: FetchLike, key: string, s: StockSearch, n: number): Promise<StockItem[]> {
  const q = encodeURIComponent(s.query);
  const o = pexelsOrientation(s.orientation ?? 'any');
  if (s.kind === 'video') {
    let url = `https://api.pexels.com/videos/search?query=${q}&per_page=${Math.min(80, n * 2)}${o}`;
    if (s.minDurationSec) url += `&min_duration=${Math.floor(s.minDurationSec)}`;
    if (s.maxDurationSec) url += `&max_duration=${Math.ceil(s.maxDurationSec)}`;
    const data = (await getJson(f, url, { Authorization: key })) as { videos?: Obj[] };
    return (data.videos ?? []).map(parsePexelsVideo);
  }
  const data = (await getJson(f, `https://api.pexels.com/v1/search?query=${q}&per_page=${Math.min(80, n * 2)}${o}`, { Authorization: key })) as {
    photos?: Obj[];
  };
  return (data.photos ?? []).map(parsePexelsPhoto);
}

async function searchPixabay(f: FetchLike, key: string, s: StockSearch, n: number): Promise<StockItem[]> {
  const q = encodeURIComponent(s.query.slice(0, 100));
  const per = Math.max(3, Math.min(200, n * 3));
  if (s.kind === 'video') {
    const data = (await getJson(f, `https://pixabay.com/api/videos/?key=${encodeURIComponent(key)}&q=${q}&per_page=${per}&safesearch=true`)) as { hits?: Obj[] };
    return (data.hits ?? []).map(parsePixabayVideo);
  }
  const o = s.orientation === 'landscape' ? '&orientation=horizontal' : s.orientation === 'portrait' ? '&orientation=vertical' : '';
  const data = (await getJson(f, `https://pixabay.com/api/?key=${encodeURIComponent(key)}&q=${q}&image_type=photo&per_page=${per}&safesearch=true${o}`)) as {
    hits?: Obj[];
  };
  return (data.hits ?? []).map(parsePixabayPhoto);
}

export function filterResults(items: StockItem[], s: StockSearch): StockItem[] {
  return items.filter((it) => {
    if (it.files.length === 0) return false;
    if (s.orientation && s.orientation !== 'any' && orientationOf(it.width, it.height) !== s.orientation) return false;
    if (it.kind === 'video') {
      const d = it.durationSec ?? 0;
      if (s.minDurationSec && d < s.minDurationSec) return false;
      if (s.maxDurationSec && d > s.maxDurationSec) return false;
    }
    return true;
  });
}

/** Alternates providers so both get a fair share of the results. */
export function interleave<T>(lists: T[][], limit: number): T[] {
  const out: T[] = [];
  for (let i = 0; out.length < limit && lists.some((l) => i < l.length); i++) {
    for (const l of lists) if (i < l.length && out.length < limit) out.push(l[i]);
  }
  return out;
}

export async function searchStock(s: StockSearch, fetcher: FetchLike = defaultFetch) {
  const n = Math.max(1, Math.min(30, s.count ?? 8));
  const wanted: StockProvider[] = !s.provider || s.provider === 'all' ? ['pexels', 'pixabay'] : [s.provider];
  const usable = wanted.filter((p) => stockKey(p));
  if (usable.length === 0) {
    if (s.provider && s.provider !== 'all') throw new Error(`${KEY_ENV[s.provider]} is not set. ${NO_KEY_HELP}`);
    throw new Error(NO_KEY_HELP);
  }
  const errors: string[] = [];
  const lists = await Promise.all(
    usable.map((p) =>
      (p === 'pexels' ? searchPexels(fetcher, stockKey(p)!, s, n) : searchPixabay(fetcher, stockKey(p)!, s, n))
        .then((items) => filterResults(items, s))
        .catch((err: unknown) => {
          errors.push(`${p}: ${err instanceof Error ? err.message : String(err)}`);
          return [] as StockItem[];
        })
    )
  );
  if (lists.every((l) => l.length === 0) && errors.length === usable.length) throw new Error(errors.join(' | '));
  const results = interleave(lists, n);
  for (const r of results) cache.set(r.id, r);
  return {
    results: results.map((r) => ({
      id: r.id,
      provider: r.provider,
      kind: r.kind,
      title: r.title,
      width: r.width,
      height: r.height,
      orientation: orientationOf(r.width, r.height),
      durationSec: r.durationSec,
      thumbnailUrl: r.thumbnailUrl,
      creator: r.creator,
      pageUrl: r.pageUrl,
    })),
    providersSearched: usable,
    providersWithoutKey: wanted.filter((p) => !stockKey(p)),
    errors: errors.length ? errors : undefined,
  };
}

export function parseStockId(id: string): { provider: StockProvider; kind: StockKind; num: string } | null {
  const m = /^(pexels|pixabay)-(video|photo)-(\d+)$/.exec(id.trim());
  return m ? { provider: m[1] as StockProvider, kind: m[2] as StockKind, num: m[3] } : null;
}

export async function lookupStock(id: string, fetcher: FetchLike = defaultFetch): Promise<StockItem> {
  const hit = cache.get(id);
  if (hit) return hit;
  const p = parseStockId(id);
  if (!p) throw new Error(`"${id}" is not a stock id from search_stock_media (like "pexels-video-123").`);
  const key = stockKey(p.provider);
  if (!key) throw new Error(`${KEY_ENV[p.provider]} is not set. ${NO_KEY_HELP}`);
  let item: StockItem | undefined;
  if (p.provider === 'pexels') {
    const url = p.kind === 'video' ? `https://api.pexels.com/videos/videos/${p.num}` : `https://api.pexels.com/v1/photos/${p.num}`;
    const data = (await getJson(fetcher, url, { Authorization: key })) as Obj;
    item = p.kind === 'video' ? parsePexelsVideo(data) : parsePexelsPhoto(data);
  } else {
    const base = p.kind === 'video' ? 'https://pixabay.com/api/videos/' : 'https://pixabay.com/api/';
    const data = (await getJson(fetcher, `${base}?key=${encodeURIComponent(key)}&id=${p.num}`)) as { hits?: Obj[] };
    const hitObj = data.hits?.[0];
    if (hitObj) item = p.kind === 'video' ? parsePixabayVideo(hitObj) : parsePixabayPhoto(hitObj);
  }
  if (!item || item.files.length === 0) throw new Error(`Could not find ${id}.`);
  cache.set(id, item);
  return item;
}

export function stockCredit(item: StockItem, file: string): AssetCredit {
  const lic = STOCK_LICENSES[item.provider];
  const site = item.provider === 'pexels' ? 'Pexels' : 'Pixabay';
  const what = item.kind === 'video' ? 'Video' : 'Photo';
  return {
    id: item.id,
    provider: item.provider,
    kind: item.kind,
    title: item.title,
    creator: item.creator,
    creatorUrl: item.creatorUrl,
    pageUrl: item.pageUrl,
    license: lic.name,
    licenseUrl: lic.url,
    attribution: `${what} by ${item.creator} on ${site}: ${item.pageUrl}`,
    attributionRequired: false,
    file,
    addedAt: new Date().toISOString(),
  };
}

/** Downloads a stock item (once) into media/stock and records its credit. */
export async function downloadStock(id: string, quality: StockQuality = 'hd', fetcher: FetchLike = defaultFetch) {
  const item = await lookupStock(id, fetcher);
  const file = pickFile(item, quality);
  if (!file) throw new Error(`${id} has no downloadable file.`);
  const short = Math.min(file.width, file.height) || Math.max(file.width, file.height);
  const name = safeFileName(`${item.id}_${short ? `${short}p` : 'file'}_${item.title.slice(0, 40)}.${file.ext}`);
  const filePath = await downloadOnce(fetcher, file.url, assetDir('stock', name));
  const credit = stockCredit(item, path.relative(process.cwd(), filePath));
  recordCredit(credit);
  return { item, file, filePath, credit };
}
