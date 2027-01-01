// What was good in one video and is kept for the next ones: Venoxal-3d-library/assets/kept (models, sounds, music, skies, scenes) and blueprints of Venoxal-story-vault.
// assets/kept/index.json holds the full library entries (direction, real size, credit). They are used by name or through a search, never by themselves, so old stories stay the same.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { catalogDirs } from './venoxalSources.mjs';

const json = (f, or) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return or; } }, write = (f, x) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, `${JSON.stringify(x, null, 2)}\n`); };
export const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
/** the 3D library on this computer, or null */
export const libraryDir = (env = process.env) => catalogDirs(env).find((d) => fs.existsSync(path.join(d, 'assets/index.json'))) ?? null;
/** kept things, each with `at` = where its file lies */
export function keptItems(dir = libraryDir()) { return dir ? (json(path.join(dir, 'assets/kept/index.json'), {}).items ?? []).map((i) => ({ ...i, at: path.join(dir, 'assets/kept', i.file) })) : []; }
export const keptOne = (id, dir) => keptItems(dir).find((i) => i.id === id);
/** a kept thing comes into the library of the app, with everything that is known about it */
export function restore(lib, k) { const { at, added: _a, ...rec } = k, file = `media/${k.type === 'model3d' ? 'model3d' : k.type}/${path.basename(at)}`, to = path.join(lib.root, file); if (!fs.existsSync(at)) throw new Error(`${k.id} is in the list of kept things, but its file is missing: ${at}`); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(at, to); return lib.add({ ...rec, file, byName: true }); }

const FOLDER = (i) => (i.type === 'model3d' ? 'models' : i.type === 'hdri' ? 'skies' : i.type === 'texture' ? 'textures' : (i.tags ?? []).includes('music') ? 'music' : 'sounds');
export const KEPT_TYPES = ['model3d', 'audio', 'hdri', 'texture'], MAX_KEPT = { model3d: 5e6, audio: 12e6, hdri: 12e6, texture: 5e6 };
/** library item -> Venoxal-3d-library. Returns 'kept', 'same' or throws the reason in one sentence */
export function keepItem(lib, id, dir = libraryDir()) {
  if (!dir) throw new Error('Venoxal-3d-library is not on this computer: npm run repos -- library');
  const i = lib.get(id); if (!i) { if (keptOne(id, dir)) return 'same'; throw new Error(`there is no "${id}" in the library. All ids: npm run keep`); }
  if (i.starter) throw new Error(`${id} comes with the app already`); if ((json(path.join(dir, 'assets/index.json'), {}).items ?? []).some((x) => x.id === id)) return 'same';
  if (!KEPT_TYPES.includes(i.type)) throw new Error(`${id} is ${/^[aeiou]/.test(i.type) ? 'an' : 'a'} ${i.type}: only models, sounds, music, skies and textures are kept`);
  if (!['cc0', 'pdm', 'by'].includes(i.license) || i.commercial_ok === false) throw new Error(`the licence of ${id} is "${i.license}": only CC0, public domain and CC BY are kept`);
  if (i.license === 'by' && !i.attribution) throw new Error(`${id} is CC BY, but the name of its author is missing`);
  const src = lib.filePath(i); if (!fs.existsSync(src)) throw new Error(`the file of ${id} is not on this computer: ${i.file}`); const size = fs.statSync(src).size; if (size > MAX_KEPT[i.type]) throw new Error(`${id} has ${(size / 1e6).toFixed(1)} MB, at most ${MAX_KEPT[i.type] / 1e6} MB are kept`);
  const file = `${FOLDER(i)}/${id}${path.extname(src).toLowerCase()}`, to = path.join(dir, 'assets/kept', file), sum = sha(src), had = keptOne(id, dir); if (had?.sha256 === sum && fs.existsSync(to) && JSON.stringify(had.pose) === JSON.stringify(i.pose)) return 'same';
  fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(src, to); const { risk: _r, byName: _b, ...rec } = i, index = path.join(dir, 'assets/kept/index.json'), all = (json(index, {}).items ?? []).filter((x) => x.id !== id);
  write(index, { version: 1, items: [...all, { ...rec, file, sha256: sum, tags: (i.tags ?? []).filter((t) => !String(t).startsWith('find:')) }].sort((a, b) => a.id.localeCompare(b.id)) }); return 'kept';
}
/** kept scenes: { "my.name": { what, fields, scene, code? } } */
export function keptScenes(dir = libraryDir()) {
  const at = dir && path.join(dir, 'assets/kept/scenes'), out = {}; if (!at || !fs.existsSync(at)) return out;
  for (const f of fs.readdirSync(at).filter((x) => x.endsWith('.json'))) { const code = path.join(at, `${f.slice(0, -5).replace(/-/g, '_')}.py`); out[`my.${f.slice(0, -5)}`] = { ...json(path.join(at, f), {}), ...(fs.existsSync(code) ? { code } : {}) }; } return out;
}
export function keepScene(name, own, code, dir = libraryDir()) { if (!dir) throw new Error('Venoxal-3d-library is not on this computer: npm run repos -- library'); const at = path.join(dir, 'assets/kept/scenes'), { code: _c, ...o } = own; write(path.join(at, `${name}.json`), o); if (code) { const to = path.join(at, `${name.replace(/-/g, '_')}.py`); if (path.resolve(code) !== to) fs.copyFileSync(code, to); } }

