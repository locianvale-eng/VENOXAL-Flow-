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
    if (/^(shot|cut)\./.test(s.use ?? '')) out.push(...pinProblems(s.labels, at, s.use === 'shot.build' && Array.isArray(s.objects) ? s.objects.map((x) => x?.name ?? x?.model) : null)); else if (s.visual?.type === 'blender') out.push(...pinProblems(s.visual.labels, at));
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

const QUESTION_WORDS = /\b(what if|why|how|wait|nobody|never|impossible|vanished|disappeared|secret|strangest|mystery|hidden|real reason|could|imagine)\b/i;
const ANSWER_WORDS = /\b(the answer is|here'?s why|that'?s why|that is why|the real reason|it turns out|because in reality|the secret was|the truth is)\b/i;
const HYPOTHETICAL_RE = /\b(what if|imagine if|suppose|hypothetically|if we built|if humans|if humanity|what would happen|could we ever)\b/i;
const CONDITIONAL_RE = /\b(would|could|might|may|if|imagine|suppose|hypothetically|never|impossible|wouldn't|couldn't|won't)\b/i;
const REAL_ASSERT_RE = /\b(in fact|in reality|actually happened|really happened|officially built|proven true|historians agree)\b/i;
const COMMON_CAPS = new Set('The A An And But Or So If Then Than That This These Those There Here It Its He She They We You I First Second Third Today Now Later Before After While When Where Why How What Who Out Inside Every Even Because Worse Still Also Only Many Most Some Any'.split(' '));
const estDur = (s) => {
  if (Number(s?.duration) > 0) return Number(s.duration);
  if (Number(s?.dur) > 0) return Number(s.dur);
  const t = String(s?.say ?? s?.narration ?? '').trim();
  if (!t) return 3.0;
  return Math.max(2.0, t.split(/\s+/).length / 2.6);
};
const cueFrac = (c, words) => {
  if (typeof c === 'number' && Number.isFinite(c)) return c;
  if (c && typeof c === 'object') {
    if (typeof c.t === 'number') return c.t;
    const w = c.t?.word ?? c.word ?? c.on?.t?.word;
    if (w && words.length) {
      const idx = words.findIndex((x) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '') === String(w).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''));
      if (idx >= 0) return { frac: idx / words.length };
    }
  }
  return null;
};

