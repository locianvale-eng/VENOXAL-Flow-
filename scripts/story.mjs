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
import os from 'node:os';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { renderBlender, renderDraft } from './blender.mjs';
import { Library, pickMusic } from './lib/library.mjs';
import { generateSpeech, transcribeWords } from './lib/gemini.mjs';
import { loadBrand, merge } from './lib/brand.mjs';
import { buildRemap } from './lib/remap.mjs';
import { placeCaption } from './lib/safezone.mjs';
import { ensureSynthPack, sfxEntries, sceneEvents } from './lib/sfx.mjs';
import { splitSentences, weightOf, detectSpeech, alignSentences, alignWords, wordsFromAsr, findWord, splitWords } from './lib/sync.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARGS = process.argv.slice(2), [inFile, outFile] = ARGS.filter((a) => !a.startsWith('--'));
const DRAFT = ARGS.includes('--draft'), BG = ARGS.includes('--bg');   // C1: --draft = Blender scenes get a 3-key-frame placeholder (seconds), --bg also renders the real thing in the background
if (!inFile || !outFile) { console.error('usage: story.mjs story.json out.job.json [--draft [--bg]]'); process.exit(2); }
const story = JSON.parse(fs.readFileSync(inFile, 'utf8'));
const base = JSON.parse(fs.readFileSync(path.join(root, 'examples/shrine.job.json'), 'utf8'));
const aspect = story.aspect ?? '9:16'; // default = YouTube Shorts (1080x1920 @ 30 fps)
const scenes = story.scenes ?? [];
if (!scenes.length) { console.error('story has no scenes'); process.exit(1); }
// brand kit: caption style, logo watermark, intro banner, end card (story fields win over the brand, brandOverrides patch the brand)
let brand = null;
if (story.brand) {
  try { brand = loadBrand(story.brand, story.brandOverrides); } catch (e) { console.error(e.message); process.exit(1); }
  if (story.captions !== false) story.captions = merge({ ...brand.captions, ...(brand.fonts?.caption ? { font: brand.fonts.caption } : {}) }, typeof story.captions === 'object' ? story.captions : undefined);
  if (brand.endcard && story.endcard !== false) { const e = merge(brand.endcard, typeof story.endcard === 'object' ? story.endcard : undefined); scenes.push({ narration: '', duration: e.dur ?? 2.5, visual: { type: 'title', theme: 'dark', text: e.title, sub: e.sub }, _endcard: true }); }
}

