// File-based asset library. Index: library/index.json, media: library/media/<type>/... (media is gitignored).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { checkSynthFile } from './sfx.mjs';
import { catalogDirs } from './venoxalSources.mjs';
import { bodyOf, isModelFile, modelFile } from './body.mjs';
import { bringable, bringNamed } from './bring.mjs';

export const TYPES = ['image', 'video', 'audio', 'model3d', 'map', 'hdri', 'texture'];
const EXT = { image: ['.png', '.jpg', '.jpeg', '.webp'], video: ['.mp4', '.webm', '.mov'], audio: ['.mp3', '.wav', '.ogg', '.opus', '.m4a', '.aac', '.flac'], model3d: ['.glb', '.gltf'], map: ['.json', '.geojson', '.png', '.svg'], hdri: ['.hdr', '.exr'], texture: ['.jpg', '.png'] };

/** One short name for every way a licence is written: "CC BY 4.0", "CC Attribution" (Sketchfab), a creativecommons.org link, ... */
export function licenseSlug(text) {
  if (text === IOWA) return 'iowa';
  let s = String(text || '').trim().toLowerCase();
  const url = /creativecommons\.org\/(licenses|publicdomain)\/([a-z-]+)/.exec(s);
  if (url) return url[1] === 'licenses' ? url[2] : url[2] === 'zero' ? 'cc0' : url[2] === 'mark' ? 'pdm' : 'unknown';
  if (/^(https?:\/\/)?(www\.)?(pixabay|pexels)\.com\/[^ ]*licen[cs]e/.test(s)) return s.includes('pixabay') ? 'pixabay' : 'pexels';
  s = s.replace(/[_/,()]+/g, ' ').replace(/creative commons/g, 'cc').replace(/\b(v(er(sion)?)?\.? ?)?(\d+\.\d+|[1-4])\b/g, ' ').replace(/cc[ -]?0|cc[ -]?zero/g, 'cczero')
    .replace(/\b(international|unported|generic|universal|licen[cs]ed?|deed|dedication|the)\b/g, ' ')
    .replace(/non[ -]?commercial/g, 'nc').replace(/no[ -]?deriv(ative)?s?(works)?/g, 'nd').replace(/share[ -]?alike/g, 'sa').replace(/attribution/g, 'by').replace(/public[ -]?domain( mark)?/g, 'pdm');
  const t = s.split(/[\s-]+/).filter((x) => x && x !== 'cc');
  const k = t.join('-');
  if (['cczero', 'cczero-pdm', 'pdm-cczero', '0', 'zero'].includes(k)) return 'cc0';
  return { pdm: 'pdm', publicdomain: 'pdm' }[k] ?? k;
}
/** the words of the recording studio itself (https://theremin.music.uiowa.edu/MIS.html, read 2026-12-26), for its single notes only */
export const IOWA = 'University of Iowa Musical Instrument Samples: free for any projects, without restrictions';
/** Licence safety. risk: none (no conditions) | attribution (must credit) | share-alike | blocked (NC/ND/unknown). */
export function classifyLicense(text) {
  const s = licenseSlug(text);
  if (['cc0', 'pdm', 'pixabay', 'pexels', 'polyhaven', 'ai-generated', 'iowa'].includes(s)) return { risk: 'none', commercial_ok: true, attribution_required: false };
  if (s === 'by') return { risk: 'attribution', commercial_ok: true, attribution_required: true };
  if (s === 'by-sa') return { risk: 'share-alike', commercial_ok: true, attribution_required: true };
  return { risk: 'blocked', commercial_ok: false, attribution_required: true };
}

