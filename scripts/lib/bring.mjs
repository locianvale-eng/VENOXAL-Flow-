// Files of Venoxal-3d-library come to the app one by one, only when a story names them: nothing of that library is kept in this repository.
import fs from 'node:fs';
import path from 'node:path';
import { keptItems } from './kept.mjs';
import { catalogDirs } from './venoxalSources.mjs';

const read = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')).items ?? []; } catch { return []; } };
/** every text inside a story */
function* texts(x) { if (typeof x === 'string') yield x; else if (x && typeof x === 'object') for (const v of Object.values(x)) yield* texts(v); }

/** -> (item) => can its file still come by itself? It lies in Venoxal-3d-library next door, or that library is not on this computer yet, or it is an import that `npm run get` fetches again */
export function bringable(dirs = catalogDirs()) {
  const from = dirs.find((d) => fs.existsSync(path.join(d, 'assets/index.json'))), at = new Map(from ? read(path.join(from, 'assets/index.json')).map((i) => [i.id, path.join(from, 'assets', i.file)]) : []); for (const k of keptItems(from)) at.set(k.id, k.at);
  return (i) => /^got-/.test(i.id) || (from ? fs.existsSync(at.get(i.id) ?? '') : /^(v3d|vhdr|vsfx|vmus)-/.test(i.id));
}

/** Copies the library files that `story` names by id or by path and that are not here yet. Returns their ids. */
export function bringNamed(story, { libDir = path.resolve(import.meta.dirname, '../../library'), env = process.env, say = console.log } = {}) {
  const words = new Set(texts(story)), asked = read(path.join(libDir, 'index.json')).filter((i) => !fs.existsSync(path.join(libDir, i.file)) && (words.has(i.id) || [...words].some((w) => path.resolve(w) === path.join(libDir, i.file) || path.normalize(w) === path.join('library', i.file))));
  if (!asked.length) return [];
  const from = catalogDirs(env).find((d) => fs.existsSync(path.join(d, 'assets/index.json'))), theirs = new Map(from ? read(path.join(from, 'assets/index.json')).map((i) => [i.id, path.join(from, 'assets', i.file)]) : []), done = [];
  for (const k of keptItems(from)) theirs.set(k.id, k.at);
  for (const i of asked) {
    const src = theirs.get(i.id); if (!src || !fs.existsSync(src)) { if (i.id.startsWith('v3d-')) say(`${i.id} is in Venoxal-3d-library, which is not on this computer: npm run repos -- library`); continue; }
    const dst = path.join(libDir, i.file); fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.copyFileSync(src, `${dst}.part`); fs.renameSync(`${dst}.part`, dst); done.push(i.id);
  }
  if (done.length) say(`from Venoxal-3d-library: ${done.join(', ')}`);
  return done;
}