// voice: "gemini" -> synthesise the narration with Gemini TTS (needs GEMINI_API_KEY), cached in library/media/audio
if (story.voice === 'gemini' || story.voice?.gemini) {
  const opt = typeof story.voice === 'object' ? story.voice : {};
  const text = scenes.map((s) => s.narration ?? '').join(' ');
  const key = (await import('node:crypto')).createHash('sha1').update(`${opt.name ?? 'Puck'}|${opt.style ?? ''}|${text}`).digest('hex').slice(0, 10);
  const file = path.join(root, `library/media/audio/gen-voice-${key}.wav`);
  if (!fs.existsSync(file)) {
    await import('dotenv/config');
    let out;
    try { out = await generateSpeech({ text, voice: opt.name ?? 'Puck', model: opt.model, style: opt.style }); }
    catch (e) { console.error(`Gemini voice failed: ${e.message}\n(needs GEMINI_API_KEY in .env, or record your own voice and set "voice": "/path/voice.wav")`); process.exit(1); }
    fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, out.data);
    console.log(`generated voice (${out.seconds.toFixed(1)}s) -> ${path.relative(root, file)}`);
  }
  story.voice = file;
  const wj = file.replace(/\.wav$/, '.words.json');
  if (!story.words) { if (!fs.existsSync(wj)) { const n = transcribeWords(file, wj, { lang: opt.lang }); if (n != null) console.log(`whisper: ${n} words -> ${path.relative(root, wj)}`); } if (fs.existsSync(wj)) story.words = wj; }
}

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
// ---- word timeline (real ASR words if story.words points to a Whisper JSON, else script words placed on the voice) ----
let allWords = [];
if (story.words) allWords = wordsFromAsr(JSON.parse(fs.readFileSync(story.words, 'utf8')));
else if (story.voice) allWords = alignWords(scenes.map((s) => s.narration ?? '').join(' '), detectSpeech(story.voice).segs);
else allWords = sentenceTimes.flat().flatMap((s) => { const ws = splitWords(s.text), tot = ws.reduce((a, w) => a + weightOf(w), 0); let t = s.start; return ws.map((w) => { const d = ((s.end - s.start) * weightOf(w)) / tot; const r = { text: w, start: t, end: t + d }; t += d; return r; }); });
const cueTime = (c) => { const w = findWord(allWords, c.word, c.occ ?? 0); if (!w) throw new Error(`cue: word "${c.word}" (occurrence ${c.occ ?? 0}) not found in the narration`); return w.start + (c.offset ?? 0); };
// scene boundaries: scene i starts where its first sentence starts (scene 0 at 0), ends where next starts
const starts = scenes.map((s, i) => (i === 0 ? 0 : sentenceTimes[i].length ? sentenceTimes[i][0].start : (scenes[i - 1].duration ? 0 : 0)));
for (let i = 1; i < starts.length; i++) if (!sentenceTimes[i].length) starts[i] = Math.max(sentenceTimes[i - 1].at(-1)?.end ?? (starts[i - 1] + (scenes[i - 1].duration ?? 3)), scenes[i - 1].duration && sentenceTimes[i - 1].length ? sentenceTimes[i - 1][0].start + scenes[i - 1].duration : 0);   // an explicit scene duration holds the scene (end card, silent scenes)
// snap each boundary to the middle of the gap between last sentence of prev and first of next
for (let i = 1; i < starts.length; i++) {
  const prev = sentenceTimes[i - 1].at(-1), next = sentenceTimes[i][0];
  if (prev && next) starts[i] = +((prev.end + next.start) / 2).toFixed(3);
}
for (const [i, sc] of scenes.entries()) if (sc.cue) starts[i] = cueTime(sc.cue);
// end card starts only after the last caption is over (last spoken word + the caption hold)
{ const ec = scenes.findIndex((x) => x._endcard), lastW = allWords.at(-1); if (ec > 0 && lastW) starts[ec] = Math.max(starts[ec], +(lastW.end + 0.3).toFixed(3)); }
if (scenes.at(-1).duration) total = Math.max(total, starts.at(-1) + scenes.at(-1).duration); // silent last scene: explicit length
if (story.music?.tail) total += Number(story.music.tail);   // E2: music.tail = seconds of music-only outro added at the end
const ends = starts.map((_, i) => (i + 1 < starts.length ? starts[i + 1] : total));

