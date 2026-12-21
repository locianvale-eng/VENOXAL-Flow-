// library.mjs import-zip: unpack a zip of assets (GLB, OGG, Opus, WebP, ...) and record each file with its licence + credit.
// licenses.json: {"file.glb": {"name": "...", "author": "...", "license": "CC-BY-4.0", "url": "https://...", "credit": "full credit line"}}
// Keys match the file name (or its path inside the zip). Files without an entry, or with NC/ND/unknown licences, are skipped.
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
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const SFX_WORDS = /^(sfx|sound-?effects?|whoosh(es)?|swoosh|swish|pop|click|tick|thud|boom|ding|riser|splash|hit|impact|stinger|transition|ui|glitch|zap|beep|clap|snap|rumble)$/i;
export const audioSeconds = (f) => { const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' }); const d = parseFloat(r.stdout); return Number.isFinite(d) ? +d.toFixed(2) : undefined; };
/** tags from the folder path: sfx-looking folder (whoosh/, pop/, sfx/...) -> [sfx, <folder>], any other audio folder (mysterious/, epic/) -> [music, <folder>] */
function folderTags(rel, type) {
  const dirs = rel.split('/').slice(0, -1).filter((d) => d && !/^(audio|sounds?|music|assets?|files?)$/i.test(d)).map((d) => d.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
  if (type !== 'audio') return dirs;
  const sfx = dirs.some((d) => SFX_WORDS.test(d)) || /(^|\/)(sfx|sound-?effects?)\//i.test(rel);
  return [sfx ? 'sfx' : 'music', ...dirs];
}
const slug = (s) => s.toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function importZip(lib, zipFile, licenses, { prefix, allowSa = false } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vz-'));
  const added = [], skipped = [];
  try {
    unzip(path.resolve(zipFile), tmp);
    const byName = Object.fromEntries(Object.entries(licenses).map(([k, v]) => [k.replace(/\\/g, '/').toLowerCase(), v]));
    for (const f of walk(tmp)) {
      const rel = path.relative(tmp, f).replace(/\\/g, '/'), base = path.basename(f), ext = path.extname(f).toLowerCase();
      if (base.startsWith('.') || rel.startsWith('__MACOSX/') || /licen[cs]es?\.json$/i.test(base)) continue;
      const type = TYPE_BY_EXT[ext]; if (!type || !TYPES.includes(type)) { skipped.push(`${rel}: unsupported type`); continue; }
      const meta = byName[rel.toLowerCase()] ?? byName[base.toLowerCase()];
      if (!meta?.license) { skipped.push(`${rel}: no licence entry in licenses.json`); continue; }
      const lic = classifyLicense(meta.license);
      if (lic.risk === 'blocked') { skipped.push(`${rel}: licence "${meta.license}" is NC/ND/unknown`); continue; }
      if (lic.risk === 'share-alike' && !allowSa) { skipped.push(`${rel}: share-alike licence (use --allow-sa)`); continue; }
      if (lic.attribution_required && !meta.credit && !meta.author && !meta.artist) { skipped.push(`${rel}: ${meta.license} needs "credit" or "author"`); continue; }
      const id = (prefix ? slug(prefix) + '-' : '') + slug(base);
      const dest = `media/${type}/${id}${ext}`;
      fs.mkdirSync(path.dirname(path.join(lib.root, dest)), { recursive: true });
      fs.copyFileSync(f, path.join(lib.root, dest));
      const tags = [...new Set([...folderTags(rel, type), ...(meta.tags ?? []), ...(meta.mood ? ['music', String(meta.mood).toLowerCase()] : [])])];
      added.push(lib.add({ id, type, title: meta.name || meta.title || base, file: dest, license: meta.license, source: `import-zip:${path.basename(zipFile)}`,
        source_url: meta.url, creator: meta.author ?? meta.artist, tags, ...(type === 'audio' ? { duration: audioSeconds(f) } : {}),
        attribution: meta.credit || (lic.attribution_required ? `"${meta.name || meta.title || base}" by ${meta.author ?? meta.artist} (${meta.license})${meta.url ? ' ' + meta.url : ''}` : undefined) }));
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  return { added, skipped };
}