export const tagsOf = (i) => (i.tags ?? []).map((t) => String(t).toLowerCase());
/** Blender's name for the axis a glTF model looks along (glTF +Z is Blender -Y) */
/** words for the actors of a 3D shot -> model files: from the library when one fits and its front is known, else the built-in ones (public/assets/vehicles) */
const BUILT_IN = [[/fighter|jet|hornet/, 'fighter'], [/helicopter/, 'helicopter'], [/submarine/, 'submarine'], [/boat|canoe/, 'boat'], [/ship|tanker|carrier/, 'ship'], [/train|locomotive/, 'train'], [/truck|bus|tank/, 'truck'], [/car|taxi|jeep/, 'car'], [/camel/, 'camel'], [/rocket/, 'rocket'], [/plane|airliner/, 'plane'], [/soldier/, 'soldier'], [/man|woman|person|walk|worker|leader|people|farmer/, 'walk']];
/** a plain "ship" is not a caravel and a plain "plane" not a fighter: these come only when the word asks for them */
const SPECIAL = /fighter|hornet|miljet|\bjet\b|caravel|galleon|nautilus|trawler|viking|cart|track|zombie|skeleton|monster|toy/i, ALSO = { man: 'male', woman: 'female', men: 'male', women: 'female', person: 'male', leader: 'male' };
const TINT = ['', '#1f6fb5', '#e0a21b', '#2f8f5b', '#7a4fa3'];
/** the good people of Venoxal-3d-library (assets/models/person-<name>.glb, one mesh with skeleton, fingers and a face). Read where they are, never copied into this repository */
const HIS = `(?!('?s)? (car|van|bus|boat|ship|plane|train|helicopter|truck|jeep|taxi|bike|motorbike|motorcycle|station|house|hut|village|hat|cap|badge|bag|dog|horse|place|attraction)s?\\b)`, MALE = '^(?!.*\\b(wom[ae]n|lady|girl))';      // "tourist bus", "fisherman's hut", "woman police officer" are not these people
const OLD = '\\b(old|elderly|aged)\\b.*', PEOPLE = [[new RegExp(`${MALE}.*\\b(police ?m[ae]n|police officers?|cops?)\\b${HIS}|^(the |a )?police$`), 'police'], [new RegExp(`${MALE}.*\\bfisher ?m[ae]n\\b${HIS}`), 'fisherman'], [new RegExp(`${MALE}.*\\bbusiness ?m[ae]n\\b${HIS}`), 'businessman'], [new RegExp(`${MALE}.*\\b(tourists?|backpackers?)\\b${HIS}`), 'tourist'],
  [/\bgirls?\b/, 'girl'], [/\b(boys?|child|children|kids?)\b/, 'boy'], [new RegExp(`${OLD}(wom[ae]n|lady)|\\b(grandma|grandmother|granny)\\b`), 'oldwoman'], [new RegExp(`${OLD}m[ae]n\\b|\\b(grandpa|grandfather)\\b`), 'oldman'],
  [/\b(astronaut|cosmonaut)s?\b/, 'astronaut'], [/\b(scientist|chemist|researcher)s?\b/, 'scientist'], [/\bpilots?\b/, 'pilot'], [/\b(scuba|divers?)\b/, 'diver'], [/\bsoldiers?\b/, 'soldier'], [/\b(workers?|builder|construction|engineer)\b/, 'worker'], [/\bindian (wom[ae]n|lady)\b/, 'youngindianwoman'], [/\byoung (wom[ae]n|lady)\b/, 'youngwoman'], [/\bindian (m[ae]n|guy)\b/, 'youngindianman'], [/\byoung (m[ae]n|guy)\b/, 'youngman'], [/\b(wom[ae]n|lady)\b/, 'woman'], [/\b(man|men|person|walk|walker|walking|leader|people|farmer)\b/, 'man']];