// ---- job ----
const j = base;
const vtrack = j.project.tracks.find((t) => t.type === 'video');
const ttrack = j.project.tracks.find((t) => t.type === 'text');
const tmpl = vtrack.clips[0];
for (const t of j.project.tracks) t.clips = [];
j.assets = {}; j.audio = [];
j.project.title = story.title ?? 'Story';
if (story.upload) j.upload = story.upload;   // title/description/tags/pinned template for pack.mjs
j.project.duration = +total.toFixed(3);
j.scenes = scenes.map((sc, i) => ({ start: +starts[i].toFixed(3), narration: sc.narration ?? '', type: sc.visual?.type ?? 'title' }));   // for review.mjs / pack.mjs
if (story.loop) j.project.loop = story.loop;   // true | seconds | {xfade}: last part crossfades into the first (render.mjs)
j.project.segments = starts.slice(1).map((t) => +t.toFixed(3)); // scene boundaries: render.mjs --cache re-renders only changed scenes
j.project.filterIntensity = 0;
j.project.effects = { blur: 0, glow: 0, glitch: 0, vignette: 0, grain: 0 };
j.project.exportSettings = { ...(j.project.exportSettings ?? {}), resolution: story.resolution ?? '1080p', aspectRatio: aspect, frameRate: story.fps ?? 30 };
// E4: "look": "ggt" (vibrant but natural grade, crisp highlights, thin bright outlines with a soft glow, light grain) | "knowledgia"
// (calmer paper-like grade, warmer, darker outlines, more vignette). Only fills what the story/scene did not set.
const LOOKS = {
  ggt: { adj: { contrast: 8, saturation: 12, highlights: -6, shadows: 4, sharpen: 18 }, basemap: { sat: 1.18, contrast: 1.1 }, country: { stroke: { width: 2, color: '#ffffff' }, glow: 10, alpha: 0.28 }, atmosphere: { vignette: 0.18, grain: 0.035 } },
  knowledgia: { adj: { contrast: 4, saturation: -6, temperature: 5, sharpen: 10 }, basemap: { sat: 0.96, contrast: 1.04 }, country: { stroke: { width: 3, color: '#1d2733' }, glow: 0, alpha: 0.4 }, atmosphere: { vignette: 0.3, grain: 0.06, grade: { warm: 0.08 } } },
};
if (story.look) {
  const L = LOOKS[story.look]; if (!L) { console.error(`look "${story.look}" unknown (${Object.keys(LOOKS).join('|')})`); process.exit(1); }
  for (const [k, v] of Object.entries(L.adj)) if (!(story.grade && k in story.grade)) j.project.adjustments[k] = v;
  for (const sc of scenes) {
    const sp = sc.visual?.type === 'geo' ? sc.visual.spec : null; if (!sp) continue;
    if (sp.basemap && (sp.basemap.source || sp.basemap.chain)) for (const [k, v] of Object.entries(L.basemap)) sp.basemap[k] ??= v;
    for (const c of sp.countries ?? []) for (const [k, v] of Object.entries(L.country)) c[k] ??= v;
    sp.atmosphere = { ...L.atmosphere, ...(sp.atmosphere ?? {}) };
  }
}
if (story.grade) Object.assign(j.project.adjustments, story.grade);

