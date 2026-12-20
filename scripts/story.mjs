#!/usr/bin/env node
// node scripts/story.mjs story.json out.job.json
// story.json: { title, aspect:"16:9"|"9:16"|"1:1", resolution:"1080p", fps:30,
//   voice:"/abs/voice.wav", music:{file,volume}, captions:true|{y,fontSize,color,animation},
//   scenes:[{ narration:"...", duration?:s, visual:{type:"geo"|"infographic",spec:{...}} |
//             {type:"image"|"video", file|library}, transition?:"fade" }] }
// Timing: with `voice`, each scene's narration is aligned to the real voice (sync.mjs); otherwise ~15 chars/sec.
// Geo/infographic spec times are LOCAL to the scene (0 = scene start).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { splitSentences, weightOf, detectSpeech, alignSentences } from './lib/sync.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [inFile, outFile] = process.argv.slice(2);
if (!inFile || !outFile) { console.error('usage: story.mjs story.json out.job.json'); process.exit(2); }
const story = JSON.parse(fs.readFileSync(inFile, 'utf8'));
const base = JSON.parse(fs.readFileSync(path.join(root, 'examples/shrine.job.json'), 'utf8'));
const aspect = story.aspect ?? '16:9';
const scenes = story.scenes ?? [];
if (!scenes.length) { console.error('story has no scenes'); process.exit(1); }

// ---- timing ----
const allSentences = scenes.map((s) => splitSentences(s.narration ?? ''));
let sentenceTimes; // per scene: [{text,start,end}]
let total;
if (story.voice) {
  const flat = allSentences.flat();
  const { segs, duration } = detectSpeech(story.voice);
  const al = alignSentences(flat, segs);
  let k = 0;
  sentenceTimes = allSentences.map((ss) => ss.map(() => al[k++]));
  total = duration + (story.tail ?? 0.8);
} else {
  let t = 0;
  sentenceTimes = allSentences.map((ss, i) => {
    const out = ss.map((text) => { const d = Math.max(1.2, weightOf(text) / 14); const r = { text, start: t, end: t + d }; t += d; return r; });
    if (scenes[i].duration && out.length) { const need = scenes[i].duration - (out.at(-1).end - out[0].start); if (need > 0) t += need; }
    return out;
  });
  total = t + (story.tail ?? 0.5);
}
// scene boundaries: scene i starts where its first sentence starts (scene 0 at 0), ends where next starts
const starts = scenes.map((s, i) => (i === 0 ? 0 : sentenceTimes[i].length ? sentenceTimes[i][0].start : (scenes[i - 1].duration ? 0 : 0)));
for (let i = 1; i < starts.length; i++) if (!sentenceTimes[i].length) starts[i] = starts[i - 1] + (scenes[i - 1].duration ?? 3);
// snap each boundary to the middle of the gap between last sentence of prev and first of next
for (let i = 1; i < starts.length; i++) {
  const prev = sentenceTimes[i - 1].at(-1), next = sentenceTimes[i][0];
  if (prev && next) starts[i] = +((prev.end + next.start) / 2).toFixed(3);
}
const ends = starts.map((_, i) => (i + 1 < starts.length ? starts[i + 1] : total));

// ---- job ----
const j = base;
const vtrack = j.project.tracks.find((t) => t.type === 'video');
const ttrack = j.project.tracks.find((t) => t.type === 'text');
const tmpl = vtrack.clips[0];
for (const t of j.project.tracks) t.clips = [];
j.assets = {}; j.audio = [];
j.project.title = story.title ?? 'Story';
j.project.duration = +total.toFixed(3);
j.project.filterIntensity = 0;
j.project.effects = { blur: 0, glow: 0, glitch: 0, vignette: 0, grain: 0 };
j.project.exportSettings = { ...(j.project.exportSettings ?? {}), resolution: story.resolution ?? '1080p', aspectRatio: aspect, frameRate: story.fps ?? 30 };
if (story.grade) Object.assign(j.project.adjustments, story.grade);

scenes.forEach((s, i) => {
  const id = `scene${i + 1}`, v = s.visual ?? { type: 'title', text: s.narration };
  const dur = +(ends[i] - starts[i]).toFixed(3);
  let asset;
  if (v.type === 'geo') asset = { id, name: id, kind: 'procedural-geo', duration: dur, spec: v.spec };
  else if (v.type === 'infographic') asset = { id, name: id, kind: 'procedural-infographic', duration: dur, spec: v.spec };
  else if (v.type === 'title') asset = { id, name: id, kind: 'procedural-infographic', duration: dur, spec: { theme: v.theme ?? 'dark', items: [{ kind: 'title', t: 0, text: v.text ?? '', sub: v.sub, rect: [0.06, 0.3, 0.88, 0.4] }] } };
  else if (v.library) asset = { id, library: v.library, duration: dur };
  else asset = { id, name: id, kind: v.type === 'video' ? 'video' : 'image', duration: v.type === 'video' ? v.assetDuration ?? dur : dur, src: path.resolve(v.file) };
  j.assets[id] = asset;
  vtrack.clips.push({ ...tmpl, id: `clip_${id}`, trackId: vtrack.id, assetId: id, name: id, startTime: starts[i], duration: dur, sourceDuration: asset.duration, mediaOffset: v.offset ?? 0, speed: 1, speedCurve: [], speedCurvePreset: 'none', keyframes: [], transitionIn: i ? (s.transition ?? story.transition ?? 'none') : 'none', transitionOut: 'none', transitionDuration: 0.4 });
});

// captions: one text clip per sentence
const cap = story.captions === false ? null : { y: aspect === '9:16' ? 72 : 88, fontSize: aspect === '9:16' ? 46 : 44, color: '#FFFFFF', animation: 'fade', ...(typeof story.captions === 'object' ? story.captions : {}) };
if (cap) sentenceTimes.flat().forEach((s, i) => {
  const next = sentenceTimes.flat()[i + 1];
  const end = Math.min(s.end + 0.15, next ? next.start : total);
  ttrack.clips.push({ ...tmpl, id: `cap_${i}`, trackId: ttrack.id, name: `cap ${i + 1}`, kind: 'text', assetId: undefined, startTime: s.start, duration: +(end - s.start).toFixed(3), mediaOffset: 0, sourceDuration: end - s.start, speed: 1, speedCurve: [], speedCurvePreset: 'none', keyframes: [], fadeIn: 0.15, fadeOut: 0.15, transitionIn: 'none', transitionOut: 'none', volume: 0, muted: true,
    textStyle: { content: s.text, fontFamily: 'Noto Sans', fontSize: cap.fontSize, color: cap.color, backgroundColor: 'rgba(0,0,0,0.55)', x: 50, y: cap.y, textAlign: 'center', strokeColor: '#000', strokeWidth: 2, animation: cap.animation } });
});

if (story.voice) j.audio.push({ file: path.resolve(story.voice), role: 'voice', start: 0, volume: story.voiceVolume ?? 1 });
if (story.music) j.audio.push({ role: 'music', start: 0, volume: 0.25, loop: true, ...story.music, file: path.resolve(story.music.file) });

fs.writeFileSync(outFile, JSON.stringify(j, null, 2));
console.log(`wrote ${outFile}: ${scenes.length} scenes, ${total.toFixed(1)}s, ${aspect}${story.voice ? ', synced to voice' : ', timed from text'}`);
starts.forEach((s, i) => console.log(`  scene ${i + 1}: ${s.toFixed(2)}–${ends[i].toFixed(2)}  ${(scenes[i].visual?.type ?? 'title')}`));
