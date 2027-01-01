// Reads a story.json. File names in it may be written relative to the story file or to the current folder.
import { jsonProblem } from './where.mjs';
import { bringNamed } from './bring.mjs';
import fs from 'node:fs'; import path from 'node:path';
const FILE = /\.(m4a|mp3|wav|ogg|opus|aac|flac|png|jpe?g|webp|svg|mp4|mov|webm|glb|gltf|fbx|obj|blend|json|geojson|hdr|exr|ttf|otf|woff2?|srt)$/i;
/** a file that is not where the story says: the same name (or the same name with another ending) near the story or in the library */
const told = new Set();
export function lost(x, dir, say = console.log) {
  const base = path.basename(x).toLowerCase(), stem = base.replace(/\.\w+$/, ''), kind = (f) => [/\.(m4a|mp3|wav|ogg|opus|aac|flac)$/i, /\.(png|jpe?g|webp|svg)$/i, /\.(mp4|mov|webm)$/i, /\.(glb|gltf|fbx|obj|blend)$/i].findIndex((r) => r.test(f)), all = [];
  const walk = (d, deep) => { let l; try { l = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of l) if (e.isDirectory()) { if (deep && !/^(node_modules|\..*|tiles|ground|blender|scenes?cache)$/.test(e.name)) walk(path.join(d, e.name), deep - 1); } else all.push(path.join(d, e.name)); };
  walk(dir, 3); walk(path.resolve('library/media'), 2);
  const f = all.find((q) => path.basename(q).toLowerCase() === base) ?? all.find((q) => path.basename(q).toLowerCase().replace(/\.\w+$/, '') === stem && kind(q) >= 0 && kind(q) === kind(x));
  if (f && !told.has(x)) { told.add(x); say(`fixed: ${x} is not there, ${path.relative(process.cwd(), f)} is used`); } return f;
}
export function besideStory(x, dir) {
  if (Array.isArray(x)) return x.map((v) => besideStory(v, dir)); if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, besideStory(v, dir)]));
  if (typeof x !== 'string' || x.length > 300 || !FILE.test(x) || /^[a-z]+:\/\//i.test(x) || fs.existsSync(x)) return x; const f = path.join(dir, x); return !path.isAbsolute(x) && fs.existsSync(f) ? f : lost(x, dir) ?? x;
}
export const readStory = (file) => { if (!fs.existsSync(file)) { console.error(`${file} is not there.`); process.exit(1); } const text = fs.readFileSync(file, 'utf8'); let s; try { s = JSON.parse(text); } catch (e) { console.error(jsonProblem(text, e, path.basename(file))); process.exit(1); } bringNamed(s); return besideStory(s, path.dirname(path.resolve(file))); };

/** JSON on one line, with a space after commas and colons outside of texts */
export function tidy(x) { if (Array.isArray(x)) return `[${x.map(tidy).join(', ')}]`; if (x && typeof x === 'object') { const l = Object.entries(x).filter(([, v]) => v !== undefined); return l.length ? `{ ${l.map(([k, v]) => `${JSON.stringify(k)}: ${tidy(v)}`).join(', ')} }` : '{}'; } return JSON.stringify(x) ?? 'null'; }
/** a story as text that is easy to change: one line per field, one line per scene (a long scene: a few lines) */
export function formatStory(story) {
  const scene = (s) => { const t = tidy(s); if (t.length <= 260) return `    ${t}`; const rows = ['']; for (const [a, b] of Object.entries(s)) { const x = `${JSON.stringify(a)}: ${tidy(b)}`; if (rows.at(-1) && rows.at(-1).length + x.length > 200) rows.push(''); rows[rows.length - 1] += (rows.at(-1) ? ', ' : '') + x; } return `    { ${rows.join(',\n      ')} }`; };
  const top = Object.entries(story).filter(([k]) => k !== 'scenes').map(([k, v]) => `  ${JSON.stringify(k)}: ${tidy(v)}`); if (story.scenes) top.push(`  "scenes": [\n${story.scenes.map(scene).join(',\n')}\n  ]`); return `{\n${top.join(',\n')}\n}\n`;
}