// any `t` / `at` field in a visual spec may be {word, occ?, offset?}: it becomes scene-local seconds
const resolveCues = (o, sceneStart) => { if (Array.isArray(o)) o.forEach((x) => resolveCues(x, sceneStart)); else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { if ((k === 't') && v && typeof v === 'object' && v.word) o[k] = +(cueTime(v) - sceneStart).toFixed(3); else resolveCues(v, sceneStart); } };
// per-scene camera / time / transition fields -> clip fields
const NEW_TRANS = ['dissolve', 'whip', 'zoom', 'flash', 'dip', 'glitch', 'luma', 'punch'];
const transOf = (i, s) => { const t = i ? (s.transition ?? story.transition) : undefined; if (!t || t === 'none') return null; const o = typeof t === 'string' ? { type: t } : t; return NEW_TRANS.includes(o.type) ? o : null; };
const legacyTrans = (i, s) => { if (transOf(i, s)) return 'none'; const t = i ? (s.transition ?? story.transition ?? 'none') : 'none'; return typeof t === 'string' ? t : 'none'; };
const TRANS_DUR = { dissolve: 0.5, whip: 0.45, zoom: 0.5, flash: 0.35, dip: 0.7, glitch: 0.4, luma: 0.6, punch: 0.3 };
function clipFx(s, v, dur, i) {
  const f = {};
  if (s.cam) f.cam = s.cam;
  if (s.speedRamp || s.freeze || s.reverse) f.remap = buildRemap({ dur, offset: v.offset ?? 0, speedRamp: s.speedRamp, freeze: s.freeze, reverse: s.reverse });
  const tr = transOf(i, s); if (tr) f.trans = { ...tr, dur: tr.dur ?? TRANS_DUR[tr.type] };
  return f;
}
let usedDraft = false;
scenes.forEach((s, i) => {
  if (s.visual?.spec) resolveCues(s.visual.spec, starts[i]);
  const id = `scene${i + 1}`; let v = s.visual ?? { type: 'title', text: s.narration };
  const dur = +(ends[i] - starts[i]).toFixed(3);
  // A7: the in-app WebGL "3d" scene is a fast DRAFT (flat terrain/primitives). story "render3d":"blender" (or --blender3d) turns every "3d" scene into the same spec rendered by Blender.
  // D2/D3: "section" = a Blender cut-away scene (scripts/blender/section.py). With no camera (or a first key {"map":"auto"}) it starts on the
  // previous geo scene's LAST camera key, straight down, so the 2D map dissolves into the same view and the camera can dive under water.
  if (v.type === 'section') {
    const prev = scenes[i - 1]?.visual, pk = prev?.type === 'geo' ? [...(prev.spec?.camera ?? [])].sort((a, b) => a.t - b.t).at(-1) : null;
    const spec = JSON.parse(JSON.stringify(v.spec ?? {}));
    const auto = !spec.camera?.length || spec.camera[0].map === 'auto';
    if (auto && pk && Array.isArray(pk.center)) { const k0 = { t: 0, map: { center: pk.center, zoom: pk.zoom ?? 16, pitch: pk.pitch ?? 0, bearing: pk.bearing ?? 0 } }; spec.camera = spec.camera?.length ? [k0, ...spec.camera.slice(1)] : [k0]; }
    v = { ...v, type: 'blender', spec };
  }
  if (v.type === '3d') {
    if (story.render3d === 'blender' || ARGS.includes('--blender3d')) v = { ...v, type: 'blender' };
    else console.warn(`WARN scene ${i + 1}: visual "3d" is the in-app draft renderer (no PBR, shadows or real water). For a final video use "type":"blender" (same spec), or set "render3d":"blender" in story.json / pass --blender3d.`);
  }
  // visual {type:"blender", spec:{...3d spec}, res?, samples?}: real Blender render (scripts/blender.mjs), cached by hash in library/media/blender
  let blenderMeta = null;
  if (v.type === 'blender') {
    const h = createHash('sha1').update(JSON.stringify([v.spec, v.res, v.samples, dur, story.fps ?? 30])).digest('hex').slice(0, 12), mp4 = path.join(root, 'library/media/blender', `${h}.mp4`);
    const sf = path.join(root, 'library/media/blender', `${h}.spec.json`), bres = v.res ?? (aspect === '9:16' ? '540x960' : '960x540'), bsmp = v.samples ?? 8, bfps = story.fps ?? 30;
    const bopt = { seconds: dur, fps: bfps, res: bres, samples: bsmp };
    fs.mkdirSync(path.dirname(sf), { recursive: true }); fs.writeFileSync(sf, JSON.stringify(v.spec));
    blenderMeta = { spec: sf, final: mp4, ...bopt };
    if (!fs.existsSync(mp4)) {
      if (DRAFT) {   // C1: placeholder from 3 low-res key frames; render.mjs upgrades it to the real render (waits for / resumes the background one)
        const dm = path.join(root, 'library/media/blender', `${h}.draft.mp4`);
        if (!fs.existsSync(dm)) { console.log(`blender: draft of scene ${i + 1} (3 key frames)...`); renderDraft(sf, dm, { ...bopt, n: 3, outRes: bres }); }
        usedDraft = true;
        if (BG && !fs.existsSync(mp4 + '.lock')) {
          const log = fs.openSync(mp4.replace(/\.mp4$/, '.log'), 'a');
          const ch = spawn(process.execPath, [path.join(root, 'scripts/blender.mjs'), sf, mp4, '--seconds', String(dur), '--fps', String(bfps), '--res', bres, '--samples', String(bsmp), '--resume'], { detached: true, stdio: ['ignore', log, log] }); ch.unref();
          console.log(`blender: full render of scene ${i + 1} started in the background (pid ${ch.pid}, log ${path.relative(root, mp4.replace(/\.mp4$/, '.log'))})`);
        }
        v = { ...v, __file: dm };
      } else { console.log(`blender: rendering scene ${i + 1} (${dur}s)...`); renderBlender(sf, mp4, bopt); }
    }
    const objs = v.spec.objects ?? [];
    // credits for what Blender used (the scene becomes a plain video): GLB/HDRI library items, satellite drape, OSM
    const credits = { library: [...objs.map((o) => o.library), v.spec.hdri?.library ?? (typeof v.spec.hdri === 'string' && !v.spec.hdri.includes('/') ? v.spec.hdri : undefined)].filter(Boolean),
      eox: objs.some((o) => o.kind === 'place' && (o.drape?.source ?? o.source ?? 'eox').startsWith('eox')), osm: objs.some((o) => o.kind === 'place' && o.osm) };
    v = { type: 'video', file: v.__file ?? mp4, credits };
  }
  let asset;
  if (v.type === 'geo') asset = { id, name: id, kind: 'procedural-geo', duration: dur, spec: v.spec };
  else if (v.type === '3d') asset = { id, name: id, kind: 'procedural-3d', duration: dur, spec: v.spec };
  else if (v.type === 'infographic') asset = { id, name: id, kind: 'procedural-infographic', duration: dur, spec: v.spec };
  else if (v.type === 'title') asset = { id, name: id, kind: 'procedural-infographic', duration: dur, spec: { theme: v.theme ?? 'dark', items: [{ kind: 'title', t: 0, text: v.text ?? '', sub: v.sub, rect: [0.06, 0.3, 0.88, 0.4] }] } };
  else if (v.library) asset = { id, library: v.library, duration: dur };
  else asset = { id, name: id, kind: v.type === 'video' ? 'video' : 'image', duration: v.type === 'video' ? v.assetDuration ?? dur : dur, src: path.resolve(v.file) };
  if (v.credits) asset.credits = v.credits;
  if (blenderMeta) asset.blender = blenderMeta;   // render.mjs swaps a draft for the final render (rendering / waiting if needed)
  j.assets[id] = asset;
  vtrack.clips.push({ ...tmpl, id: `clip_${id}`, trackId: vtrack.id, assetId: id, name: id, startTime: starts[i], duration: dur, sourceDuration: asset.duration, mediaOffset: v.offset ?? 0, speed: 1, speedCurve: [], speedCurvePreset: 'none', keyframes: [], transitionIn: legacyTrans(i, s), transitionOut: 'none', transitionDuration: 0.4, ...clipFx(s, v, dur, i) });
});

