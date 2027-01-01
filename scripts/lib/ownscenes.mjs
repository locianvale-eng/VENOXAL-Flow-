// Scenes that were once written for a video and are ready-made now: library/scenes/<name>.json, used as {"use": "my.<name>", ...fields}.
// { "what", "fields": {name: default}, "scene": {a scene of a story; "{name}" stands for a field} }. Drawings in Python lie in scripts/film/own/<name>.py.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { keptScenes } from './kept.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const OWN_DIR = path.join(root, 'library/scenes'), CODE_DIR = path.join(root, 'scripts/film/own');
/** those of this computer, and those that were kept in Venoxal-3d-library (npm run keep) */
export function ownScenes(dir = OWN_DIR, kept = dir === OWN_DIR ? keptScenes() : {}) { const out = { ...kept }; let l = []; try { l = fs.readdirSync(dir).filter((f) => f.endsWith('.json')); } catch { return out; } for (const f of l) out[`my.${f.slice(0, -5)}`] = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); return out; }
const isFieldless = (k) => ['use', 'say', 'narration', 'cue', 'caption', 'duration', 'transition', 'sfx', 'overlays', 'overlay', 'fx', 'cam', 'avoid', 'credits', 'creditIds'].includes(k);
/** "{field}" alone keeps numbers and lists as they are, inside a text it becomes text */
export function fill(x, v) {
  if (Array.isArray(x)) return x.map((y) => fill(y, v)); if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, y]) => [k, fill(y, v)]).filter(([, y]) => y !== undefined));
  if (typeof x !== 'string') return x; const all = /^\{(\w+)\}$/.exec(x); if (all && all[1] in v) return v[all[1]]; return x.replace(/\{(\w+)\}/g, (m, k) => (k in v ? String(v[k]) : m));
}
/** every "my.x" of a story becomes the scene it stands for. Returns the problems */
export function fillOwnScenes(story, all = ownScenes()) {
  const bad = [];
  (story.scenes ?? []).forEach((s, i) => {
    if (typeof s?.use !== 'string' || !s.use.startsWith('my.')) return; const o = all[s.use]; if (!o) { bad.push(`Scene ${i + 1}: there is no own scene "${s.use}". There are: ${Object.keys(all).join(', ') || 'none yet'}.`); return; }
    const fields = Object.keys(o.fields ?? {}), wrong = Object.keys(s).filter((k) => !isFieldless(k) && !fields.includes(k)); if (wrong.length) { bad.push(`Scene ${i + 1}: ${s.use} has no field "${wrong[0]}". It has: ${fields.join(', ') || 'none'}.`); return; }
    const rest = Object.fromEntries(Object.entries(s).filter(([k]) => isFieldless(k) && k !== 'use')), sc = fill(o.scene, { ...o.fields, ...s }), code = sc.visual?.spec?.film === 'own' && (o.code ?? path.join(CODE_DIR, `${sc.visual.spec.script}.py`)); if (code && o.code) sc.visual.spec.file = o.code;
    if (code) { if (!fs.existsSync(code)) { bad.push(`Scene ${i + 1}: ${path.relative(root, code)} is missing.`); return; } sc.visual.spec.sha = crypto.createHash('sha1').update(fs.readFileSync(code)).digest('hex').slice(0, 8); }
    if (sc.visual && rest.say !== undefined) { rest.narration ??= rest.say; delete rest.say; } story.scenes[i] = { ...sc, ...rest };
  });
  return bad;
}
/** a scene of a story as a template: values given as fields are replaced by their names */
export function template(scene, fields) {
  const { say: _s, narration: _n, cue: _c, cues: _q, transition: _t, ...s } = structuredClone(scene), names = Object.entries(fields).sort((a, b) => String(b[1]).length - String(a[1]).length);
  const swap = (x) => { if (Array.isArray(x)) return x.map(swap); if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, y]) => [k, swap(y)])); for (const [k, v] of names) if (x === v || (typeof x === 'number' && x === Number(v))) return `{${k}}`; if (typeof x === 'string') for (const [k, v] of names) if (String(v).length > 2) x = x.split(String(v)).join(`{${k}}`); return x; };
  return Object.fromEntries(Object.entries(s).map(([k, v]) => [k, k === 'use' ? v : swap(v)]));
}
