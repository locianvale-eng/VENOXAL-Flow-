// Brings one found thing into the library, ready to use: licence checked, turned the right way, real size, under 5 MB, source and author saved.
// Imports carry "byName": they are used only where a story names them, so a story without them always looks and sounds the same.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { bringNamed } from './bring.mjs';
import { FREE, byId, choose, findAll, gotId, licenceName } from './find.mjs';
import { packGlb, place, readGlb, shrinkImages, triangles, unpackShapes, writeGlb } from './glb.mjs';
import { keptItems, keptOne, restore } from './kept.mjs';
import { licenseSlug, personWord } from './library.mjs';
import { letTurn } from './parts.mjs';

export const MAX_BYTES = 5e6, MAX_LOAD = 150e6;
const LIBRARY = path.resolve(import.meta.dirname, '../../library');
async function load(url, f) { const r = await f(url, { signal: AbortSignal.timeout(180000) }); if (!r.ok) throw new Error(`the download answers HTTP ${r.status} (${new URL(url).host})`); if (Number(r.headers?.get?.('content-length')) > MAX_LOAD) throw new Error('the file is larger than 150 MB'); return Buffer.from(await r.arrayBuffer()); }

/** the model as one GLB, whatever it was: a .glb, a .gltf with loose files (Poly Haven) or a file on this computer */
async function rawModel(e, f) {
  if (e.local) return readGlb(fs.readFileSync(e.local));
  if (e.files) {
    const g = (await (await f(e.files)).json()).gltf?.['1k']?.gltf; if (!g) throw new Error('no glTF file is offered'); const loose = new Map(await Promise.all(Object.entries(g.include ?? {}).map(async ([p, v]) => [p, await load(v.url, f)])));
    return packGlb({ json: JSON.parse((await load(g.url, f)).toString()), bin: Buffer.alloc(0) }, (uri) => { const b = loose.get(uri); if (!b) throw new Error(`the file ${uri} of this model is missing`); return b; });
  }
  // Kenney's models have their picture in a file beside them, a .gltf has everything beside it
  const b = await load(e.url, f), glb = b[0] === 0x7b ? { json: JSON.parse(b.toString()), bin: Buffer.alloc(0) } : readGlb(b), names = [...(glb.json.buffers ?? []), ...(glb.json.images ?? [])].map((x) => x.uri).filter((u) => u && !/^data:/.test(u));
  if (!names.length && b[0] !== 0x7b) return glb; const loose = new Map(await Promise.all(names.map(async (u) => [decodeURIComponent(u), await load(new URL(u, e.url).href, f)]))); return packGlb(glb, (u) => loose.get(u));
}
/** smaller pictures first, then (with Blender) fewer triangles, until it is under 5 MB */
export async function underLimit(glb, { max = MAX_BYTES, say = () => {} } = {}) {
  let out = writeGlb(glb); for (const side of [1024, 512]) { if (out.length <= max) return out; glb = shrinkImages(readGlb(out), side); out = writeGlb(glb); }
  if (out.length <= max) return out;
  const { blenderPython } = await import('../blender.mjs'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slim-')), a = path.join(dir, 'a.glb'), b = path.join(dir, 'b.glb');
  try {
    let py; try { py = blenderPython(); } catch { throw new Error(`the model is ${(out.length / 1e6).toFixed(1)} MB and needs Blender to get under 5 MB`); }
    const shape = out.length - (readGlb(out).json.images ?? []).reduce((n, i) => n + (glb.json.bufferViews[i.bufferView]?.byteLength ?? 0), 0); let share = (max * 0.85 - (out.length - shape)) / shape; if (share < 0.08) throw new Error(`the model is ${Math.round(out.length / 1e6)} MB: cut down to 5 MB its shape would break. Take another one`); fs.writeFileSync(a, out);
    for (let k = 0; k < 3; k++, share *= 0.55) { say(`fewer triangles: ${Math.round(share * 100)} % stay`); const r = spawnSync(py, [path.resolve(import.meta.dirname, '../blender/slim_glb.py'), a, b, String(share)], { encoding: 'utf8', timeout: 600000 }); if (r.status !== 0 || !fs.existsSync(b)) throw new Error(`the model could not be made smaller: ${(r.stderr || r.stdout).trim().split('\n').at(-1)}`); const s = fs.readFileSync(b); if (s.length <= max) return s; }
    throw new Error('the model stays over 5 MB. Take another one');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
/** which way it looks: known for the source, else found out from the shape in the hidden browser */
async function direction(e, glb, fix) {
  if (fix.front || fix.up) return { front: fix.front ?? e.front ?? '+z', up: fix.up ?? e.up ?? '+y', sure: 1 };
  if (e.front) return { front: e.front, up: e.up, sure: 0.95 };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pose-')), file = path.join(dir, 'a.glb'); fs.writeFileSync(file, writeGlb(structuredClone(glb)));
  try { const { checkModels } = await import('./modelcheck.mjs'), [r] = await checkModels({}, [{ file, name: e.title }]); if (r.error) throw new Error(r.error); return r.pose; } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
const credit = (e) => e.attribution ?? `"${e.title}" by ${e.creator || 'unknown'} (${e.licenceText && e.license === 'by' ? e.licenceText.replace(/^CC-BY-/, 'CC BY ') : licenceName(e.license)}) ${e.page ?? ''}`.trim();
/** -> the library item. fix: { lengthM, front, up } by hand, whole: true leaves rotors and wheels as they are. asked: the words of a story, so that it finds the same thing again */
export async function getOne(lib, e, { fix = {}, asked, f = fetch, say = () => {} } = {}) {
  if (!FREE.includes(e.license) || (e.license !== 'own' && !['cc0', 'pdm', 'by'].includes(licenseSlug(e.license)))) throw new Error(`the licence of "${e.title}" is "${e.license}": only CC0, public domain and CC BY are taken`);
  const note = (rec) => { const t = asked && `find:${asked}`; if (t && !(rec.tags ?? []).includes(t)) { const own = lib.get(rec.id); own.tags = [...(own.tags ?? []), t]; if (!own.starter) lib.save(); } return rec; };
  if (e.kept) { const own = lib.get(e.key); return note(own && fs.existsSync(lib.filePath(own)) ? own : restore(lib, e.kept)); }
  if (e.source === 'our library') {   // is ours already: only the file has to come
    const own = lib.get(e.key); if (own) { if (!fs.existsSync(lib.filePath(own))) bringNamed([own.id], { libDir: lib.root, say }); if (!fs.existsSync(lib.filePath(own))) throw new Error(`${own.id} could not be copied from the 3D library`); return note(own); }
    const type = e.kind === 'model' ? 'model3d' : 'audio', rel = `media/${type}/${path.basename(e.local)}`, to = path.join(lib.root, rel); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(e.local, to);
    return note(lib.add({ id: e.key, type, title: e.title, file: rel, license: e.license, source: 'Venoxal-3d-library', source_url: e.page, creator: e.creator, tags: e.tags, byName: true, ...(e.seconds ? { duration: e.seconds } : {}), ...(e.license === 'by' ? { attribution: credit(e) } : {}) }));
  }
  const id = gotId(e.key), had = lib.get(id); if (had && fs.existsSync(lib.filePath(had)) && !Object.values(fix).some((v) => v !== undefined)) return note(had);
  const base = { id, title: e.title, license: e.license, source: e.source, source_url: e.page, creator: e.creator || 'unknown', attribution: credit(e), look: e.look, byName: true };
  if (e.kind !== 'model') {
    const ext = (/\.(mp3|ogg|wav|m4a|flac|opus)$/i.exec(new URL(e.url).pathname)?.[0] ?? '.mp3').toLowerCase(), rel = `media/audio/${id}${ext}`, to = path.join(lib.root, rel); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, await load(e.url, f));
    const sec = Number(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', to], { encoding: 'utf8' }).stdout) || e.seconds; if (!sec) { fs.rmSync(to); throw new Error(`"${e.title}" is no sound that can be played`); }
    return note(lib.add({ ...base, type: 'audio', file: rel, duration: +sec.toFixed(2), tags: [e.kind === 'music' ? 'music' : 'sfx', id, ...e.tags.filter(Boolean)] }));
  }
  const glb = await unpackShapes(await rawModel(e, f)), was = Math.round(triangles(glb)), dir = await direction(e, glb, fix), lengthM = fix.lengthM ?? e.metres ?? (e.keepsSize ? 0 : 1);
  const { size } = place(glb, { front: dir.front, up: dir.up, lengthM: fix.lengthM ?? (e.keepsSize ? 0 : lengthM), tall: e.tall && !fix.lengthM }), small = await underLimit(glb, { say }), { kindOf } = process.versions.bun ? await import('../../src/engine/modelPose.ts') : await (await import('tsx/esm/api')).tsImport('../../src/engine/modelPose.ts', import.meta.url), kind = kindOf(e.title), rel = `media/model3d/${id}.glb`, to = path.join(lib.root, rel);
  const moved = fix.whole ? { parts: [], why: 'asked for with --whole' } : letTurn(readGlb(small), { kind, name: e.title }), split = moved.parts.length ? writeGlb(moved.glb) : small, out = split.length <= MAX_BYTES ? split : small, final = readGlb(out), turns = out === small ? [] : [...new Set(moved.parts)].map((w) => (moved.parts.filter((p) => p === w).length > 1 ? `${w}s` : w)), whole = turns.length ? '' : moved.parts.length ? 'cut up it would be over 5 MB' : moved.why;
  fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, out);
  return note(lib.add({ ...base, type: 'model3d', file: rel, tags: ['model3d', ...e.tags.filter(Boolean)], sizeM: size, sizeSure: !!(fix.lengthM || e.keepsSize || e.metresSure), triangles: Math.round(triangles(final)), ...(was > triangles(final) * 1.05 ? { trianglesBefore: was } : {}), ...(final.json.animations?.length ? { clips: final.json.animations.map((a) => a.name) } : {}), ...(turns.length ? { turns } : {}), ...(whole ? { whole } : {}),
    pose: { front: '+z', up: '+y', lengthM: e.tall ? size[1] : Math.max(...size), ground: kind === 'ship' ? 0.12 : 0, sure: dir.sure, kind } }));
}

// ---- "find:civilian helicopter" in a story ----
const norm = (t) => String(t).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(), MODEL = /^(model|models|library|word)$/, SOUND = /^(sfx|sound|kind)$/;
/** the thing for the words: one that was brought for them before, a person of ours, else the best of everything found */
export async function forWords(lib, words, kind, o = {}) {
  const asked = norm(words), type = kind === 'model' ? 'model3d' : 'audio', had = lib.items.find((i) => i.type === type && (i.tags ?? []).includes(`find:${asked}`)); if (had && fs.existsSync(lib.filePath(had))) return had;
  const person = kind === 'model' && personWord(asked); if (person && asked === person.name) return { id: person.name, person: true };
  const { found, missing } = await findAll(asked, { kind, lib }), good = found.filter((e) => e.tier >= 2), [e] = await choose(good, { limit: 1, f: o.f }); if (!e) throw new Error(`"find:${words}": no free ${kind} fits.${missing.length ? ` Not searched: ${missing.join('; ')}.` : ''} Look with: npm run get -- "${words}"`);
  return getOne(lib, e, { ...o, asked });
}
/** every place of a story that names something to find, or an earlier import ("got-..."): { x, i, text, kind, holder } */
function asked(story) {
  const out = [], visit = (x, key, kind, holder) => { for (const [i, v] of Object.entries(x)) { const k = Array.isArray(x) ? key : i, own = Array.isArray(x) ? holder : x; if (v && typeof v === 'object') visit(v, k, kind ?? (k === 'music' ? 'music' : /^(sfx|cues)$/.test(k) ? 'sound' : undefined), own); else if (typeof v === 'string' && /^(find:|got-)/.test(v)) { const is = kind ?? (MODEL.test(k) ? 'model' : k === 'music' ? 'music' : SOUND.test(k) ? 'sound' : null); if (is) out.push({ x, i, text: v, kind: is, holder: own, plain: is === 'music' && k === 'music' }); } } };
  visit(story); return out;
}
const names = (x, id) => (typeof x === 'string' ? x === id : !!x && typeof x === 'object' && Object.values(x).some((v) => names(v, id)));
const SIZED = /^shot\.(helicopter|plane|ship|storm|train|trucks|submarine|caravan|scan)$/;
/** things whose "size" means metres of the model: a shot with one model, an object of shot.build */
const takesSize = (story, holder) => holder.size === undefined && typeof holder.model === 'string' && (story.scenes ?? []).some((s) => (s === holder ? SIZED.test(s.use ?? '') : s.use === 'shot.build' && (s.objects ?? []).includes(holder)));
/** replaces every "find:..." of a story by a library id, and brings back imports that this computer does not have yet. Changes the story, returns one line for each */
export async function fillFound(story, lib, o = {}) {
  const said = [], bad = [], here = new Set(lib.items.map((i) => i.id));
  for (const k of keptItems()) if (!here.has(k.id) && !k.id.startsWith('got-') && names(story, k.id)) restore(lib, k);   // a kept thing with another name
  for (const { x, i, text, kind, holder, plain } of asked(story)) try {
    let it = text.startsWith('got-') ? lib.get(text) : await forWords(lib, text.slice(5), kind, o);
    if (text.startsWith('got-') && !(it && fs.existsSync(lib.filePath(it)))) { const k = keptOne(text), e = k ? null : await byId(text); if (k) it = restore(lib, k); else if (e) it = await getOne(lib, e, o); else if (it) throw new Error(`the file of "${text}" is not on this computer and its source is not known`); else continue; }
    if (text.startsWith('find:')) said.push(`${text} = ${it.id}${it.title ? ` (${licenceName(licenseSlug(it.license))})` : ''}`);
    if (kind === 'model' && it.pose?.lengthM && takesSize(story, holder)) holder.size = it.pose.lengthM;   // its real size goes with it, unless the story gives one
    if (kind === 'model' && holder.use === 'map.route' && holder.vehicle === undefined && /^(helicopter|ship|submarine|car|truck|train)$/.test(it.pose?.kind)) holder.vehicle = it.pose.kind;   // a ship sails, it does not fly
    x[i] = plain ? { library: it.id } : it.id;
  } catch (e) { bad.push(e.message); }
  if (bad.length) throw new Error(bad.join('\n')); return said;
}