/** how they stand in their files; the moves in them (scripts/dev/bake-moves.py): walk, run, march, idle, talk, wave, point, salute, shocked, sit, jump, look, scared, happy, fall */
export const PERSON_POSE = { front: '+z', up: '+y', lengthM: 1.75, ground: 0, sure: 1, kind: 'person' };
/** the person of the library that a word means, or undefined (the path of a file is no word) */
export const personName = (word) => (isModelFile(word) ? undefined : PEOPLE.find(([r]) => r.test(String(word ?? '').toLowerCase().replace(/[_-]/g, ' ')))?.[1]);
/** "youngindianman" -> "young indian man": the word a story takes */
export const personLabel = (name) => name.replace(/^(old|young)(indian)?/, (_, a, b) => `${a} ${b ? `${b} ` : ''}`).replace(/^police$/, 'police officer');
/** who comes instead while the library on this computer is older */
export const INSTEAD = { worker: 'man', youngman: 'man', youngindianman: 'man', youngwoman: 'woman', youngindianwoman: 'woman' };
export function personFile(word, dirs = catalogDirs()) {
  const name = personName(word); if (!name) return null;
  for (const n of [name, INSTEAD[name]].filter(Boolean)) { const f = dirs.map((d) => path.join(d, 'assets/models', `person-${n}.glb`)).find((q) => fs.existsSync(q)); if (f) return f; }
  return null;
}
/** the ready person for these words, for the search: { name (the word for "model"), file, tall, words (all words that mean this person) } */
export function personWord(text, dirs = catalogDirs()) {
  const file = personFile(text, dirs), n = file && /person-(\w+)\.glb$/.exec(file)[1]; if (!n) return null; const name = personLabel(n), tall = { youngindianman: 1.76, youngindianwoman: 1.64, youngman: 1.78, youngwoman: 1.68, businessman: 1.8, tourist: 1.8, fisherman: 1.78, woman: 1.7, boy: 1.42, girl: 1.26, oldman: 1.68, oldwoman: 1.52, astronaut: 1.95, man: 1.82, scientist: 1.8 }[n] ?? 1.84;
  return { name, file, tall, words: `${name} ${n === 'tourist' ? 'with backpack ' : ''}${text.split(/\s+/).filter((w) => personFile(w, dirs) === file).join(' ')}` };
}
/** the realistic truck, helicopter, plane and car of new stories ("vehicles": "real", written by `npm run video`): assets/models/real-<kind>.glb of Venoxal-3d-library, read where they are. Stories without that line keep the plain built-in ones.
 *  exact: only for the bare word ("truck"), so that "fire truck" can still find its own model first */
