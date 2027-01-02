// Packs: which zip files of the asset library a story needs, and writing the library back into small zips.
// library/packs.json lists every pack file and what is in it (from the library manifest); "packs.mjs update manifest.json" renews it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { KIND, poolSfx, sceneEvents, vehicleSound } from './sfx.mjs';
import { MOODS, moodPool, musicParts } from './music.mjs';
import { pickModel, realVehicle, tagsOf } from './library.mjs';

export const MAX_PART = 6.6e6;
const norm = (t) => String(t).toLowerCase().replace(/\.[a-z0-9]{2,5}$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const setOf = (name) => name.replace(/\.part\d+of\d+/i, '').replace(/(_licen[cs]es?|_credits)?\.(zip|json)$/i, '');
const isList = (n) => /(licen[cs]es?|credits)[^/]*\.(json|md|txt)$/i.test(n);

/** library manifest -> the part of it that is needed here (never the keys) */
export function readManifest(m) {
  return { updated: m.updated ?? m.created, files: (m.files ?? []).filter((f) => !['keys', 'code', 'index', 'root'].includes(f.folder) && !/key/i.test(f.name) && /\.(zip|json)$/i.test(f.name) && !/manifest/i.test(f.name)).map((f) => ({ name: f.name, ...(f.drive_id ? { drive_id: f.drive_id } : {}), folder: f.folder, ...(f.contents ? { contents: Array.isArray(f.contents) ? f.contents : Object.keys(f.contents) } : {}) })) };
}

/** what a story asks of the library: [{ what, kind: 'sound'|'music'|'model'|'item', words, optional }] (P = presets.ts) */
export function storyWants(story, P) {
  const wants = new Map(), add = (kind, what, words, optional) => { const k = `${kind}:${what}`, old = wants.get(k); wants.set(k, { kind, what, words, optional: (old?.optional ?? true) && optional }); };
  const s = structuredClone(story), sound = (k) => { const x = String(k).startsWith('vehicle:') ? vehicleSound(String(k).slice(8)) : k, d = KIND[x]; if (d) add('sound', x, d.tags, !!d.synth || !!d.bed); };
  let music = s.music; if (s.recipe) { const r = P.buildRecipe(s.recipe, s.data ?? {}); s.scenes = [...r.scenes, ...(s.scenes ?? [])]; music ??= r.music.length ? r.music : undefined; }
  const t = P.THEMES[s.theme]; if (t) music = story.music === undefined && Array.isArray(music) ? music.map((m, i) => ({ ...m, mood: t.music[Math.min(i, 1)] })) : music ?? t.music[0];
  if (music === undefined) music = 'auto';   // story.mjs does the same
  for (const m of music ? musicParts(music) : []) if (m.library) add('item', m.library, [m.library], false); else if (!m.file) add('music', m.mood, [m.mood, ...(MOODS[String(m.mood).toLowerCase().trim()] ?? [])], false);
  const visit = (v) => { if (Array.isArray(v)) v.forEach(visit); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (k === 'library' && typeof x === 'string') add('item', x, [x], false); else visit(x); } };
  visit(s.scenes); if (typeof s.sfx !== 'boolean') sound('move:m');
  for (const sc of s.scenes ?? []) {
    const o = sc.use ? sc : sc.scene?.use ? sc.scene : null; for (const e of [].concat(Array.isArray(sc.sfx) || typeof sc.sfx === 'string' ? sc.sfx : [])) sound(typeof e === 'string' ? e : e.kind);
    if (o && (o.use === 'clip' || String(o.use).startsWith('my.'))) continue;   // fetched or filled in by story.mjs
    if (!o) { if (sc.visual && s.sfx !== false) for (const e of sceneEvents(sc.visual)) sound(e.kind); continue; }
    const { narration, cue, caption, avoid, cam, fx, overlays, say, ...order } = o, bad = P.checkOrder({ ...order, say }); if (bad) throw new Error(bad);
    const shot = P.isShot(o.use), v = shot ? P.expandShot(order, 5) : P.isCut(o.use) ? P.expandCut(order, 5) : P.isFilm(o.use) ? P.expandFilm(order, 5) : null, spec = v ? null : P.expandScene(order, 5, { people: true });
    if (s.sfx !== false && sc.sfx !== false) for (const e of v?.spec.engine === 'film' ? P.sceneSounds(v.spec, 5) : v ? sceneEvents(v) : P.sceneSounds(spec, 5)) sound(e.kind);
    for (const c of shot ? v.spec.objects[0].cast : []) add('model', c.word, [c.word], true);
    for (const r of spec?.routes ?? []) if (r.model !== false && !['none', 'dot'].includes(r.vehicle)) { const w = typeof r.model === 'string' ? r.model : r.vehicle ?? 'plane'; add('model', w, [w], typeof r.model !== 'string'); }
  }
  return [...wants.values()].filter((w) => !(w.kind === 'model' && s.vehicles === 'real' && realVehicle(w.what, { exact: true, say: () => {} })));
}