const fxEvents = [];
// scene `fx`: overlay graphics (photo cards, arrow/circle/underline/box, spotlight) -> one overlay clip per scene on top of the picture
const otrack = j.project.tracks.find((t) => t.type === 'overlay');
scenes.forEach((s, i) => {
  if (!s.fx?.length) return;
  const id = `fx${i + 1}`, dur = +(ends[i] - starts[i]).toFixed(3);
  resolveCues(s.fx, starts[i]);
  j.assets[id] = { id, name: id, kind: 'procedural-fx', duration: dur, spec: { items: s.fx } };
  otrack.clips.push({ ...tmpl, id: `clip_${id}`, kind: 'overlay', trackId: otrack.id, assetId: id, name: id, startTime: starts[i], duration: dur, sourceDuration: dur, mediaOffset: 0, speed: 1, speedCurve: [], speedCurvePreset: 'none', keyframes: [], transitionIn: 'none', transitionOut: 'none', transitionDuration: 0.4, opacity: 1, blendMode: 'source-over' });
  for (const it of s.fx) { const t0 = starts[i] + (it.t ?? 0); fxEvents.push({ t: t0, kind: it.type === 'card' ? 'pop' : it.type === 'spotlight' ? 'move:s' : 'move:s' }); }
});
// brand: logo watermark for the whole video, intro banner over the first seconds
if (brand?.logo?.file || brand?.intro) {
  const items = [];
  if (brand.intro && story.intro !== false) items.push({ type: 'banner', t: 0, dur: brand.intro.dur ?? 1.2, text: brand.intro.text, sub: brand.intro.sub, bg: brand.intro.bg, color: brand.intro.color, accent: brand.intro.accent, font: brand.fonts?.title });
  if (brand.logo?.file && story.logo !== false) items.push({ type: 'logo', src: brand.logo.file, position: brand.logo.position, size: brand.logo.size, opacity: brand.logo.opacity, margin: brand.logo.margin, t: 0, fade: 0.01 });
  j.assets.brandfx = { id: 'brandfx', name: 'brand', kind: 'procedural-fx', duration: total, spec: { items } };
  otrack.clips.push({ ...tmpl, id: 'clip_brandfx', kind: 'overlay', trackId: otrack.id, assetId: 'brandfx', name: 'brand', startTime: 0, duration: +total.toFixed(3), sourceDuration: total, mediaOffset: 0, speed: 1, speedCurve: [], speedCurvePreset: 'none', keyframes: [], transitionIn: 'none', transitionOut: 'none', transitionDuration: 0.4, opacity: 1, blendMode: 'source-over' });
}
// scene transitions blend with the outgoing picture: the previous scene's clip runs on under the incoming one for the transition time
vtrack.clips.forEach((c, k) => {
  if (!c.trans || k === 0) return;
  const prev = vtrack.clips[k - 1], ext = Math.min(c.trans.dur, c.duration * 0.6);
  if (prev.remap?.length) prev.remap.push({ t: +(prev.duration + ext).toFixed(4), src: prev.remap.at(-1).src });
  else if (j.assets[prev.assetId]?.kind === 'video' || j.assets[prev.assetId]?.library) prev.remap = buildRemap({ dur: prev.duration, offset: prev.mediaOffset, hold: ext });
  prev.duration = +(prev.duration + ext).toFixed(3); prev.sourceDuration = Math.max(prev.sourceDuration, prev.duration);
});
// captions: karaoke phrases (<=4 words, break at punctuation / pauses) with the spoken word highlighted
const cap = story.captions === false ? null : { y: aspect === '9:16' ? 66 : 86, fontSize: aspect === '9:16' ? 54 : 46, color: '#FFFFFF', highlight: '#FFD60A', mode: 'karaoke', maxWords: 4, ...(typeof story.captions === 'object' ? story.captions : {}) };
if (cap) {
  const phrases = []; let cur = [];
  allWords.forEach((w, i) => {
    cur.push(w); const n = allWords[i + 1];
    if (!n || cur.length >= cap.maxWords || /[.!?,;:।]$/.test(w.text) || n.start - w.end > 0.35) { phrases.push(cur); cur = []; }
  });
  phrases.forEach((ws, i) => {
    const sceneIdx = Math.max(0, starts.findLastIndex((t) => t <= ws[0].start + 0.01)), sc = scenes[sceneIdx] ?? {};
    const text = ws.map((w) => w.text).join(' ');
    const capY = (sc.caption !== undefined || sc.avoid) ? placeCaption({ want: sc.caption ?? cap.pos ?? cap.y, avoid: sc.avoid ?? [], chars: text.length, fontSize: cap.fontSize, W: aspect === '9:16' ? 1080 : 1920, H: aspect === '9:16' ? 1920 : 1080 }) : cap.y;
    const start = Math.max(0, ws[0].start - 0.04), nextStart = phrases[i + 1]?.[0].start ?? total;
    const endcardAt = scenes.findIndex((x) => x._endcard), capLimit = endcardAt >= 0 ? starts[endcardAt] - 0.02 : total;   // captions never run into the end card
    const end = Math.min(ws.at(-1).end + 0.22, nextStart - 0.04, capLimit);
    if (end - start < 0.15) return;
    ttrack.clips.push({ ...tmpl, id: `cap_${i}`, trackId: ttrack.id, name: `cap ${i + 1}`, kind: 'text', assetId: undefined, startTime: +start.toFixed(3), duration: +(end - start).toFixed(3), mediaOffset: 0, sourceDuration: end - start, speed: 1, speedCurve: [], speedCurvePreset: 'none', keyframes: [], fadeIn: 0, fadeOut: 0, transitionIn: 'none', transitionOut: 'none', volume: 0, muted: true,
      textStyle: { content: ws.map((w) => w.text).join(' '), fitGroup: 'captions', fontFamily: cap.font ?? 'Montserrat', fontSize: cap.fontSize, color: cap.color, highlightColor: cap.highlight, backgroundColor: 'transparent', x: aspect === '9:16' ? 45 : 50, y: capY, maxWidth: aspect === '9:16' ? 76 : 90, textAlign: 'center', strokeColor: cap.stroke ?? '#000', strokeWidth: cap.strokeWidth ?? 2.5, animation: cap.mode === 'karaoke' ? 'karaoke' : 'fade', words: ws.map((w) => ({ text: w.text, start: w.start, end: w.end })) } });
  });
}