const REAL = [[/^(semi |cargo |delivery )?(truck|lorry|lorries)s?$/, /truck|lorry/, 'truck', 13], [/^helicopters?$/, /helicopter/, 'helicopter', 13], [/^(passenger )?(air)?planes?$|^airliners?$/, /plane|airliner/, 'plane', 40], [/^cars?$/, /\bcars?\b|sedan/, 'car', 4.5]];
let toldReal = false;
export function realVehicle(word, { exact = false, dirs = catalogDirs(), say = console.log } = {}) {
  const w = String(word ?? '').toLowerCase().replace(/[_-]/g, ' ').trim(), r = /fighter|hornet|\bjet\b/.test(w) ? null : REAL.find(([a, b]) => (exact ? a : b).test(w)); if (!r) return null;
  const file = dirs.map((d) => path.join(d, 'assets/models', `real-${r[2]}.glb`)).find((f) => fs.existsSync(f)); if (file) return { file, pose: { front: '+z', up: '+y', lengthM: r[3], ground: 0, sure: 1, kind: r[2] } };
  if (!toldReal) { toldReal = true; say('the realistic vehicles are in Venoxal-3d-library, which is not here or older: the plain built-in ones are used (npm run repos -- library)'); } return null;
}
/** scenes in which a person goes or falls: a statue would slide through them */
const MOVES = new Set(['walk', 'fall', 'soldiers']), told = new Set();
const noStatue = (o, c, called) => { if (MOVES.has(o.model) && fs.existsSync(c.file ?? '') && bodyOf(c.file).statue) throw new Error(`shot.${o.model}: "${called}": this model is a statue and cannot move. The nearest person who can: "model": "${personLabel(personName(called.replace(/[_-]/g, ' ').replace(/\.\w+$/, '')) ?? (/wom[ae]n|female|lady|girl|queen/i.test(called) ? 'woman' : 'man'))}".`); };
export function resolveCast(spec, lib, root, dirs = catalogDirs(), say = console.log) {
  for (const o of spec?.objects ?? []) for (const [n, c] of (o.kind === 'shot' ? o.cast ?? [] : []).entries()) { castOne(o, c, n, lib, root, dirs, say); noStatue(o, c, isModelFile(c.word) ? path.basename(c.word) : String((c.library && lib.get(c.library)?.title) ?? c.word)); }
  return spec;
}
function castOne(o, c, n, lib, root, dirs, say) {
  if (c.file) return; if (!c.library && isModelFile(c.word)) { c.file = modelFile(c.word, root); c.front ??= '+z'; c.up ??= '+y'; return; }      // an own file: this one, before any word is looked at
  if (!c.library && c.word && lib.get(c.word)?.type === 'model3d') c.library = c.word;   // named by its id: this one and no other
  const person = c.library ? null : personFile(c.word, dirs); if (person) { c.file = person; c.front = '+z'; c.up = '+y'; const want = personName(c.word), got = /person-(\w+)\.glb$/.exec(person)[1]; if (got !== want && !told.has(want)) { told.add(want); say(`"${c.word}": ${personLabel(want)} is not in the 3D library on this computer, "${personLabel(got)}" is shown instead (newest library: npm run repos -- library)`); } return; }
  const take = (r) => { if (r) { c.file = r.file; c.front = r.pose.front; c.up = r.pose.up; } return !!r; }; if (c.real && !c.library && take(realVehicle(c.word, { exact: true, dirs }))) return;
  const own = c.library && lib.get(c.library), stock = BUILT_IN.find(([r]) => r.test(String(c.word ?? '').toLowerCase()))?.[1]; let it = own ?? (c.word && !c.library ? pickModel(lib, c.word) : null); if (!it && !stock && c.word && !c.library) it = loadModel(lib, c.word, say);
  if (own && !fs.existsSync(lib.filePath(own)) && lib.root) bringNamed([own.id], { libDir: lib.root, say });
  if (it?.pose?.front && (own || !stock || it.pose.sure > 0.5)) { c.library = it.id; c.file = path.resolve(lib.filePath(it)); c.front = it.pose.front; c.up = it.pose.up ?? '+y'; return; }
  if (!stock) throw new Error(`No 3D model "${c.library ?? c.word}" in the library. Built in: ${BUILT_IN.map(([, n]) => n).join(', ')}.`);
  if (c.real && !c.library && take(realVehicle(c.word, { dirs }))) return;
  c.file = path.join(root, 'public/assets/vehicles', `${stock}.glb`); c.front = '+z'; c.up = '+y'; if (stock === 'walk') { if (TINT[n % TINT.length]) c.tint = TINT[n % TINT.length]; if (/woman|women|girl|lady/i.test(c.word)) c.hair = true; }
}
/** a model that is on the list but not on this computer yet: its file comes from the 3D library next door. Only asked when nothing else fits, so that a story gets the same model as before */
export function loadModel(lib, word, say) { const all = Object.assign(Object.create(Library.prototype), { items: lib.items.filter((i) => i.type === 'model3d' && !i.byName), filePath: () => '/' }), it = pickModel(all, word); return it && lib.root && (bringNamed([it.id], { libDir: lib.root, say }), fs.existsSync(lib.filePath(it))) ? it : null; }
/** the library model for a word (also for a plain list of { items }) */
export function pickModel(lib, word) {
  const fit = (w) => { const base = lib.model ? lib : Object.assign(Object.create(Library.prototype), { items: lib.items, get: () => null, filePath: () => '/' }), all = SPECIAL.test(w) ? base : Object.assign(Object.create(base), { items: lib.items.filter((i) => !SPECIAL.test(`${i.title ?? ''} ${i.id}`.replace(/[_-]/g, ' ')) || tagsOf(i).includes('default')) }); return all.model(w); };
  return fit(word) ?? (ALSO[String(word).toLowerCase()] ? fit(ALSO[String(word).toLowerCase()]) : null);
}
export const blenderForward = (pose) => ({ '+z': '-Y', '-z': '+Y', '+x': '+X', '-x': '-X' })[pose?.front] ?? '-Y';
const OLD_TIMES = /caravel|galleon|pirate|viking|longship|frigate|schooner|sailing|medieval|ancient|steam|biplane|triplane|zeppelin|ww1|ww2|spitfire|carriage|wreck|ruin/i;

