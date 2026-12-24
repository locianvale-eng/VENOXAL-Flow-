// File-based asset library. Index: library/index.json, media: library/media/<type>/... (media is gitignored).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { checkSynthFile } from './sfx.mjs';

export const TYPES = ['image', 'video', 'audio', 'model3d', 'map'];
const EXT = { image: ['.png', '.jpg', '.jpeg', '.webp'], video: ['.mp4', '.webm', '.mov'], audio: ['.mp3', '.wav', '.ogg', '.opus', '.m4a', '.flac'], model3d: ['.glb', '.gltf'], map: ['.json', '.geojson', '.png', '.svg'] };

/** Licence safety. risk: none (no conditions) | attribution (must credit) | share-alike | blocked (NC/ND/unknown). */
export function classifyLicense(slug) {
  const s = String(slug || '').toLowerCase().replace(/^cc[ -]/, '').replace(/\s+/g, '-');
  const v = s.replace(/-\d+(\.\d+)*$/, '').replace(/-international$/, '');   // "CC-BY-4.0", "CC0 1.0" -> by, cc0
  if (v !== s) return classifyLicense(v);
  if (['cc0', '0', 'pdm', 'publicdomain', 'public-domain', 'pixabay', 'pexels', 'polyhaven', 'ai-generated'].includes(s)) return { risk: 'none', commercial_ok: true, attribution_required: false };
  if (s === 'by') return { risk: 'attribution', commercial_ok: true, attribution_required: true };
  if (s === 'by-sa') return { risk: 'share-alike', commercial_ok: true, attribution_required: true };
  return { risk: 'blocked', commercial_ok: false, attribution_required: true };
}

export class Library {
  constructor(root) {
    this.root = root;
    this.indexFile = path.join(root, 'index.json');
    this.items = fs.existsSync(this.indexFile) ? JSON.parse(fs.readFileSync(this.indexFile, 'utf8')).items : [];
  }
  save() {
    fs.mkdirSync(this.root, { recursive: true });
    fs.writeFileSync(this.indexFile, JSON.stringify({ version: 1, items: this.items }, null, 2) + '\n');
  }
  get(id) { return this.items.find((i) => i.id === id); }
  filePath(item) { return path.join(this.root, item.file); }

  /** Add an item whose file is already at library/<item.file> (or pass `data` Buffer to write it). */
  add(item, data) {
    if (!TYPES.includes(item.type)) throw new Error(`type must be one of ${TYPES.join('|')}`);
    for (const k of ['id', 'file', 'license', 'source']) if (!item[k]) throw new Error(`missing "${k}"`);
    const lic = classifyLicense(item.license);
    if (lic.risk === 'blocked' && !item.force) throw new Error(`licence "${item.license}" is not safe for commercial edited video (NC/ND/unknown). Refusing.`);
    const full = this.filePath(item);
    if (data) { fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, data); }
    if (!fs.existsSync(full)) throw new Error(`file not found: ${full}`);
    const { force, ...clean } = item;
    const rec = {
      tags: [], ...clean, ...lic,
      sha256: item.sha256 === null ? undefined : item.sha256 ?? crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex'),
      added: new Date().toISOString().slice(0, 10),
    };
    this.items = this.items.filter((i) => i.id !== rec.id);
    this.items.push(rec);
    this.save();
    return rec;
  }

  search(query = '', { type, safe = true } = {}) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return this.items.filter((i) => {
      if (type && i.type !== type) return false;
      if (safe && i.risk === 'share-alike') return false;
      const hay = [i.title, i.creator, i.source, ...(i.tags ?? [])].join(' ').toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }

  /** Returns a list of problems (empty = library is clean). */
  verify() {
    const bad = [];
    for (const i of this.items) {
      const full = this.filePath(i);
      if (!i.license) bad.push(`${i.id}: no licence recorded`);
      if (classifyLicense(i.license).risk === 'blocked') bad.push(`${i.id}: licence "${i.license}" not safe for commercial use`);
      if (i.attribution_required && !i.attribution) bad.push(`${i.id}: attribution required but missing`);
      if (!fs.existsSync(full)) { bad.push(`${i.id}: file missing (${i.file})`); continue; }
      if (i.check === 'synth' || String(i.id).startsWith('sfx-synth-')) {   // self-made synth: format + duration, not bytes
        const why = checkSynthFile(full, i.duration); if (why) bad.push(`${i.id}: ${why} (run: node scripts/sfx.mjs make --force)`);
        continue;
      }
      if (i.sha256 && fs.statSync(full).isFile()) {
        const h = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
        if (h !== i.sha256) bad.push(`${i.id}: file changed (sha256 mismatch)`);
      }
    }
    return bad;
  }

  /** Credits text for items used by a job (assets[*].library ids). */
  credits(ids) {
    return ids.map((id) => this.get(id)).filter((i) => i?.attribution_required)
      .map((i) => i.attribution || `${i.title} by ${i.creator} (${i.license}) ${i.source_url}`);
  }
}

export function extFor(type, url) {
  const e = path.extname(new URL(url).pathname).toLowerCase();
  return EXT[type]?.includes(e) ? e : { image: '.jpg', video: '.mp4', audio: '.mp3', model3d: '.glb', map: '.json' }[type];
}

/** Replace assets[id].library with the library file path as `src` (+ record usage). Returns used library ids. */
export function resolveJobAssets(job, lib) {
  const used = [];
  for (const [id, a] of Object.entries(job.assets ?? {})) {
    if (!a.library) continue;
    const item = lib.get(a.library);
    if (!item) throw new Error(`assets.${id}: library item "${a.library}" not found (try: node scripts/library.mjs search <words>)`);
    a.src = lib.filePath(item);
    a.kind ??= item.type === 'model3d' ? 'image' : item.type;
    a.duration ??= item.duration ?? 5;
    used.push(item.id);
  }
  return used;
}