// overlays per scene: year pill / typed text / counting number / free text.  t = scene-local seconds or {word}.
//   {type:"year",text:"1917",t:{word:"1917"},dur:2.5,y:18}  {type:"typed",text:"Halifax, 1917",...}  {type:"count",text:"2,000 died",from:0}
const overlayEvents = [];
scenes.forEach((sc, i) => (sc.overlays ?? []).forEach((o, k) => {
  const abs = o.t && typeof o.t === 'object' ? cueTime(o.t) : starts[i] + (o.t ?? 0.3);
  const dur = Math.max(0.3, Math.min(o.dur ?? Math.max(1.5, Math.min(4, ends[i] - abs)), total - abs));
  const kind = o.type ?? 'text';
  const common = { content: o.text, fontFamily: 'Montserrat', fontSize: o.fontSize ?? (aspect === '9:16' ? 64 : 56), color: o.color ?? '#FFFFFF', x: o.x ?? 50, y: o.y ?? (kind === 'year' ? 16 : 30), textAlign: 'center', strokeColor: '#000', strokeWidth: 2 };
  const style = kind === 'year' ? { ...common, backgroundColor: o.bg ?? '#C0392B', animation: 'scale-pop', pill: true, fontSize: o.fontSize ?? 58 }
    : kind === 'typed' ? { ...common, backgroundColor: o.bg ?? 'rgba(0,0,0,0.55)', animation: 'typewriter', typeCps: o.cps ?? 14 }
    : kind === 'count' ? { ...common, backgroundColor: o.bg ?? 'transparent', animation: 'count', countFrom: o.from ?? 0, countDur: o.countDur ?? 1.6, fontSize: o.fontSize ?? 84, color: o.color ?? '#FFD60A' }
    : { ...common, backgroundColor: o.bg ?? 'transparent', animation: o.animation ?? 'slide-up' };
  ttrack.clips.push({ ...tmpl, id: `ov_${i}_${k}`, trackId: ttrack.id, name: `${kind} ${o.text}`, kind: 'text', assetId: undefined, startTime: +abs.toFixed(3), duration: +dur.toFixed(3), mediaOffset: 0, sourceDuration: dur, speed: 1, speedCurve: [], speedCurvePreset: 'none', keyframes: [], fadeIn: 0, fadeOut: 0, transitionIn: 'none', transitionOut: 'none', volume: 0, muted: true, textStyle: style });
  if (kind === 'year') overlayEvents.push({ t: abs, kind: 'thud', gain: 0.8 });
  else if (kind === 'typed') { const n = o.text.length, cps = o.cps ?? 14; for (let c = 0; c < Math.min(n, Math.floor(dur * cps)); c++) overlayEvents.push({ t: abs + c / cps, kind: 'type' }); }
  else if (kind === 'count') { const cd = o.countDur ?? 1.6; for (let c = 0; c < 8; c++) overlayEvents.push({ t: abs + (cd * (1 - (1 - c / 8) ** 2)), kind: 'tick' }); overlayEvents.push({ t: abs + cd, kind: 'ding' }); }
  else overlayEvents.push({ t: abs, kind: 'pop' });
}));