export class Library {
  constructor(root) {
    this.root = root;
    this.indexFile = path.join(root, 'index.json');
    this.items = fs.existsSync(this.indexFile) ? JSON.parse(fs.readFileSync(this.indexFile, 'utf8')).items : [];
    // real recordings that come with the app (library/starter, made by scripts/dev/starter-sounds.py); never written into index.json
    const own = path.join(root, 'starter/sounds.json'); if (fs.existsSync(own)) { const had = new Set(this.items.map((i) => i.id)); this.items.push(...JSON.parse(fs.readFileSync(own, 'utf8')).items.filter((i) => !had.has(i.id)).map((i) => ({ ...i, starter: true }))); }
  }
  save() {
    fs.mkdirSync(this.root, { recursive: true });
    fs.writeFileSync(this.indexFile, JSON.stringify({ version: 1, items: this.items.filter((i) => !i.starter) }, null, 2) + '\n');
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

  /** the 3D model for a word: an id, else a model of that kind ("helicopter"), else a tag or a word of the title. Only free licences without conditions that stop a video */
  /** auto = nobody named this model, only the kind of vehicle: then no caravel or biplane in a story about today */
  model(word, { auto = false } = {}) {
    const own = this.get(word); if (own?.type === 'model3d') return own;
    const w = String(word).toLowerCase().trim(), ok = this.items.filter((i) => i.type === 'model3d' && !i.byName && i.risk !== 'blocked' && i.risk !== 'share-alike' && !(auto && OLD_TIMES.test(`${i.id} ${i.title ?? ''} ${(i.tags ?? []).join(' ')}`)) && fs.existsSync(this.filePath(i))), kind = { walk: 'person', walker: 'person', soldier: 'soldier' }[w] ?? w;
    const score = (i) => { const tags = (i.tags ?? []).map((t) => String(t).toLowerCase()), title = String(i.title ?? i.id).toLowerCase(); return (tags.includes(w) || tags.includes(kind) ? 4 : 0) + (i.pose?.kind === kind ? 3 : 0) + (new RegExp(`\\b${w.replace(/[^\w ]/g, '')}\\b`).test(title.replace(/[-_]/g, ' ')) ? 2 : 0); };
    const best = ok.map((i) => [score(i) + (score(i) && i.pose?.sure > 0.5 ? 0.5 : 0) + (score(i) && tagsOf(i).includes('default') ? 9 : 0), i]).filter(([s]) => s > 0).sort((a, b) => b[0] - a[0] || String(a[1].id).localeCompare(b[1].id)); return best[0]?.[1];
  }
  search(query = '', { type, safe = true } = {}) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return this.items.filter((i) => {
      if (type && i.type !== type) return false;
      if (i.risk === 'blocked' || (safe && i.risk === 'share-alike')) return false;
      const hay = [i.title, i.creator, i.source, ...(i.tags ?? [])].join(' ').toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }

  /** Returns a list of problems (empty = library is clean). `waiting` collects the files that only have not been loaded yet: they come by themselves when a story names them */
  verify(waiting = [], dirs = catalogDirs()) {
    const bad = [], source = bringable(dirs);
    for (const i of this.items) {
      const full = this.filePath(i);
      if (!i.license) bad.push(`${i.id}: no licence recorded`);
      if (classifyLicense(i.license).risk === 'blocked') bad.push(`${i.id}: licence "${i.license}" not safe for commercial use`);
      if (i.attribution_required && !i.attribution) bad.push(`${i.id}: attribution required but missing`);
      if (!fs.existsSync(full)) { if (source(i)) waiting.push(i.id); else bad.push(`${i.id}: file missing (${i.file})`); continue; }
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
  return EXT[type]?.includes(e) ? e : { image: '.jpg', video: '.mp4', audio: '.mp3', model3d: '.glb', map: '.json', hdri: '.hdr', texture: '.jpg' }[type];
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
