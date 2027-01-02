// Keyless CC0/CC-BY asset adapters backed by offline catalogs (or GitHub raw fallback).
// Works with zero API keys for Geo Globe Tales & Blender workflows.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ownRepos } from './repos.mjs';

// Two folders up, or this folder when the code runs inside the bundled server.js.
const here = path.dirname(fileURLToPath(import.meta.url));
const flowRoot = [path.resolve(here, '../..'), here].find((d) => fs.existsSync(path.join(d, 'library/mint-withdrawn.json'))) ?? path.resolve(here, '../..');
const VENOXAL_RAW_BASE = 'https://raw.githubusercontent.com/locianvale-eng/Venoxal-3d-library/main';

// The free-3d-models fork is public, so this source works without the (private) library too.
const MINT_RAW = 'https://raw.githubusercontent.com/locianvale-eng/free-3d-models/main/catalog.json';
// Models that Mint took back after the snapshot was made: never offered.
export const withdrawnModels = new Set(JSON.parse(fs.readFileSync(path.join(flowRoot, 'library/mint-withdrawn.json'), 'utf8')).slugs);

/** Folders that may hold a copy of the library, first the one that was named (git clones can be in lower case). */
export const catalogDirs = (env = process.env) => [
  env.VENOXAL_3D_LIBRARY && path.resolve(env.VENOXAL_3D_LIBRARY),
  path.resolve(flowRoot, '../Venoxal-3d-library'),
  path.resolve(flowRoot, '../venoxal-3d-library'),
  ownRepos(env) && path.join(ownRepos(env), 'Venoxal-3d-library'),
].filter(Boolean);
/** A file of the local copy, or null. */
const localFile = (relPath, env) => catalogDirs(env).map((dir) => path.join(dir, relPath)).find((f) => fs.existsSync(f)) ?? null;

async function getUrl(url, { f, asText }) {
  const res = await f(url, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`${url} answered HTTP ${res.status}`);
  return asText ? res.text() : res.json();
}

/** One file of the 3D library (a catalogue), from the copy on this computer, else from GitHub. */
export async function loadCatalog(relPath, { f = fetch, env = process.env, asText = false } = {}) {
  // Always honour injected mock fetch in tests; only read local disk when using global fetch.
  const local = f === fetch ? localFile(relPath, env) : null;
  if (local) {
    const raw = fs.readFileSync(local, 'utf8');
    return asText ? raw : JSON.parse(raw);
  }
  try {
    return await getUrl(`${VENOXAL_RAW_BASE}/${relPath}`, { f, asText });
  } catch (e) {
    throw new Error(`${relPath} not found: Venoxal-3d-library is a private repository, so the app needs a copy of it on this computer. Put it next to this folder (../Venoxal-3d-library) or set VENOXAL_3D_LIBRARY (${e.message})`, { cause: e });
  }
}