/** is it in the library already? */
const here = (lib, w) => (w.kind === 'sound' ? poolSfx(lib, w.words).length > 0 : w.kind === 'music' ? moodPool(lib, w.what).length > 0 : w.kind === 'model' ? !!pickModel(lib, w.what) : (() => { const i = lib.get(w.what); return !!i && fs.existsSync(lib.filePath(i)); })());
/** how well a pack file fits a wish: 0 = not at all, 3 = first choice */
function fits(file, w) {
  const all = (file.contents ?? []).filter((c) => !isList(c)); if (!all.length) return 0;
  if (w.kind === 'sound') { const n = all.map((c) => norm(c.includes('/') ? c.split('/').at(-2) : c)); const i = w.words.findIndex((x) => n.includes(norm(x))); return /^sfx/i.test(file.name) && i >= 0 ? 3 - Math.min(2, i) * 0.5 : 0; }
  if (w.kind === 'music') { const n = all.map((c) => norm(c.split('/').at(-2) ?? '')); const i = w.words.findIndex((x) => n.includes(norm(x))); return /^music/i.test(file.name) && i >= 0 ? 3 - Math.min(5, i) * 0.4 : 0; }
  if (w.kind === 'item') { const id = norm(w.what).replace(/^(sfx|music)-/, ''); return all.some((c) => norm(path.basename(c)) === id) ? 3 : 0; }
  return pickModel({ items: all.filter((c) => /\.(glb|gltf|fbx|obj)$/i.test(c)).map((c) => ({ id: norm(path.basename(c)), title: path.basename(c).replace(/\.[a-z0-9]+$/i, '').replace(/__|_/g, ' '), type: 'model3d', tags: [] })) }, w.what) ? 3 : 0;
}

/** -> { ready, packs: [{ name, drive_id, for: [...] }], missing: [...] }: as few files as possible */
export function needPacks(wants, manifest, lib) {
  const ready = wants.filter((w) => here(lib, w)), open = wants.filter((w) => !ready.includes(w)), zips = manifest.files.filter((f) => /\.zip$/i.test(f.name)), packs = [], left = new Set(open);
  while (left.size) {
    const best = zips.map((f) => ({ f, got: [...left].filter((w) => fits(f, w)), sum: [...left].reduce((a, w) => a + fits(f, w), 0) })).filter((x) => x.got.length).sort((a, b) => b.sum - a.sum || a.f.name.localeCompare(b.f.name))[0]; if (!best) break;
    best.got.forEach((w) => left.delete(w)); packs.push({ ...best.f, for: best.got.map((w) => `${w.kind} ${w.what}`), optional: best.got.every((w) => w.optional) });
  }
  for (const p of [...packs]) if (!(p.contents ?? []).some(isList)) { const l = manifest.files.find((f) => /\.json$/i.test(f.name) && setOf(f.name) === setOf(p.name)); if (l && !packs.some((x) => x.name === l.name)) packs.push({ ...l, for: [`licences of ${setOf(p.name)}`], optional: p.optional }); }
  return { ready, packs: packs.map(({ contents, folder, ...p }) => p), missing: [...left] };
}

/** library items -> zips of at most `max` bytes, each complete with its licenses.json */
export function exportPacks(lib, items, outDir, { name = 'pack', max = MAX_PART } = {}) {
  const files = items.map((i) => ({ i, f: lib.filePath(i) })).filter((x) => fs.existsSync(x.f)).map((x) => ({ ...x, size: fs.statSync(x.f).size + 700 })).sort((a, b) => b.size - a.size), bins = [];
  for (const x of files) { const b = bins.find((q) => q.size + x.size <= max - 2000); if (b) { b.size += x.size; b.list.push(x); } else bins.push({ size: x.size, list: [x] }); }
  fs.mkdirSync(outDir, { recursive: true }); const pad = (n) => String(n).padStart(2, '0'), out = [];
  bins.forEach((b, n) => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vpk-')), zip = path.resolve(outDir, `${name}${bins.length > 1 ? `.part${pad(n + 1)}of${pad(bins.length)}` : ''}.zip`), lic = {};
    try {
      for (const { i, f } of b.list) {
        const tags = tagsOf(i).filter((t) => !['sfx', 'music', 'ambience'].includes(t)), role = tagsOf(i).includes('music') ? 'music/' : tagsOf(i).includes('sfx') ? 'sfx/' : '', rel = `${role}${tags[0] ? `${norm(tags[0])}/` : ''}${i.id.replace(/^(sfx|music)-/, '')}${path.extname(f)}`;
        fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true }); fs.copyFileSync(f, path.join(tmp, rel)); lic[rel] = { name: i.title, author: i.creator, license: i.license, url: i.source_url, credit: i.attribution, tags: i.tags };
      }
      fs.writeFileSync(path.join(tmp, 'licenses.json'), JSON.stringify(lic, null, 1)); fs.rmSync(zip, { force: true });
      const r = spawnSync('python3', ['-I', '-c', 'import sys,os,zipfile\nz=zipfile.ZipFile(sys.argv[2],"w",zipfile.ZIP_DEFLATED)\nfor d,_,fs in os.walk(sys.argv[1]):\n  for f in sorted(fs): p=os.path.join(d,f); z.write(p,os.path.relpath(p,sys.argv[1]))\nz.close()', tmp, zip], { encoding: 'utf8' }); if (r.status !== 0) throw new Error(`could not write ${zip}: ${r.stderr}`);
      out.push({ file: zip, bytes: fs.statSync(zip).size, items: b.list.length });
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  });
  return out;
}
