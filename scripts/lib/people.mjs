// Ready people of the 3D library (assets/people/<name>, made by scripts/blender/cutouts.py and scripts/dev/pack-cutouts.py) and the ready
// grounds (assets/grounds). They are read where they are, never copied into this repository, and only the moves a story shows are loaded.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { isModelFile } from './body.mjs';
import { personLabel, personName } from './library.mjs';
import { catalogDirs } from './venoxalSources.mjs';

const git = (dir, ...a) => spawnSync('git', ['-C', dir, ...a], { encoding: 'utf8', timeout: 600000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
/** makes sure that files of the library are on this computer: a small copy (npm run repos) has them only on the list and fetches them now */
export function need(dir, files, run = git) {
  const gone = () => files.filter((f) => !fs.existsSync(path.join(dir, f))), first = gone(); if (!first.length) return 0;
  const patterns = [...new Set(first.map((f) => `/${f.replace(/-\d\d\.avif$/, '-*.avif')}`))];
  if (String(run(dir, 'config', 'core.sparseCheckout').stdout).trim() === 'true') { const r = run(dir, 'sparse-checkout', 'add', ...patterns); if (r.status && gone().length) throw new Error(`the pictures of the ready person could not be fetched: ${String(r.stderr).trim().split('\n').at(-1)}`); }
  if (gone().length) throw new Error(`${gone().length} pictures of the ready person are missing in ${dir} (first: ${gone()[0]}). Get the newest library: git -C "${dir}" pull`);
  return first.length;
}
/** who stands in while the pictures of a person are not made yet, and the scenes already told about */
const standIn = (name) => (/woman|girl/.test(name) ? 'woman' : 'man'), told = new Set();
/** the folder of a ready person: { dir, name, sheet }. Never another person without a word: `say` names who is shown instead */
export function readyPerson(word, dirs = catalogDirs(), say = console.log) {
  if (isModelFile(word)) throw new Error(`shot.cutout shows ready pictures, it cannot show the model file ${word}. That file works in shot.person, shot.walk, shot.fall.`);
  const asked = personName(String(word ?? '').replace(/^old(?=(wo)?man$)/i, 'old ')), at = (n) => dirs.find((d) => fs.existsSync(path.join(d, 'assets/people', n, 'people.json'))), name = asked && !at(asked) && at(standIn(asked)) ? standIn(asked) : asked, dir = name && at(name);
  if (dir && name !== asked && !told.has(asked)) { told.add(asked); say(`shot.cutout: no ready pictures of "${personLabel(asked)}" yet, "${name}" is shown instead. The real ${personLabel(asked)}: shot.person or shot.walk.`); }
  if (dir) return { dir, name, sheet: JSON.parse(fs.readFileSync(path.join(dir, 'assets/people', name, 'people.json'), 'utf8')) };
  const all = [...new Set(dirs.flatMap((d) => { const p = path.join(d, 'assets/people'); return fs.existsSync(p) ? fs.readdirSync(p).filter((n) => fs.existsSync(path.join(p, n, 'people.json'))) : []; }))];
  throw new Error(all.length ? `there are no ready pictures of "${word}" yet, only of: ${all.sort().map(personLabel).join(', ')}. In Blender every person works: shot.person, shot.walk.` : 'ready people are in Venoxal-3d-library: run "npm run repos" (or set VENOXAL_3D_LIBRARY).');
}
/** the moves one person shows: what is asked for, and what comes by itself before, between and after */
export function movesOf(x) {
  const m = new Set([...(x.acts ?? []).map((a) => a.do), ...(x.action ? [x.action] : [])]); m.add('idle'); if (x.from && x.to) { m.add('walk'); m.add('run'); } return [...m];
}
/** puts the pictures into the spec of a scene: who = { sheet, files } */
export function attachPeople(spec, dirs = catalogDirs(), run) {
  if (!spec) return spec;
  for (const x of [...(spec.scene === 'cutout' ? [spec] : []), ...(spec.scene === 'map' ? (spec.elements ?? []).filter((e) => e.type === 'person') : [])]) {
    const p = readyPerson(x.model ?? 'man', dirs), base = path.posix.join('assets/people', p.name), keys = movesOf(x).flatMap((m) => p.sheet.cams.map((c) => `${m}-${c}`)), lost = keys.find((k) => !p.sheet.clips[k]); if (lost) throw new Error(`the ready person "${p.name}" has no move "${lost}"`);
    const files = Object.fromEntries(keys.map((k) => [k, Array.from({ length: p.sheet.sides }, (_, i) => `${base}/${k}-${String(i).padStart(2, '0')}.avif`)])); need(p.dir, Object.values(files).flat(), run);
    x.who = { sheet: { ...p.sheet, clips: Object.fromEntries(keys.map((k) => [k, p.sheet.clips[k]])) }, files: Object.fromEntries(Object.entries(files).map(([k, l]) => [k, l.map((f) => path.join(p.dir, f))])) };
  }
  if (spec.scene === 'cutout' && spec.ground && !spec.picture) {
    const dir = dirs.find((d) => fs.existsSync(path.join(d, 'assets/grounds/grounds.json'))), g = dir && JSON.parse(fs.readFileSync(path.join(dir, 'assets/grounds/grounds.json'), 'utf8'))[spec.ground]; if (!g) throw new Error(`the ready ground "${spec.ground}" is not in the 3D library on this computer: npm run repos`);
    const { file, ...size } = g; spec.picture = { image: path.join(dir, 'assets/grounds', file), ...size };
  }
  return spec;
}