const wordsOf = (q) => String(q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
const matchWords = (words, ...fields) => {
  const hay = fields.flat().filter(Boolean).join(' ').toLowerCase();
  return words.every((w) => hay.includes(w));
};
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Most of these tracks are CC BY: their author must be named. Only CC0 and public domain need nothing. */
export function musicLicence(t) {
  const name = String(t.licence || t.license || ''), by = /^CC[- ]BY[- ](\d\.\d)$/i.exec(name);
  if (by) return { license: 'by', license_url: `https://creativecommons.org/licenses/by/${by[1]}/`, attribution: `"${t.title}" by ${t.artist || 'unknown'} (CC BY ${by[1]}) ${t.url}` };
  return { license: /^(cc0|pdm?\b|public)/i.test(name) ? 'cc0' : name || 'unknown' };
}

export const venoxalSources = {
  /** 4,812+ CC0 low-poly GLBs across 49 Kenney kits (vehicles, ships, trains, city, space, nature). */
  async kenney({ query, limit = 10 } = {}, opts = {}) {
    const words = wordsOf(query);
    const list = await loadCatalog('catalogs/kenney-3d.json', opts);
    return list
      .filter((k) => matchWords(words, k.kit, k.name, k.path))
      .slice(0, limit)
      .map((k) => ({
        source: 'kenney',
        type: 'model3d',
        id: `kenney-${slug(k.kit)}-${slug(k.name)}`,
        title: `${k.name} (${k.kit})`,
        creator: 'Kenney',
        source_url: 'https://github.com/shorepine/kenney',
        download_url: `https://raw.githubusercontent.com/shorepine/kenney/main/${encodeURI(k.path)}`,
        license: 'cc0',
        tags: ['model3d', slug(k.kit), slug(k.name)],
      }));
  },

  /** 991 CC0 stylized 3D models by Polygonal Mind / ToxSam. */
  async toxsam({ query, limit = 10 } = {}, opts = {}) {
    const words = wordsOf(query);
    const list = await loadCatalog('catalogs/toxsam-3d.json', opts);
    return list
      .filter((t) => t.url && matchWords(words, t.name, t.project_id, t.description, t.tags))
      .slice(0, limit)
      .map((t) => ({
        source: 'toxsam',
        type: 'model3d',
        id: `toxsam-${slug(t.id ?? t.name)}`,
        title: t.name,
        creator: 'Polygonal Mind (CC0)',
        source_url: t.url,
        download_url: t.url,
        license: 'cc0',
        tags: ['model3d', ...(Array.isArray(t.tags) ? t.tags.map(slug) : [])],
      }));
  },

  /** 8,497 CC0 GLBs by Mint (the snapshot without the 32 withdrawn ones). */
  async mint3d({ query, limit = 10 } = {}, opts = {}) {
    const words = wordsOf(query);
    const { f = fetch, env = process.env } = opts;
    const list = f === fetch && !localFile('catalogs/mintdotgg-3d.json', env) ? await getUrl(MINT_RAW, { f }) : await loadCatalog('catalogs/mintdotgg-3d.json', opts);
    return list
      .filter((m) => m.glbUrl && !withdrawnModels.has(m.slug) && matchWords(words, m.name, m.category, m.description))
      .slice(0, limit)
      .map((m) => ({
        source: 'mint3d',
        type: 'model3d',
        id: `mint3d-${slug(m.slug ?? m.name)}`,
        title: `${m.name} [${m.category}]`,
        creator: 'MintDotGG (CC0)',
        source_url: m.glbUrl,
        download_url: m.glbUrl,
        license: 'cc0',
        tags: ['model3d', slug(m.category)],
      }));
  },

  /** 7,863 CC0 sound effects (whooshes, transitions, UI, impacts, nature, crowds, engines). */
  async freesfx({ query, limit = 10 } = {}, opts = {}) {
    const words = wordsOf(query);
    const csv = await loadCatalog('catalogs/free-sfx.csv', { ...opts, asText: true });
    const out = [];
    for (const line of csv.split(/\r?\n/).slice(1)) {
      if (!line || out.length >= limit) break;
      const [p, src, cat, dur] = line.split(',');
      if (!p || !matchWords(words, p, src, cat)) continue;
      const base = path.basename(p);
      out.push({
        source: 'freesfx',
        type: 'audio',
        id: `freesfx-${slug(p.replace(/\.[^.]+$/, ''))}`,
        title: base,
        creator: 'Robj1925 Free SFX (CC0)',
        source_url: 'https://github.com/Robj1925/free-sfx-library',
        download_url: `https://raw.githubusercontent.com/Robj1925/free-sfx-library/main/${encodeURI(p)}`,
        license: 'cc0',
        duration: Number(dur) || undefined,
        tags: ['sfx', slug(cat), ...base.replace(/\.[^.]+$/, '').split(/[^a-z0-9]+/i).filter(Boolean).map(slug)],
      });
    }
    return out;
  },

  /** 936 CC0 crisp UI/documentary transition SFX (clicks, hovers, toggles, pops). */
  async uisfx({ query, limit = 10 } = {}, opts = {}) {
    const words = wordsOf(query);
    const data = await loadCatalog('catalogs/uisfx-manifest.json', opts);
    const assets = Array.isArray(data) ? data : data.assets ?? [];
    const out = [];
    for (const u of assets) {
      if (out.length >= limit) break;
      const rel = u.files?.mp3?.path || u.files?.ogg?.path;
      if (!rel || !matchWords(words, u.pack, u.cue, u.category)) continue;
      out.push({
        source: 'uisfx',
        type: 'audio',
        id: `uisfx-${slug(u.pack)}-${slug(u.cue)}`,
        title: `${u.pack} ${u.cue}`,
        creator: 'romainsimon/uisfx (CC0)',
        source_url: 'https://github.com/romainsimon/uisfx',
        download_url: `https://raw.githubusercontent.com/romainsimon/uisfx/main/packages/uisfx/${rel}`,
        license: 'cc0',
        tags: ['sfx', 'ui', slug(u.pack), slug(u.cue), slug(u.category)],
      });
    }
    return out;
  },

  /** 13,108 CC BY, CC0 and public domain instrumental tracks (AudioScape + Duru BGM). */
  async cc0music({ query, limit = 10 } = {}, opts = {}) {
    const words = wordsOf(query);
    const data = await loadCatalog('catalogs/audioscape-music.json', opts);
    const tracks = Array.isArray(data) ? data : data.tracks ?? [];
    return tracks
      .filter((t) => t.url && matchWords(words, t.title, t.moods, t.instruments))
      .slice(0, limit)
      .map((t) => ({
        source: 'cc0music',
        type: 'audio',
        id: `cc0music-${slug(t.id ?? t.title)}`,
        title: t.title,
        creator: t.artist || 'AudioScape',
        source_url: t.url,
        download_url: t.url,
        ...musicLicence(t),
        duration: Number(t.duration) || undefined,
        tags: ['music', ...(t.moods ?? []).map(slug), ...(t.instruments ?? []).map(slug)],
      }));
  },

  /** Curated starter index in Venoxal-3d-library (verified commercial-safe GLBs, SFX, music, HDRIs). */
  async venoxal3d({ query, type, limit = 10 } = {}, opts = {}) {
    const words = wordsOf(query);
    const data = await loadCatalog('assets/index.json', opts);
    const items = data.items ?? [];
    return items
      .filter((i) => (!type || i.type === type || (type === 'sfx' && i.type === 'audio')) && matchWords(words, i.id, i.title, i.tags))
      .slice(0, limit)
      .map((i) => ({
        source: 'venoxal3d',
        type: i.type,
        id: i.id,
        title: i.title,
        creator: i.creator,
        source_url: i.source_url,
        download_url: `${VENOXAL_RAW_BASE}/assets/${i.file}`,
        local_file: localFile(`assets/${i.file}`, opts.env),   // the repository is private: the copy on this computer is the way to it
        license: i.license === 'pdm' ? 'cc0' : i.license,
        attribution: i.attribution,
        tags: i.tags,
      }));
  },

  /** 1,545 CC0 low-poly GLBs across 33 Quaternius packs. */
  async quaternius({ query, limit = 10 } = {}, opts = {}) {
    const words = wordsOf(query);
    const list = await loadCatalog('catalogs/quaternius-3d.json', opts);
    return list
      .filter((q) => q.url && matchWords(words, q.pack, q.name, q.path))
      .slice(0, limit)
      .map((q) => ({
        source: 'quaternius',
        type: 'model3d',
        id: `quaternius-${slug(q.pack)}-${slug(q.name)}`,
        title: `${q.name} (${q.pack})`,
        creator: 'Quaternius (CC0)',
        source_url: 'https://github.com/trebeljahr/quaternius-showcase',
        download_url: q.url,
        license: 'cc0',
        tags: ['model3d', slug(q.pack), slug(q.name)],
      }));
  },

  /** 599 NASA Public Domain spacecraft, rover, satellite & asteroid 3D models. */
  async nasa3d({ query, limit = 10 } = {}, opts = {}) {
    const words = wordsOf(query);
    const list = await loadCatalog('catalogs/nasa-3d.json', opts);
    return list
      .filter((n) => n.url && /\.(glb|gltf)$/i.test(n.path) && matchWords(words, n.name, n.path))
      .slice(0, limit)
      .map((n) => ({
        source: 'nasa3d',
        type: 'model3d',
        id: `nasa3d-${slug(n.name)}`,
        title: `${n.name} [NASA]`,
        creator: 'NASA 3D Resources',
        source_url: 'https://github.com/nasa/NASA-3D-Resources',
        download_url: n.url,
        license: 'cc0',
        tags: ['model3d', 'nasa', 'space', slug(n.name)],
      }));
  },
};

/** Sync curated assets/index.json items from local ../Venoxal-3d-library or GitHub raw fallback into library/. */
export async function syncVenoxal({ libDir = path.join(flowRoot, 'library'), f = fetch, env = process.env } = {}) {
  const localRoot = catalogDirs(env).find((d) => fs.existsSync(path.join(d, 'assets/index.json')));
  const srcIndex = await loadCatalog('assets/index.json', { f, env });
  const flowIdxFile = path.join(libDir, 'index.json');
  const flowIdx = fs.existsSync(flowIdxFile) ? JSON.parse(fs.readFileSync(flowIdxFile, 'utf8')) : { version: 1, items: [] };
  const byId = new Map(flowIdx.items.map((x) => [x.id, x]));
  let synced = 0;

  for (const it of srcIndex.items ?? []) {
    const sub = it.type === 'audio' ? (it.tags?.includes('music') ? 'music' : 'sfx') : it.type;
    const rel = `media/${sub}/${path.basename(it.file)}`;
    const dst = path.join(libDir, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    if (localRoot && fs.existsSync(path.join(localRoot, 'assets', it.file))) {
      fs.copyFileSync(path.join(localRoot, 'assets', it.file), dst);
    } else if (!fs.existsSync(dst)) {
      const r = await f(`${VENOXAL_RAW_BASE}/assets/${it.file}`, { signal: AbortSignal.timeout(60000) });
      if (!r.ok) throw new Error(`Failed to fetch ${it.file}: HTTP ${r.status}`);
      fs.writeFileSync(dst, Buffer.from(await r.arrayBuffer()));
    }
    byId.set(it.id, { ...it, file: rel });
    synced++;
  }
  flowIdx.items = [...byId.values()];
  fs.writeFileSync(flowIdxFile, JSON.stringify(flowIdx, null, 2) + '\n');
  return { synced, total: flowIdx.items.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv.includes('--sync')) {
  const res = await syncVenoxal();
  console.log(`Synced ${res.synced} Venoxal-3d-library assets (library total: ${res.total})`);
}