if (story.voice) j.audio.push({ file: path.resolve(story.voice), role: 'voice', start: 0, volume: story.voiceVolume ?? 1 });
if (story.music) {
  const m = story.music, mlib = new Library(path.join(root, 'library')); let item = m.library ? mlib.get(m.library) : null;
  if (m.library && !item) { console.error(`music: library item "${m.library}" not found`); process.exit(1); }
  // C2: "music":{"mood":"mysterious"} -> library track tagged music+mood (longest-enough first), fade in 0.5 s / out 1.5 s, loops only if shorter than the video
  if (!item && m.mood && !m.file) {
    item = pickMusic(mlib, m.mood, { minDur: total, seed: story.title ?? '' });
    if (!item) console.warn(`WARN music: no library track tagged music+"${m.mood}" (import a pack: node scripts/library.mjs import-zip pack.zip --licenses credits.json). Continuing without music.`);
    else console.log(`music: "${item.title}" (${item.id}, ${item.duration ?? '?'} s) for mood "${m.mood}"`);
  }
  if (item || m.file) {
    const { library, mood, ...rest } = m;
    // E2: default fade-out starts only after the last on-screen text (captions/overlays), 0.3..3 s; music.fadeOut overrides
    const lastText = Math.max(0, ...ttrack.clips.map((c) => c.startTime + c.duration)), autoFade = Math.min(3, Math.max(0.3, total - lastText));
    const { tail, fadeOut, ...rest2 } = rest;
    j.audio.push({ role: 'music', start: 0, volume: 0.25, fadeIn: 0.5, fadeOut: fadeOut ?? +autoFade.toFixed(2), loop: !(item?.duration && item.duration >= total), ...rest2, ...(item ? { id: item.id, file: path.join(root, 'library', item.file) } : { file: path.resolve(m.file) }) });
  }
}