/** Pre-render warnings only (never edits words): returns one-line warnings naming each Scene N. */
export function storyCheckWarnings(story) {
  const scenes = Array.isArray(story?.scenes) ? story.scenes : [];
  if (!scenes.length) return [];
  const out = [];
  const durs = scenes.map(estDur);
  const starts = [];
  let acc = 0;
  for (const d of durs) { starts.push(acc); acc += d; }
  const total = Math.max(0.1, acc);

  // 1. First 2 seconds do not show the strange question
  const s0 = scenes[0] ?? {};
  const earlyTextParts = [s0.title, s0.text];
  const s0Spoken = String(s0.say ?? s0.narration ?? '').trim();
  if (s0Spoken) {
    const firstSlice = s0Spoken.split(/\s+/).slice(0, 8).join(' ');
    earlyTextParts.push(firstSlice);
  }
  for (const ov of [...(s0.overlay ?? []), ...(s0.overlays ?? [])]) if (ov?.text) earlyTextParts.push(ov.text);
  const earlyText = earlyTextParts.filter(Boolean).join(' ');
  const hasOpeningHook = Boolean(story.opening || /^hook\./.test(s0.use ?? '') || s0.opens);
  const hasEarlyQuestion = /\?/.test(earlyText) || QUESTION_WORDS.test(earlyText);
  if (!hasOpeningHook && !hasEarlyQuestion) {
    out.push('Scene 1: the first 2 seconds do not show the strange question');
  }

  // 2. The answer comes before the last 20% of the video
  const cutoff = total * 0.8;
  const openMap = new Map();
  let mainOpen = null;
  scenes.forEach((s, i) => {
    const endT = starts[i] + durs[i];
    const spoken = String(s?.say ?? s?.narration ?? '').trim();
    const opens = Array.isArray(s?.opens) ? s.opens : s?.opens ? [s.opens] : [];
    for (const q of opens) { if (!mainOpen) mainOpen = String(q); openMap.set(String(q), i + 1); }
    const closes = Array.isArray(s?.closes) ? s.closes : s?.closes ? [s.closes] : [];
    let warnedAns = false;
    for (const q of closes) {
      if (String(q) === mainOpen && endT < cutoff - 0.05) {
        out.push(`Scene ${i + 1}: the answer comes before the last 20% of the video (${endT.toFixed(1)}s of ${total.toFixed(1)}s)`);
        warnedAns = true;
      }
    }
    if (!warnedAns && scenes.length >= 3 && i > 0 && i < scenes.length - 1 && endT < cutoff - 0.05 && ANSWER_WORDS.test(spoken)) {
      out.push(`Scene ${i + 1}: the answer comes before the last 20% of the video (${endT.toFixed(1)}s of ${total.toFixed(1)}s)`);
    }
  });

  // 3. More than 4 seconds without a new picture, fact or turn
  scenes.forEach((s, i) => {
    const dur = durs[i];
    if (dur <= 4.0) return;
    const spoken = String(s?.say ?? s?.narration ?? '').trim();
    const words = spoken ? spoken.split(/\s+/) : [];
    const beats = [0, dur];
    const addBeat = (v) => {
      const r = cueFrac(v, words);
      if (typeof r === 'number' && r > 0 && r < dur) beats.push(r);
      else if (r && typeof r === 'object') beats.push(r.frac * dur);
    };
    for (const arr of [s.overlay, s.overlays, s.elements, s.pins, s.routes, s.actions, s.styles, s.keys, s.camera, s.visual?.spec?.camera, s.visual?.spec?.objects]) {
      if (Array.isArray(arr)) arr.forEach(addBeat);
    }
    // Sentence turns / facts inside narration also break up narration pace if multiple distinct sentences/turns exist
    const sents = spoken ? spoken.split(/(?<=[.!?।])\s+/).filter(Boolean) : [];
    if (sents.length > 1) {
      let cWords = 0;
      for (let k = 0; k < sents.length - 1; k++) {
        cWords += sents[k].split(/\s+/).length;
        if (words.length) beats.push((cWords / words.length) * dur);
      }
    }
    beats.sort((a, b) => a - b);
    let maxGap = 0;
    for (let k = 1; k < beats.length; k++) maxGap = Math.max(maxGap, beats[k] - beats[k - 1]);
    if (maxGap > 4.05) {
      out.push(`Scene ${i + 1}: more than 4 seconds (${maxGap.toFixed(1)}s) without a new picture, fact or turn`);
    }
  });

  // 4. A number, date or name without a source in the story file
  const globalSources = Array.isArray(story.sources) ? story.sources.filter((x) => typeof x === 'string' && x.trim()) : (typeof story.sources === 'string' && story.sources.trim() ? [story.sources.trim()] : []);
  scenes.forEach((s, i) => {
    const hasSceneSource = Boolean((typeof s.source === 'string' && s.source.trim()) || [...(s.overlay ?? []), ...(s.overlays ?? [])].some((o) => o?.type === 'source' && String(o.text ?? '').trim()));
    if (hasSceneSource || globalSources.length > 0) return;
    const txt = [s?.say, s?.narration, s?.text, ...(s?.overlay ?? []).map((o) => o?.text), ...(s?.overlays ?? []).map((o) => o?.text)].filter(Boolean).join(' ');
    if (!txt.trim()) return;
    const numHit = /(?:\$|€|£)?\b\d[\d,.]*(?:\s*(?:%|percent|million|billion|trillion|thousand|km|kilometres?|kilometers?|m|meters?|metres?|years?|days?))?\b/i.exec(txt)?.[0];
    const dateHit = /\b(?:1[0-9]{3}|20[0-9]{2}|january|february|march|april|may|june|july|august|september|october|november|december)\b/i.exec(txt)?.[0];
    let nameHit = null;
    for (const m of txt.matchAll(/(?<=[a-z,;:]\s+)([A-Z][a-z]{2,}(?:\s+[A-Z][a-z]{2,})*)/g)) {
      if (!COMMON_CAPS.has(m[1].split(' ')[0])) { nameHit = m[1]; break; }
    }
    const hit = dateHit || numHit || nameHit;
    if (hit) {
      out.push(`Scene ${i + 1}: number, date or name ("${hit}") has no source in the story file`);
    }
  });

  // 5. A "what if" idea told as if it were real
  const fullStoryText = [story.title, ...scenes.map((s) => s?.say ?? s?.narration ?? '')].filter(Boolean).join(' ');
  const isWhatIfStory = HYPOTHETICAL_RE.test(fullStoryText);
  if (isWhatIfStory) {
    scenes.forEach((s, i) => {
      const spoken = String(s?.say ?? s?.narration ?? '').trim();
      if (!spoken) return;
      if (REAL_ASSERT_RE.test(spoken)) {
        out.push(`Scene ${i + 1}: a "what if" idea is told as if it were real`);
      } else if (i > 0 && spoken.split(/\s+/).length >= 6 && !CONDITIONAL_RE.test(spoken) && !HYPOTHETICAL_RE.test(spoken)) {
        out.push(`Scene ${i + 1}: a "what if" idea is told as if it were real`);
      }
    });
  }

  return out;
}