/** every text of a story with a way to change it */
export function* texts(x) { if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) { if (typeof v === 'string') yield { at: x, k, v }; else yield* texts(v); } }
const isPath = (v) => /^(\/|~\/|[A-Za-z]:\\|\.{1,2}\/)/.test(v) || /^[^\s:]+\/[^\s]+\.(png|jpe?g|webp|mp4|mov|webm|wav|mp3|m4a|ogg|glb|gltf|hdr|exr|py)$/i.test(v);
/** story -> what a new video can start from: words, scenes and things by id, without the voice and without paths of this computer. { story, needs: ids, scenes: names, lost: files that stay here } */
export function blueprintOf(input, lib) {
  const story = structuredClone(input), needs = new Set(), scenes = new Set(), lost = new Set(); for (const k of ['voice', 'out', 'outDir', 'used', 'seed']) { if (typeof story[k] === 'string' && isPath(story[k])) lost.add(path.basename(story[k])); if (k !== 'seed') delete story[k]; }
  for (const { at, k, v } of texts(story)) {
    if (v.startsWith('find:')) { const tag = `find:${v.slice(5).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}`, it = lib.items.find((i) => (i.tags ?? []).includes(tag)); if (it) { at[k] = k === 'music' && at === story ? { library: it.id } : it.id; needs.add(it.id); } continue; }
    if (k === 'use' && v.startsWith('my.')) { scenes.add(v); continue; }
    const it = lib.get(v) ?? lib.items.find((i) => v.endsWith(`library/${i.file}`)); if (it) { if (v !== it.id) { at[k] = it.id; if (k === 'file' || k === 'src') { delete at[k]; at.library = it.id; } } if (!it.starter) needs.add(it.id); continue; }
    if (isPath(v) && !/^https?:/.test(v) && !/^(public|examples|library\/starter)\//.test(v)) { lost.add(path.basename(v)); at[k] = path.basename(v); }
  }
  return { story, needs: [...needs], scenes: [...scenes], lost: [...lost] };
}
export const slug = (t) => String(t).toLowerCase().replace(/#\w+/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50).replace(/-$/, '');
/** the blueprint goes into the story vault, with its line in ideas.json */
export function keepStory(bp, vault, { id = slug(bp.title ?? ''), replace = false } = {}) {
  if (!id) throw new Error('the story has no title: give it a name with --name my-story'); const ideas = path.join(vault, 'ideas.json'), list = json(ideas, null); if (!list?.ideas) throw new Error(`${ideas} cannot be read`);
  const file = `blueprints/${id}.json`, to = path.join(vault, file), had = list.ideas.find((i) => i.id === id), next = `${JSON.stringify(bp, null, 2)}\n`; if (fs.existsSync(to) && fs.readFileSync(to, 'utf8') === next && had) return { id, state: 'same' };
  if ((had?.blueprint || fs.existsSync(to)) && !replace) throw new Error(`the vault has a story "${id}" already. Another name: --name my-story, or --replace`);
  write(to, bp && JSON.parse(next)); const first = (bp.scenes ?? [])[0] ?? {}, entry = { ...(had ?? { id, title: bp.title ?? id, hook: bp.hook ?? first.say ?? first.narration ?? bp.title ?? '' }), blueprint: file };
  const text = fs.readFileSync(ideas, 'utf8'), end = /\n  \]\s*\}\s*$/.exec(text); if (!had && end && list.ideas.length) { const more = `${text.slice(0, end.index)},\n${JSON.stringify(entry, null, 2).replace(/^/gm, '    ')}${text.slice(end.index)}`; try { if (JSON.parse(more).ideas.at(-1).id === id) { fs.writeFileSync(ideas, more); return { id, state: 'kept' }; } } catch { /* written anew */ } }   // the other lines of the file stay as they are
  write(ideas, { ...list, ideas: had ? list.ideas.map((i) => (i === had ? entry : i)) : [...list.ideas, entry] }); return { id, state: 'kept' };
}
