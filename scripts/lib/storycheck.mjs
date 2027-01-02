// Finds wrong fields in a story before anything is built: one message with the scene number, the wrong field and the right name.
import fs from 'node:fs';
import { cutoutProblems } from './cutout.mjs';
import { pinProblems } from './pins3d.mjs';
import { trackProblems } from './track.mjs';

/** fields of a scene that has a "visual" (scenes with "use" are checked by the catalogue, presets.ts) */
export const SCENE_FIELDS = ['narration', 'say', 'visual', 'duration', 'cue', 'transition', 'cam', 'speedRamp', 'freeze', 'reverse', 'caption', 'avoid', 'fx', 'track', 'cutout', 'overlay', 'overlays', 'sfx', 'sfxVolume', 'cues', 'bed', 'credits', 'creditIds', 'opens', 'closes'];
const ANY = ['type', 'credits', 'blender'];
export const VISUAL_FIELDS = {
  video: ['file', 'library', 'offset', 'assetDuration'], image: ['file', 'library', 'offset'], title: ['text', 'sub', 'theme'],
  geo: ['spec'], infographic: ['spec'], '3d': ['spec'], blender: ['spec', 'res', 'samples', 'labels'], scene: ['order', 'spec', 'dur', 'mode'],
};
/** other names people write -> ours */
const ALIAS = { src: 'file', path: 'file', url: 'file', filename: 'file', clip: 'file', start: 'offset', mediaOffset: 'offset', in: 'offset', from: 'offset', text: 'narration', voiceover: 'narration', script: 'narration', dur: 'duration', length: 'duration', seconds: 'duration', subtitle: 'sub', heading: 'text' };
const dist = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 0; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; };
const right = (k, known) => { const a = ALIAS[k]; if (a && known.includes(a)) return a; const low = k.toLowerCase(), best = known.map((x) => [dist(low, x.toLowerCase()), x]).sort((p, q) => p[0] - q[0])[0]; return best && best[0] <= Math.max(1, Math.ceil(k.length / 3)) ? best[1] : null; };
const wrong = (k, known, where) => { const r = right(k, known); return `${where} does not know "${k}".${r ? ` The right name is "${r}".` : ''} It takes: ${known.join(', ')}.`; };

/** Accepts "src" as well as "file" (changes the story), returns the list of problems. */
export function storyProblems(story, { exists = fs.existsSync } = {}) {
  const out = [];
  if (!Array.isArray(story.scenes)) return out;
  const list = (x, at) => { for (const k of ['credits', 'creditIds']) if (x[k] !== undefined && !(Array.isArray(x[k]) && x[k].every((y) => typeof y === 'string'))) out.push(`${at}: "${k}" is a list of ${k === 'credits' ? 'lines' : 'library ids'}, such as ["..."].`); }; list(story, 'Story');
  story.scenes.forEach((s, i) => {
    const at = `Scene ${i + 1}`; if (!s || typeof s !== 'object') { out.push(`${at}: a scene is an object such as {"use":"map.country","place":"Japan","say":"..."}.`); return; }
    if (s.duration !== undefined && !(Number(s.duration) > 0)) out.push(`${at}: "duration" is a number of seconds above 0, got ${JSON.stringify(s.duration)}.`);
    list(s, at); out.push(...cutoutProblems(s.cutout, at, exists)); out.push(...trackProblems(s.track, s.use ? { type: 'map' } : s.visual, at, exists));
    if (/^(shot\.(?!cutout)|cut\.|map\.city$)/.test(s.use ?? '')) out.push(...pinProblems(s.labels, at, s.use === 'shot.build' && Array.isArray(s.objects) ? s.objects.map((x) => x?.name ?? x?.model) : null)); else if (s.visual?.type === 'blender') out.push(...pinProblems(s.visual.labels, at));
    if (s.use) return;
    for (const k of Object.keys(s)) if (!k.startsWith('_') && !SCENE_FIELDS.includes(k)) out.push(`${at}: ${wrong(k, k === 'template' || k === 'scene' ? [...SCENE_FIELDS, 'use'] : SCENE_FIELDS, 'a scene')}${k === 'template' || k === 'scene' ? ' For a ready-made scene write "use" (node scripts/scenes.mjs lists them).' : ''}`);
    const v = s.visual; if (v === undefined) { if (!String(s.narration ?? s.say ?? '').trim()) out.push(`${at}: needs "use" (a ready-made scene) or "visual" (your own picture, clip or spec).`); return; }
    if (!v || typeof v !== 'object') { out.push(`${at}: "visual" is an object such as {"type":"video","file":"clip.mp4"}, got ${JSON.stringify(v)}.`); return; }
    if (v.src !== undefined) { v.file ??= v.src; delete v.src; }
    const known = VISUAL_FIELDS[v.type]; if (!known) { const r = v.type && right(String(v.type), Object.keys(VISUAL_FIELDS)); out.push(`${at}: visual ${v.type === undefined ? 'has no "type"' : `"type" is "${v.type}", which is not known`}.${r ? ` The right name is "${r}".` : ''} Use one of: ${Object.keys(VISUAL_FIELDS).filter((k) => k !== 'scene').join(', ')}.`); return; }
    for (const k of Object.keys(v)) if (!k.startsWith('_') && !ANY.includes(k) && !known.includes(k)) out.push(`${at}: ${wrong(k, known, `visual "${v.type}"`)}`);
    if (v.type === 'video' || v.type === 'image') {
      if (v.file === undefined && !v.library) out.push(`${at}: visual "${v.type}" needs "file" (path of the ${v.type}) or "library" (an id of the library).`);
      else if (v.file !== undefined && typeof v.file !== 'string') out.push(`${at}: visual "file" is a path, got ${JSON.stringify(v.file)}.`);
      else if (v.file && !exists(v.file)) out.push(`${at}: the file ${v.file} is not there.`);
    } else if (known.includes('spec') && v.type !== 'scene' && (!v.spec || typeof v.spec !== 'object')) out.push(`${at}: visual "${v.type}" needs "spec" (an object, see docs/job-files.md).`);
  });
  return out;
}
