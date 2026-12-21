// library.mjs import-zip: unpack a zip of assets (GLB, OGG, Opus, WebP, ...) and record each file with its licence + credit.
// licenses.json: {"file.glb": {"name": "...", "author": "...", "license": "CC-BY-4.0", "url": "https://...", "credit": "full credit line"}}
// Keys match the file name (or its path inside the zip, or its tail like "mood/file.opus"). Without --licenses, licenses.json /
// credits.json inside the zip are used. Folder names become tags (see folderTags). Files without an entry, or with NC/ND/unknown licences, are skipped.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { TYPES, classifyLicense } from './library.mjs';

const TYPE_BY_EXT = { '.glb': 'model3d', '.gltf': 'model3d', '.ogg': 'audio', '.opus': 'audio', '.mp3': 'audio', '.wav': 'audio', '.m4a': 'audio', '.flac': 'audio',
  '.webp': 'image', '.png': 'image', '.jpg': 'image', '.jpeg': 'image', '.mp4': 'video', '.webm': 'video', '.mov': 'video' };

function unzip(zip, dir) {
  const tries = [['unzip', ['-q', '-o', zip, '-d', dir]], ['tar', ['-xf', zip, '-C', dir]],
    ['python3', ['-I', '-c', 'import sys,zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])', zip, dir]]];
  for (const [cmd, args] of tries) if (spawnSync(cmd, args, { stdio: 'ignore' }).status === 0) return;
  throw new Error('could not unpack the zip (needs unzip, bsdtar or python3)');
}
// C3: folder names become tags. Sound-effect words -> ['sfx', word]; anything else on an audio file -> ['music', mood]
// (an audio file <= 6 s outside a known folder counts as sfx). A top folder literally named sfx/music only sets the role.
export const SFX_WORDS = new Set(['sfx', 'whoosh', 'whooshes', 'swoosh', 'swooshes', 'pop', 'pops', 'click', 'clicks', 'tick', 'ticks', 'hit', 'hits', 'impact', 'impacts', 'riser', 'risers',
  'ding', 'dings', 'splash', 'splashes', 'boom', 'booms', 'thud', 'thuds', 'transition', 'transitions', 'ui', 'typing', 'keyboard', 'bell', 'bells', 'swipe', 'swipes', 'glitch', 'glitches', 'ambience', 'foley']);
const singular = (w) => ({ whooshes: 'whoosh', swooshes: 'swoosh', pops: 'pop', clicks: 'click', ticks: 'tick', hits: 'hit', impacts: 'impact', risers: 'riser', dings: 'ding', splashes: 'splash',
  booms: 'boom', thuds: 'thud', transitions: 'transition', bells: 'bell', swipes: 'swipe', glitches: 'glitch' })[w] ?? w;
export function audioDuration(f) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' });
  const d = Number(r.stdout); return Number.isFinite(d) && d > 0 ? +d.toFixed(2) : undefined;
}
export function folderTags(rel, type, dur, meta = {}) {
  const dirs = rel.split('/').slice(0, -1).map((d) => d.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')).filter(Boolean);
  const tags = new Set((meta.tags ?? []).map(String));
  if (meta.mood) for (const m of [].concat(meta.mood)) tags.add(String(m).toLowerCase());
  if (type !== 'audio') { dirs.forEach((d) => tags.add(d)); return [...tags]; }
  let role = dirs.includes('sfx') || dirs.some((d) => SFX_WORDS.has(d)) ? 'sfx' : dirs.includes('music') || meta.mood ? 'music' : dur != null && dur <= 6 ? 'sfx' : 'music';
  tags.add(role);
  for (const d of dirs) if (d !== 'sfx' && d !== 'music' && d !== 'audio' && d !== 'sounds') tags.add(role === 'sfx' ? singular(d) : d);
  return [...tags];
}
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const slug = (s) => s.toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function importZip(lib, zipFile, licenses, { prefix, allowSa = false } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vz-'));
  const added = [], skipped = [];
  try {
    unzip(path.resolve(zipFile), tmp);
    // licences: the given file, else licenses.json / credits.json inside the zip (any folder). Music packs use
    // credits.json {"mood/file.opus": {title, mood, license, credit}}: title -> name, mood -> tag.
    if (!licenses) {
      const inZip = walk(tmp).filter((f) => /(licen[cs]es?|credits)\.json$/i.test(path.basename(f)));
      if (!inZip.length) throw new Error('no --licenses file given and no licenses.json / credits.json inside the zip');
      licenses = Object.assign({}, ...inZip.map((f) => JSON.parse(fs.readFileSync(f, 'utf8'))));
    }
    const byName = Object.fromEntries(Object.entries(licenses).map(([k, v]) => [k.replace(/\\/g, '/').toLowerCase(), { ...v, name: v.name ?? v.title, author: v.author ?? v.artist }]));
    for (const f of walk(tmp)) {
      const rel = path.relative(tmp, f).replace(/\\/g, '/'), base = path.basename(f), ext = path.extname(f).toLowerCase();
      if (base.startsWith('.') || rel.startsWith('__MACOSX/') || /(licen[cs]es?|credits)\.json$/i.test(base)) continue;
      const type = TYPE_BY_EXT[ext]; if (!type || !TYPES.includes(type)) { skipped.push(`${rel}: unsupported type`); continue; }
      const relKey = rel.toLowerCase(), meta = byName[relKey] ?? byName[base.toLowerCase()] ?? Object.entries(byName).find(([k]) => relKey.endsWith('/' + k))?.[1];
      if (!meta?.license) { skipped.push(`${rel}: no licence entry in licenses.json`); continue; }
      const lic = classifyLicense(meta.license);
      if (lic.risk === 'blocked') { skipped.push(`${rel}: licence "${meta.license}" is NC/ND/unknown`); continue; }
      if (lic.risk === 'share-alike' && !allowSa) { skipped.push(`${rel}: share-alike licence (use --allow-sa)`); continue; }
      if (lic.attribution_required && !meta.credit && !meta.author) { skipped.push(`${rel}: ${meta.license} needs "credit" or "author"`); continue; }
      const dur = type === 'audio' || type === 'video' ? audioDuration(f) : undefined;
      const tags = folderTags(rel, type, dur, meta);
      const id = (prefix ? slug(prefix) + '-' : '') + (tags.includes('sfx') || tags.includes('music') ? `${tags.includes('sfx') ? 'sfx' : 'music'}-` : '') + slug(base);
      const dest = `media/${type}/${id}${ext}`;
      fs.mkdirSync(path.dirname(path.join(lib.root, dest)), { recursive: true });
      fs.copyFileSync(f, path.join(lib.root, dest));
      added.push(lib.add({ id, type, title: meta.name || base, file: dest, license: meta.license, source: `import-zip:${path.basename(zipFile)}`,
        source_url: meta.url, creator: meta.author, tags, duration: dur,
        attribution: meta.credit || (/incompetech|kevin macleod/i.test(`${meta.author ?? ''} ${meta.url ?? ''}`) ? `Music: "${meta.name || base}" by Kevin MacLeod (incompetech.com) — Licensed under Creative Commons: By Attribution 4.0 License — http://creativecommons.org/licenses/by/4.0/` : undefined) || (lic.attribution_required ? `"${meta.name || base}" by ${meta.author} (${meta.license})${meta.url ? ' ' + meta.url : ''}` : undefined) }));
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  return { added, skipped };
}