// auto SFX: whoosh on cuts + camera moves, pop on pins/labels, ding on highlights (real library recordings win over the synth pack)
let sfxCount = 0;
if (story.sfx !== false) {
  const lib = new Library(path.join(root, 'library'));
  ensureSynthPack(lib);
  const events = [];
  const TRANS_SFX = { whip: 'move:m', zoom: 'move:l', flash: 'boom', dip: 'move:s', glitch: 'riser', luma: 'move:m', punch: 'thud', dissolve: 'move:s' };
  scenes.forEach((s, i) => { const tr = transOf(i, s); if (i > 0) events.push({ t: starts[i], kind: tr ? TRANS_SFX[tr.type] ?? 'cut' : 'cut' }); events.push(...sceneEvents(s.visual, starts[i])); });
  events.push(...overlayEvents, ...fxEvents);
  const entries = sfxEntries(lib, events, { volume: typeof story.sfx === 'object' ? story.sfx.volume ?? 1 : 1 });
  j.audio.push(...entries); sfxCount = entries.length;
}

if (usedDraft) { j.draft = true; console.log('DRAFT job: Blender scenes are 3-key-frame placeholders; render.mjs renders/waits for the real Blender render before encoding (preview.mjs shows the draft).'); }
fs.writeFileSync(outFile, JSON.stringify(j, null, 2));
console.log(`wrote ${outFile}: ${scenes.length} scenes, ${total.toFixed(1)}s, ${aspect}${story.voice ? ', synced to voice' : ', timed from text'}${sfxCount ? `, ${sfxCount} sfx` : ''}`);
starts.forEach((s, i) => console.log(`  scene ${i + 1}: ${s.toFixed(2)}–${ends[i].toFixed(2)}  ${(scenes[i].visual?.type ?? 'title')}`));
