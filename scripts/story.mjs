#!/usr/bin/env node
// node scripts/story.mjs story.json out.job.json
// story.json: { title, aspect:"16:9"|"9:16"|"1:1", resolution:"1080p", fps:30,
//   voice:"/abs/voice.wav", music:{file,volume}, captions:true|{y,fontSize,color,animation},
//   scenes:[{ narration:"...", duration?:s, visual:{type:"geo"|"infographic",spec:{...}} |
//             {type:"image"|"video", file|src|library}, transition?:"fade" }] }
// Ready-made scenes need no spec: { "say":"...", "use":"map.route", "from":"India", "to":"Dubai" }, whole videos: "recipe" + "data" (docs/scenes.md).
// Timing: with `voice`, each scene's narration is aligned to the real voice (sync.mjs); otherwise ~15 chars/sec.
// Geo/infographic spec times are LOCAL to the scene (0 = scene start).
import './lib/brief.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { blenderPython, renderBlender } from './blender.mjs';
import { bodyOf, isModelFile, modelFile } from './lib/body.mjs';
import { builtFrom, fewHouses } from './lib/place.mjs';
import { buildingCredits } from './lib/fullcity.mjs';
import { makeDraft, startBackground, runningPid, stopUnneeded } from './lib/blenderjobs.mjs';
import { Library, personFile, PERSON_POSE, realVehicle, resolveCast } from './lib/library.mjs';
import { loudness } from './lib/audio.mjs';
import { generateSpeech } from './lib/gemini.mjs';
import { imageryProblems } from './lib/imagery.mjs';
import { geoSpecProblems, blenderSpecProblems } from './lib/speccheck.mjs';
import { transcribeWords } from './lib/whisper.mjs';
import { loadBrand, merge } from './lib/brand.mjs';
import { buildRemap } from './lib/remap.mjs';
import { buildCutouts, cutOut } from './lib/cutout.mjs';
import { buildTracks } from './lib/track.mjs';
import { buildPins, pinSounds } from './lib/pins3d.mjs';
import { videoSize } from './lib/vision.mjs';
import { placeCaption } from './lib/safezone.mjs';
import { readStory } from './lib/storyfile.mjs';
import { placesOf, sourcesOf } from './lib/pack.mjs';
import { fitMusic } from './lib/musicfit.mjs';
import { checkMusic, musicParts, planMusic } from './lib/music.mjs';
import { storyProblems } from './lib/storycheck.mjs';
import { splitPhrases } from './lib/captions.mjs';
import { filmCredits, readyFilm } from './lib/film.mjs';
import { fillOwnScenes } from './lib/ownscenes.mjs';
import { fillClips } from './lib/stock.mjs';
import { fillFound } from './lib/getone.mjs';
import { withLines } from './lib/where.mjs';
import { guideJob, unwarped } from './lib/guide.mjs';
import { spawnSync } from 'node:child_process';
import { airOf, hushEntries, hushEvents, hushTime, mapPlaces, placeEvents } from './lib/soundspace.mjs';
import { placeBet, placeHidden, replayProblem } from './lib/replay.mjs';
import { openingProblem, openingScene } from './lib/openings.mjs';
import { questionsOf } from './lib/tension.mjs';
import { freshSeed, readUsed, usedFile } from './lib/used.mjs';
import { badMotif, keyOf, motifEntries } from './lib/motif.mjs';
import { bedFor, checkSound, DENSITIES, ensureSynthPack, planSfx, sfxEntries, sceneEvents, sfxStats, soundMarks, voiceLevel } from './lib/sfx.mjs';
import { splitSentences, weightOf, detectSpeech, alignSentences, alignWords, wordsFromAsr, findWord, splitWords, scriptOnAsr, sentencesFromWords } from './lib/sync.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.on('uncaughtException', (e) => { console.error(e?.message ?? e); if (process.env.VENOXAL_VERBOSE) console.error(e?.stack); process.exit(1); });
const ARGV = process.argv.slice(2), DRAFT = ARGV.includes('--draft');
const [inFile, outFile] = ARGV.filter((a, i) => !a.startsWith('--') && ARGV[i - 1] !== '--natural');
if (!inFile || !outFile) { console.error('usage: story.mjs story.json out.job.json [--draft]'); process.exit(2); }
const story = readStory(inFile);
{ const text = fs.readFileSync(inFile, 'utf8'), said = console.error; console.error = (m, ...r) => said(typeof m === 'string' ? withLines(m, text, path.basename(inFile)) : m, ...r); }   // every message about a scene names the line to change
{ const { cityOrder } = await (await import('tsx/esm/api')).tsImport('../src/engine/scenes/landmarks.ts', import.meta.url); story.scenes = (story.scenes ?? []).map((s) => cityOrder(s)); }   // landmarks by name become models at their place
try { for (const l of await fillFound(story, new Library(path.join(root, 'library')))) console.log(`found: ${l}`); } catch (e) { console.error(e.message); process.exit(1); }   // "model": "find:civilian helicopter"
const base = JSON.parse(fs.readFileSync(path.join(root, 'examples/shrine.job.json'), 'utf8'));
const aspect = story.aspect ?? '9:16'; // default = YouTube Shorts (1080x1920 @ 30 fps)
// ready-made scenes: {"recipe":"top5","data":{...}} = the whole video, or scenes with "use" ("say" = the narration). See docs/scenes.md
const { badGuide, curveRef, naturalSpec, loadLines, buildRecipe, chainMaps, choiceMarks, isTemplate, syncLabels, checkScenes, expandScene, expandCut, isCut, expandShot, isShot, splitCities, cityFlow, expandFilm, isFilm, sceneSounds, THEMES, checkTheme } = await (await import('tsx/esm/api')).tsImport('../src/engine/scenes/presets.ts', import.meta.url);
const asked = { look: story.look, transition: story.transition, music: story.music };
try {
  if (story.theme && !THEMES[story.theme]) throw new Error(checkTheme(story.theme, []));
  if (story.data?.seed === 'fresh') { if (!isTemplate(story.recipe)) throw new Error('"seed": "fresh" works with the story templates: reasons, journey, conquest, whycountry, feeling.'); story.data = { ...story.data, seed: freshSeed(readUsed(usedFile(root)), story.title ?? story.data.title ?? path.basename(inFile), choiceMarks) }; console.log(`seed: ${story.data.seed}, the least like the last videos`); }
  if (story.recipe) { const r = buildRecipe(story.recipe, story.data ?? {}); story.title ??= r.title; story.look ??= r.look; story.transition ??= 'dissolve'; if (r.music.length) story.music ??= r.music; for (const [k, v] of Object.entries(r.story)) story[k] ??= v; story.scenes = [...r.scenes, ...(story.scenes ?? [])]; for (const n of r.notes) console.log(`tip: ${n}`); }
  { const e = openingProblem(story); if (e) throw new Error(e); if (story.opening && story.scenes?.length) { const { opens } = story.scenes[0]; story.scenes[0] = { ...openingScene(story.opening, story), ...(opens ? { opens } : {}) }; } }
  { const bad = fillOwnScenes(story); if (bad.length) throw new Error(bad.join('\n')); }
  { const bad = await fillClips(story, new Library(path.join(root, 'library')), { tall: aspect !== '16:9' }); if (bad.length) throw new Error(bad.join('\n')); }
  const over3d = (s) => /^(shot|cut)\./.test(s.use ?? '') && Array.isArray(s.overlay);   // stickers, place names, stamps over a 3D scene: a layer of their own (see ovClip)
  checkScenes((story.scenes ?? []).filter((s) => s.use).map(({ overlays, ...s }) => { if (!over3d(s)) return s; const { overlay, ...r } = s; return r; }));   // overlays (year, typed, count, text) lie over every kind of scene, see below
  for (const [i, s] of (story.scenes ?? []).entries()) if (over3d(s)) try { checkScenes([{ use: 'background', overlay: structuredClone(s.overlay) }]); } catch (e) { throw new Error(`Scene ${i + 1}: ${e.message.replace(/^Scene 1: /, '')}`); }
  if (story.theme) {   // one complete style: look, cuts, pace, captions, music (themes.ts)
    const own = { look: asked.look, transition: asked.transition }, bad = checkTheme(story.theme, story.recipe ? story.scenes.map((s) => ({ ...s, transition: undefined })) : story.scenes ?? [], own); if (bad) throw new Error(bad);
    const t = THEMES[story.theme]; story.look = t.look; story.transition = asked.transition ?? t.transition;
    if (story.recipe) for (const s of story.scenes) if (s.transition === 'dissolve' && t.transition !== 'dissolve') s.transition = t.transition;
    if (story.captions !== false) story.captions = { ...t.captions, ...(typeof story.captions === 'object' ? story.captions : {}) };
    if (asked.music === undefined && Array.isArray(story.music)) story.music = story.music.map((m, i) => ({ ...m, mood: t.music[Math.min(i, 1)] })); else story.music ??= [{ mood: t.music[0], auto: true }];
    if (story.sfx !== false) story.sfx = { volume: t.sfxVolume, ...(typeof story.sfx === 'object' ? story.sfx : {}) };
  }
} catch (e) { console.error(e.message); process.exit(1); }
{ const bad = storyProblems(story); if (bad.length) { console.error(bad.join('\n')); process.exit(1); } }
// "map.city" = one zoom from the map into the 3D city: a flight and a shot.city that fits on it. "cities": "3d" (new stories) does the same for every map.place close to a town
if (![undefined, '3d', 'flat'].includes(story.cities)) { console.error(`"cities" is "3d" or "flat", got ${JSON.stringify(story.cities)}.`); process.exit(1); }
if (story.cities === '3d' || (story.scenes ?? []).some((s) => s.use === 'map.city')) {
  const was = story.scenes.length, file3d = (id) => { try { return fs.existsSync(new Library(path.join(root, 'library')).filePath(new Library(path.join(root, 'library')).get(id))); } catch { return false; } };
  story.scenes = splitCities(story.scenes, story.cities === '3d', file3d('got-mint-auto-rickshaw'));
  if (story.scenes.length > was) for (const k of ['log', 'error']) { const say = console[k], num = story.scenes.map((s) => s.n); console[k] = (m, ...a) => say(typeof m === 'string' ? m.replace(/\b(scene )(\d+)\b/gi, (x, w, n) => w + (num[n - 1] ?? n)) : m, ...a); }   // messages name the scene of the file
}
if (story.alive !== undefined) for (const s of story.scenes ?? []) if (/^(map|hook)/.test(s.use ?? '')) s.alive ??= story.alive;   // everything lives a little (alive.ts)
for (const s of story.scenes ?? []) if (s.use) { s.narration ??= s.say ?? ''; const { narration, cue, caption, avoid, cam, fx, cutout, overlays, cues, credits, creditIds, opens, closes, n, _zoom, ...order } = s; if (/^(shot|cut)\./.test(s.use)) delete order.overlay; s.visual = { type: 'scene', order }; }
{ const e = replayProblem(story); if (e) { console.error(e); process.exit(1); } }
{ const e = badMotif(story.motif) || ['soundPlace', 'air'].map((k) => (story[k] !== undefined && typeof story[k] !== 'boolean' ? `${k} is true or false.` : '')).find(Boolean) || (story.hush !== undefined && typeof story.hush !== 'boolean' && !(story.hush && (story.hush.word || Number.isFinite(story.hush.t))) ? 'hush is true or {"word": "gone"} (the word the silence comes before).' : ''); if (e) { console.error(e); process.exit(1); } }
{ const e = badGuide(story.guide); if (e) { console.error(e); process.exit(1); } }
if (story.living !== undefined && typeof story.living !== 'boolean') { console.error('living is true or false.'); process.exit(1); }
if (story.natural !== undefined && typeof story.natural !== 'boolean') { console.error('natural is true or false.'); process.exit(1); }
if (story.curve !== undefined) try { curveRef(story.curve); } catch (e) { console.error(e.message); process.exit(1); }
if (story.cameraRhythm !== undefined && !['kick', 'off'].includes(story.cameraRhythm)) { console.error('cameraRhythm is "kick" or "off".'); process.exit(1); }
const theme = THEMES[story.theme], sceneBase = { look: story.look, captions: story.captions === false ? false : undefined, pace: theme?.pace, motion: theme?.motion, cameraRhythm: story.cameraRhythm ?? theme?.cameraRhythm, natural: story.natural ?? (story.living === true ? true : undefined), year: story.year, guide: story.guide, curve: story.curve, wide: (story.aspect ?? '9:16') === '16:9' ? 1920 : 1080 };
// fine stories: the seed follows the words of a scene, not its number, so that a new scene in front of it does not draw it again
const seedOf = (i) => (story.quality === 'fine' ? [...`${story.seed ?? ''}${scenes[i]?.narration ?? ''}${scenes[i]?.use ?? scenes[i]?.visual?.order?.use ?? ''}`].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, 7) : story.seed === undefined ? undefined : (Number(story.seed) * 131 + i * 17) % 9973);
const scenes = story.scenes ?? [];
{ const k = ARGV.indexOf('--natural'); if (k >= 0) for (const n of String(ARGV[k + 1]).split(',')) for (const s of scenes.filter((x, q) => (x.n ?? q + 1) === Number(n) && /^(map|hook)/.test(x.use ?? 'map'))) if (s.visual?.order) s.visual.order.natural = true; }   // make.mjs: the robot check found these too fast or too stiff
if (!scenes.length) { console.error('story has no scenes'); process.exit(1); }
for (const s of scenes) if (!s._zoom) s.duration ??= s.dur ?? (!story.voice && !s.narration && !s.visual?.spec?.duration ? 4 : undefined);   // "dur" is accepted too; a silent scene lasts 4 s
// brand kit: caption style, logo watermark, intro banner, end card (story fields win over the brand, brandOverrides patch the brand)
let brand = null;
if (story.brand) {
  try { brand = loadBrand(story.brand, story.brandOverrides); } catch (e) { console.error(e.message); process.exit(1); }
  if (story.captions !== false) story.captions = merge({ ...brand.captions, ...(brand.fonts?.caption ? { font: brand.fonts.caption } : {}) }, typeof story.captions === 'object' ? story.captions : undefined);
  if (brand.endcard && story.endcard !== false) { const e = merge(brand.endcard, typeof story.endcard === 'object' ? story.endcard : undefined); scenes.push({ narration: '', duration: e.dur ?? 2.5, visual: { type: 'title', theme: 'dark', text: e.title, sub: e.sub }, _endcard: true }); }
}

// hand-written geo / blender scenes: every typo in one message, before a voice, tile or render is made
story.music ??= 'auto';   // a video without music sounds unfinished; "music": false = none
if (story.music) { const bad = checkMusic(new Library(path.join(root, 'library')), story.music); if (bad) { console.error(bad); process.exit(1); } }   // before anything is rendered
{ const bad = scenes.flatMap((s, i) => { const v = s.visual, w = `scene ${i + 1}`; return v?.type === 'geo' ? geoSpecProblems(v.spec, w) : v?.type === 'blender' ? [...blenderSpecProblems(v.spec, w), ...imageryProblems({ assets: { [w]: v } })] : []; });
  if (bad.length) { console.error(`INVALID story, ${bad.length} problem(s):\n- ${bad.join('\n- ')}`); process.exit(1); } }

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
}

// ---- real word times: any voice file is listened to once (cached); the script keeps its own spelling ----
let spoken = null;
if (story.voice && !fs.existsSync(story.voice)) { console.error(`voice file not found: ${story.voice}`); process.exit(1); }
if (story.voice && story.words !== false) {
  let wj = story.words;
  if (!wj) {
    const sha = (await import('node:crypto')).createHash('sha1').update(fs.readFileSync(story.voice)).digest('hex').slice(0, 12);
    wj = path.join(root, `library/media/audio/words-${sha}.json`);
    if (!fs.existsSync(wj)) { fs.mkdirSync(path.dirname(wj), { recursive: true }); try { console.log(`word timings: ${transcribeWords(story.voice, wj, { lang: story.lang ?? story.voiceLang ?? 'auto' })} words heard`); } catch (e) { wj = null; console.log(`⚠ ${e.message}\n  Caption and scene times are ESTIMATED from the pauses in the voice.`); } }
  }
  if (wj) {
    const heard = wordsFromAsr(JSON.parse(fs.readFileSync(wj, 'utf8'))), script = scenes.map((s) => s.narration ?? '').join(' ');
    const r = scriptOnAsr(script, heard);
    if (r.words.length) spoken = r.words;
    if (r.diffs.length) console.log(`words that differ from the script (${r.diffs.length}, captions use the script):\n${r.diffs.slice(0, 20).map((d) => `  ${d.at.toFixed(1)}s  script "${d.script || '-'}"  heard "${d.heard || '-'}"`).join('\n')}`);
  }
}

// ---- timing ----
const allSentences = scenes.map((s) => splitSentences(s.narration ?? ''));
let sentenceTimes; // per scene: [{text,start,end}]
let total;
// scenes with a fixed "duration" (and loops) end with their last frame: no held extra time unless "tail" asks for it
const allFixed = scenes.every((s) => s.duration > 0 || s._zoom), fixedSum = scenes.reduce((a, s) => a + (Number(s.duration) || 0), 0), tail = Number(story.tail ?? (allFixed || story.loop || scenes.at(-1).duration ? 0 : story.voice ? 0.8 : 0.5));
if (story.voice) {
  const flat = allSentences.flat();
  const { segs, duration } = detectSpeech(story.voice);
  const al = spoken ? sentencesFromWords(flat, spoken) : alignSentences(flat, segs);
  let k = 0;
  sentenceTimes = allSentences.map((ss) => ss.map(() => al[k++]));
  total = duration + tail;
  if (allFixed) { const end = spoken?.at(-1)?.end ?? segs.at(-1)?.end ?? duration; total = fixedSum + tail; if (end > total + 0.05) { console.log(`The voice ends at ${end.toFixed(2)} s, the scenes at ${total.toFixed(2)} s: the last scene is held until the voice is over. Give the scenes a longer "duration".`); total = end + 0.1; } }
} else {
  let t = 0;
  sentenceTimes = allSentences.map((ss, i) => {
    const out = ss.map((text) => { const d = Math.max(1.2, weightOf(text) / 14); const r = { text, start: t, end: t + d }; t += d; return r; }), from = out[0]?.start ?? t, long = t - from, want = scenes[i]._zoom ? 0 : Number(scenes[i].duration) || (out.length ? long : 3);
    if (want < long) for (const x of out) { x.start = from + ((x.start - from) * want) / long; x.end = from + ((x.end - from) * want) / long; }   // no real voice: the text keeps to the scene
    t = from + want;
    return out;
  });
  total = t + tail;
}
// ---- word timeline (real ASR words if story.words points to a Whisper JSON, else script words placed on the voice) ----
let allWords = [];
if (spoken) allWords = spoken;
else if (story.voice) allWords = alignWords(scenes.map((s) => s.narration ?? '').join(' '), detectSpeech(story.voice).segs);
else allWords = sentenceTimes.flat().flatMap((s) => { const ws = splitWords(s.text), tot = ws.reduce((a, w) => a + weightOf(w), 0); let t = s.start; return ws.map((w) => { const d = ((s.end - s.start) * weightOf(w)) / tot; const r = { text: w, start: t, end: t + d }; t += d; return r; }); });
// a word without "occ" is looked for in its own scene first; a word that is not spoken at all takes the nearest form of it ("trucks" for "truck")
const sameStem = (a, b) => { const n = (x) => String(x).toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), p = n(a), q = n(b), k = Math.min(p.length, q.length); return k >= 4 && p.slice(0, Math.max(4, k - 2)) === q.slice(0, Math.max(4, k - 2)); };
let ends;
const cueTime = (c, from) => {
  const here = from === undefined ? 0 : Math.max(0, starts.findLastIndex((x) => x <= from + 0.01)), to = ends?.[here] ?? Infinity; let w = null;
  if (c.occ === undefined && from !== undefined) for (let k = 0; ; k++) { const x = findWord(allWords, c.word, k); if (!x || x.start >= to) break; if (x.start >= from - 0.05) { w = x; break; } }
  w ??= findWord(allWords, c.word, c.occ ?? 0);
  if (!w) { w = allWords.find((x) => x.start >= (from ?? 0) - 0.05 && x.start < to && sameStem(x.text, c.word)) ?? allWords.find((x) => sameStem(x.text, c.word)); if (w) console.log(`fixed: scene ${here + 1}: "${c.word}" is not spoken, "${w.text}" is taken`); }
  if (!w) throw new Error(`${from === undefined ? '' : `Scene ${here + 1}: `}the word "${c.word}"${c.occ ? ` (occurrence ${c.occ})` : ''} is not spoken${from === undefined ? '' : `. This scene says: "${allWords.filter((x) => x.start >= from - 0.05 && x.start < to).map((x) => x.text).join(' ').slice(0, 120)}"`}`); return w.start + (c.offset ?? 0); };
// scene boundaries: scene i starts where its first sentence starts (scene 0 at 0), ends where next starts
const starts = scenes.map((s, i) => (i === 0 ? 0 : sentenceTimes[i].length ? sentenceTimes[i][0].start : (scenes[i - 1].duration ? 0 : 0)));
// snap each boundary to the middle of the gap between last sentence of prev and first of next; a scene with a fixed
// "duration" keeps it (its padding used to leak into the following scene, e.g. a 5 s end card after a 10 s Blender shot)
for (let i = 1; i < starts.length; i++) {
  const p = scenes[i - 1]._zoom ? i - 2 : i - 1, prev = sentenceTimes[p].at(-1), next = sentenceTimes[i][0], fixed = scenes[p].duration ? starts[p] + scenes[p].duration : null;
  if (!next) starts[i] = Math.max(prev?.end ?? starts[p] + 3, fixed ?? 0);
  else if (prev) starts[i] = +(fixed != null && fixed >= prev.end - 1e-6 && fixed <= next.start + 1e-6 ? fixed : (prev.end + next.start) / 2).toFixed(3);
}
for (const [i, sc] of scenes.entries()) if (sc.cue) starts[i] = cueTime(sc.cue);
// end card starts only after the last caption is over (last spoken word + the caption hold)
{ const ec = scenes.findIndex((x) => x._endcard), lastW = allWords.at(-1); if (ec > 0 && lastW) starts[ec] = Math.max(starts[ec], +(lastW.end + 0.3).toFixed(3)); }
if (scenes.at(-1).duration && !(allFixed && !story.voice)) total = Math.max(total, starts.at(-1) + scenes.at(-1).duration); // silent last scene: explicit length
// the 3D part of a map.city: from its word on, else after half of the scene (the flight needs about 2 s, the city 2.5 s)
scenes.forEach((s, i) => { if (!s._zoom) return; const a = starts[i - 1], b = starts[i + 1] ?? total, len = b - a; let t = a + len * 0.5; if (s._zoom.word) { starts[i] = b; ends = starts.map((_, k) => starts[k + 1] ?? total); t = cueTime(s._zoom, a); } starts[i] = +Math.max(a + Math.min(1.6, len * 0.4), Math.min(t, b - Math.min(2.4, len * 0.5))).toFixed(3); if (s._zoom.word && Math.abs(starts[i] - t) > 0.05) console.log(`Scene ${i + 1}: "${s._zoom.word}" is too near the ${t > starts[i] ? 'end' : 'start'} of the scene, the 3D city comes ${Math.abs(starts[i] - t).toFixed(1)} s ${t > starts[i] ? 'before' : 'after'} it`); });
ends = starts.map((_, i) => (i + 1 < starts.length ? starts[i + 1] : total));

if (story.bet) try { const t = placeBet(story.bet, scenes, starts, ends, sentenceTimes, cueTime); console.log(`bet: offered at ${t.toFixed(1)} s (${Math.round((t / total) * 100)} %), answered in the last scene`); } catch (e) { console.error(e.message); process.exit(1); }

// ---- job ----
const j = base;
const vtrack = j.project.tracks.find((t) => t.type === 'video');
const ttrack = j.project.tracks.find((t) => t.type === 'text');
const tmpl = vtrack.clips[0];
for (const t of j.project.tracks) t.clips = [];
j.assets = {}; j.audio = [];
j.project.title = story.title ?? 'Story';
if (story.upload) j.upload = story.upload;   // title/description/tags/pinned template for pack.mjs
j.project.duration = +total.toFixed(4);
j.scenes = scenes.map((sc, i) => ({ start: +starts[i].toFixed(3), narration: sc.narration ?? '', type: sc.visual?.type ?? 'title', ...(sc.use ? { use: sc.use } : {}), ...(sc.n && sc.n !== i + 1 ? { n: sc.n } : {}) }));   // for review.mjs / pack.mjs
// what is inside finished clips cannot be seen from the job: the story says it (credits.mjs prints the lines and checks the library ids)
{ const all = [story, ...scenes], lines = [...new Set(all.flatMap((x) => x.credits ?? []))], ids = [...new Set(all.flatMap((x) => x.creditIds ?? []))]; if (lines.length) j.credits = lines; if (ids.length) j.creditIds = ids; }
{ const q = questionsOf(scenes, starts, ends, sentenceTimes); if (q.bad.length) { console.error(q.bad.join('\n')); process.exit(1); } if (q.questions.length) j.questions = q.questions; }
j.about = { recipe: story.recipe, seed: typeof story.data?.seed === 'number' ? story.data.seed : undefined, places: placesOf(scenes), sources: sourcesOf(story) };
if (story.loop) j.project.loop = story.loop;   // true | seconds | {xfade}: last part crossfades into the first (render.mjs)
j.project.segments = starts.slice(1).map((t) => +t.toFixed(3)); // scene boundaries: render.mjs --cache re-renders only changed scenes
j.project.filterIntensity = 0;
j.project.effects = { blur: 0, glow: 0, glitch: 0, vignette: 0, grain: 0 };
j.project.exportSettings = { ...(j.project.exportSettings ?? {}), resolution: story.resolution ?? '1080p', aspectRatio: aspect, frameRate: story.fps ?? 30 };
if (story.grade) Object.assign(j.project.adjustments, story.grade);
// the finish of the whole picture (src/engine/finish.ts); `lut` alone = only a .cube colour table
{ const { finishProblem } = await (await import('tsx/esm/api')).tsImport('../src/engine/finish.ts', import.meta.url), f = story.lut ? { ...(typeof story.finish === 'string' ? { name: story.finish } : story.finish), lut: story.lut } : story.finish, bad = finishProblem(f); if (bad) { console.error(bad); process.exit(1); }
  if (f) { j.project.finish = typeof f === 'string' ? { name: f } : { ...f }; if (f.lut) { const file = path.resolve(f.lut); if (!fs.existsSync(file)) { console.error(`finish: colour table not found: ${f.lut}`); process.exit(1); } j.project.finish.lut = file; } } }

// any `t` / `at` field in a visual spec may be {word, occ?, offset?}: it becomes scene-local seconds
// "until": the first time that word is spoken after the thing itself came in, not somewhere earlier in the video
const untilTime = (c, after) => { if (c.occ !== undefined) return cueTime(c); for (let k = 0; ; k++) { const w = findWord(allWords, c.word, k); if (!w) return cueTime({ ...c, occ: Math.max(0, k - 1) }); if (w.start + (c.offset ?? 0) > after) return w.start + (c.offset ?? 0); } };
const resolveCues = (o, sceneStart) => { if (Array.isArray(o)) o.forEach((x) => resolveCues(x, sceneStart)); else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { if ((k === 't' || k === 'ban' || k === 'react') && v && typeof v === 'object' && v.word) o[k] = +(cueTime(v, sceneStart) - sceneStart).toFixed(3); else if (k === 'until' && v?.word) o[k] = +(untilTime(v, o.t?.word ? cueTime(o.t) : sceneStart + (typeof o.t === 'number' ? o.t : 0)) - sceneStart).toFixed(3); else resolveCues(v, sceneStart); } };
// per-scene camera / time / transition fields -> clip fields
// cut-outs that stand in the 3D scene: real shadow, real light
function standIn(v, order) {
  for (const c of order.stand ?? []) { const k = cutOut(path.resolve(c.src ?? c.file), c), { src: _s, file: _f, what: _w, from: _a, seconds: _b, at, h, ...r } = c, ll = typeof at === 'string' ? placeOf(at) : at === undefined && /^shot\.(ground|city)$/.test(order.use) ? (typeof order.place === 'string' ? placeOf(order.place) : order.place) : null; v.spec.objects.push({ ...r, kind: 'cutout', snap: true, files: k.files.length > 1 ? k.files : [k.files[0]], fps: k.fps, w: k.w, hpx: k.h, h: h ?? (order.use === 'shot.ground' ? Math.round((order.width ?? 2000) / 6) : 1.7), ...(ll ? { at: ll } : { pos: [at?.[0] ?? 1.4, 0, at?.[1] ?? 0.6] }) }); }
  return v;
}
// "vehicles": "real" = the realistic truck, helicopter, plane and car. `npm run video` writes it into every new story; a story without it looks as it always did
const REAL = story.vehicles === 'real'; if (![undefined, 'real', 'plain'].includes(story.vehicles)) { console.error(`"vehicles" is "real" or "plain", got ${JSON.stringify(story.vehicles)}.`); process.exit(1); }
// "trees": "flat" = trees far from the camera are flat pictures of themselves (scripts/blender/flattrees.py); new stories have it, old ones keep their pixels
if (![undefined, 'flat', '3d'].includes(story.trees)) { console.error(`"trees" is "flat" or "3d", got ${JSON.stringify(story.trees)}.`); process.exit(1); }
// "quality": "fine" = Blender scenes at 576x1024 with 8 samples, scaled up to 1080x1920 and sharpened; new stories have it, old ones stay at 540x960 with 3
const FINE = story.quality === 'fine'; if (![undefined, 'fine', 'plain'].includes(story.quality)) { console.error(`"quality" is "fine" or "plain", got ${JSON.stringify(story.quality)}.`); process.exit(1); }
// "earth": "fine" = sharper Earth and a sky full of stars behind it (mapGround.ts, scripts/blender/tunnel.py); new stories have it, old ones keep their look
const EARTH = story.earth === 'fine'; if (![undefined, 'fine', 'plain'].includes(story.earth)) { console.error(`"earth" is "fine" or "plain", got ${JSON.stringify(story.earth)}.`); process.exit(1); }
// 3D shots: the models come from the library when one fits; two people who talk get their lips from the voice (sentence by sentence, in turns)
function shotOf(order, i, len) {
  const before = scenes[i - 1]?.visual?.spec;
  if (order.use === 'shot.ground' || order.use === 'shot.city') {   // goes on from the last camera of the flight, picture on picture
    const start = before?.scene === 'map' && flightEnd(before, ...(aspect === '9:16' ? [1080, 1920] : aspect === '16:9' ? [1920, 1080] : [1080, 1080]));
    if (start) { order = { ...order, start }; before.handsOver = true; if (before.cameraRhythm === 'kick') before.motion = 'still'; if (before.flight) before.camera.at(-1).t = Math.max(before.camera.at(-2).t + 0.3, +(starts[i] - starts[i - 1]).toFixed(3)); scenes[i].transition ??= { type: 'dissolve', dur: scenes[i]._zoom ? 0.3 : 0.4 }; }
    const v = expandShot({ ...order, ...(start && scenes[i]._zoom ? { flows: true } : {}) }, len); if (start && scenes[i]._zoom) before.camera.at(-1).flow = +cityFlow(v.spec, len).toFixed(3);   // the map arrives with the speed the 3D city begins with
    return standIn(v, order);
  }
  const v = expandShot({ seed: seedOf(i), ...order }, len, aspect === '9:16' ? 9 / 16 : aspect === '16:9' ? 16 / 9 : 1), o = v.spec.objects[0]; if (REAL) for (const c of o.cast) if (!c.library) c.real = true; resolveCast(v.spec, new Library(path.join(root, 'library')), root); for (const c of o.cast) delete c.file;
  if (order.use === 'shot.talk' || (order.use === 'shot.person' && ((order.action ?? (order.actions ? '' : 'talk')) === 'talk' || (order.actions ?? []).some((a) => a.do === 'talk')))) {
    const step = 0.08, n = Math.ceil(len / step) + 1, near = allWords.filter((w) => w.start < ends[i] && (w.end ?? w.start + 0.3) > starts[i]), voice = typeof story.voice === 'string' && fs.existsSync(story.voice) ? loudness(story.voice, starts[i], len, step) : null, a = Array(n).fill(0), b = Array(n).fill(0); let turn = 0; const alone = order.use === 'shot.person';
    for (const w of near) { const from = w.start - starts[i], to = (w.end ?? w.start + 0.3) - starts[i], syl = Math.max(1, (w.text.match(/[aeiouy]+/gi) ?? []).length); for (let k = Math.max(0, Math.ceil(from / step)); k < n && k * step < to; k++) (turn % 2 && !alone ? b : a)[k] = +(voice ? voice[k] ?? 0 : 0.35 + 0.6 * Math.abs(Math.sin(((k * step - from) / Math.max(0.05, to - from)) * syl * Math.PI))).toFixed(2); if (/[.?!]["')]*$/.test(w.text)) turn++; }
    if (near.length) o.speech = { step, a, b };
  }
  return standIn(v, order);
}
const { resolvePlace: findPlace } = await (await import('tsx/esm/api')).tsImport('../src/engine/scenes/places.ts', import.meta.url), placeOf = (p) => findPlace(p, 'point').lonLat;
const { flightEnd } = await (await import('tsx/esm/api')).tsImport('../src/engine/scenes/flightPath.ts', import.meta.url);
// a scene order becomes a full spec once its length is known
await loadLines(scenes.map((s) => s.visual?.order), async (rel) => JSON.parse(fs.readFileSync(path.join(root, 'public/maps', rel), 'utf8')));
scenes.forEach((s, i) => { if (s.visual?.type !== 'scene') return; for (const k of s.visual.order.use === 'map.flight' ? s.visual.order.keys ?? [] : []) if (k.word) { k.on = { t: { word: k.word, occ: k.occ } }; delete k.word; delete k.occ; } if (/^(shot|cut|film)\./.test(s.visual.order.use)) { const o = s.visual.order = structuredClone(s.visual.order); for (const k of [...(isFilm(o.use) ? [...(o.texts ?? []), ...(o.keys ?? []), ...(o.pins ?? []), ...(o.flag?.word ? [o.flag] : [])] : []), ...(o.actions ?? []), ...(o.use === 'shot.build' ? o.camera ?? [] : []), ...(o.labels ?? [])]) if (k?.word) { k.t = { word: k.word, occ: k.occ, offset: k.offset }; delete k.word; delete k.occ; delete k.offset; } } resolveCues(s.visual.order, starts[i]); const len = +(ends[i] - starts[i]).toFixed(3); if (isShot(s.visual.order.use) || isCut(s.visual.order.use)) { const o = s.visual.order; if (o.labels?.length) s.pins = { list: o.labels, ends: (o.use === 'shot.build' ? o.camera ?? [] : []).map((c) => c.t).filter((t) => t > 0) }; } if (isFilm(s.visual.order.use)) { if (aspect !== '9:16' && s.visual.order.use !== 'film.flight') { console.error(`Scene ${i + 1}: ${s.visual.order.use} is made for 9:16, this story is ${aspect}. Only film.flight works in every shape.`); process.exit(1); } delete s.pins; s.visual = { ...expandFilm(s.visual.order, len), ...(aspect === '9:16' ? {} : { res: aspect === '16:9' ? '1920x1080' : '1080x1080' }), use: s.visual.order.use }; if (s.visual.note) console.log(`Scene ${i + 1}: ${s.visual.note}`); } else if (isShot(s.visual.order.use)) s.visual = shotOf(s.visual.order, i, len); else if (isCut(s.visual.order.use)) s.visual = expandCut({ seed: seedOf(i), ...s.visual.order }, len); else { s.visual.dur = len; s.visual.spec = expandScene(s.visual.order, len, { ...sceneBase, seed: seedOf(i), people: true }); } syncLabels(s.visual.spec, allWords.filter((w) => w.start >= starts[i] - 0.05 && w.start < ends[i]).map((w) => ({ text: w.text, start: w.start - starts[i] }))); });
for (const [i, s] of scenes.entries()) if (s.visual?.spec?.engine === 'film') try { await readyFilm(s.visual.spec, path.dirname(path.resolve(inFile))); } catch (e) { console.error(`Scene ${i + 1}: ${e.message}`); process.exit(1); }
// ready people (shot.cutout, map element "person"): only the pictures that this story shows
{ const { attachPeople } = await import('./lib/people.mjs'); scenes.forEach((s, i) => { try { if (s.visual?.type === 'scene') attachPeople(s.visual.spec); } catch (e) { console.error(`Scene ${i + 1}: ${e.message}`); process.exit(1); } }); }
scenes.forEach((s, i) => { const n = s.visual?.spec?.note; if (n) console.log(`Scene ${i + 1}: ${n}`); });
{ // areas and routes from own files (GeoJSON, KML, GPX)
  const { fillOwn } = await (await import('tsx/esm/api')).tsImport('../src/engine/geoFiles.ts', import.meta.url), near = path.dirname(path.resolve(process.argv[2])), read = (f) => { const p = [path.resolve(f), path.resolve(near, f), path.join(root, f)].find((x) => fs.existsSync(x)); if (!p) throw new Error('file not found'); return fs.readFileSync(p, 'utf8'); };
  scenes.forEach((s, i) => { if (s.visual?.type === 'scene' && s.visual.spec?.scene === 'map') try { fillOwn(s.visual.spec, read); } catch (e) { console.error(`Scene ${i + 1}: ${e.message}`); process.exit(1); } });
}
{ // names the maps do not know, all of them at once and before anything is rendered
  const { unknownPlaces, realmCredit } = await (await import('tsx/esm/api')).tsImport('../src/engine/scenes/mapNames.ts', import.meta.url);
  const bad = scenes.flatMap((s, i) => (s.visual?.type === 'scene' && s.visual.spec?.scene === 'map' ? unknownPlaces(s.visual.spec).map((m) => `Scene ${i + 1}: ${m}`) : [])); if (bad.length) { console.error(bad.join('\n')); process.exit(1); }
  const old = scenes.map((s) => s.visual?.type === 'scene' && s.visual.spec?.scene === 'map' && realmCredit(s.visual.spec)).find(Boolean); if (old) j.credits = [...new Set([...(j.credits ?? []), old])];
  const { peopleCredits } = await (await import('tsx/esm/api')).tsImport('../src/engine/scenes/people.ts', import.meta.url), art = peopleCredits(scenes); if (art.length) j.credits = [...new Set([...(j.credits ?? []), ...art])];
}
if (EARTH) for (const s of scenes) if (s.visual?.spec?.scene === 'map') s.visual.spec.earth ??= 'fine';
// "living": true = the camera over the maps is never still (src/engine/living.ts); new stories have it, old ones move as they always did
// a photo beside the map (overlay "split"): the map makes room for it
for (const s of scenes) { const o = s.overlay?.find?.((x) => x.type === 'split'), m = s.visual?.spec; if (!o) continue; if (o.word) { o.t = { word: o.word, occ: o.occ }; delete o.word; delete o.occ; } o.image = path.resolve(o.image); if (!fs.existsSync(o.image)) { console.error(`split: no photo ${o.image}`); process.exit(1); } if (m?.scene === 'map') m.split = { side: o.side ?? 'top', share: o.share ?? 0.4 }; }
if (story.living) for (const s of scenes) if (s.visual?.spec?.scene === 'map' && s.visual.spec.cameraRhythm === 'kick') s.visual.spec.living ??= true;
// the many points of a road are its bends, no stops: no dots there
for (const s of scenes) { const m = s.visual?.spec; if (!m?.living || m.scene !== 'map') continue; for (const r of m.routes ?? []) { const between = r.points.slice(1, -1); if (r.points.length > 8 && between.every(Array.isArray)) m.pins = m.pins?.filter((p) => !between.includes(p.at) && !between.some((q) => String(q) === String(p.at))); } }
// map after map = one flight; a satellite scene before a Blender shot stands still, so the hand-over fits
scenes.forEach((s, i) => { if (s.visual?.type === 'geo') { if (s.visual.spec) resolveCues(s.visual.spec, starts[i]); if (['blender', '3d'].includes(scenes[i + 1]?.visual?.type)) s.visual.spec.motion ??= 'still'; } });
// photos and videos that stand on a map as cut-outs
for (const s of scenes) for (const e of s.visual?.spec?.scene === 'map' ? s.visual.spec.elements ?? [] : []) if (e.type === 'cutout' && !e.frames) try { const k = cutOut(path.resolve(e.image), { what: e.what }); e.frames = k.files.map((image) => ({ image })); e.fps = k.fps; delete e.image; } catch (x) { console.error(`CUTOUT: ${x.message}`); process.exit(1); }
// vehicles: a model from the library when there is one that fits, else the built-in one
const lib3d = new Library(path.join(root, 'library'));
/** an own model file on a map. With arms and legs it walks like our people: moves that are not in the file are written into a copy (library/media/moves) */
function ownOnMap(r) {
  const file = modelFile(r.model, root), body = bodyOf(file); if (!body.person) return { file }; const clip = r.action ?? (r.type === 'object' ? 'idle' : 'walk'); let own = file;
  if (!body.clips.includes(clip)) { own = path.join(root, 'library/media/moves', `${createHash('sha1').update(fs.readFileSync(file)).digest('hex').slice(0, 14)}.glb`); if (!fs.existsSync(own)) { fs.mkdirSync(path.dirname(own), { recursive: true }); let why = ''; try { const b = spawnSync(blenderPython(), [path.join(root, 'scripts/dev/bake-moves.py'), file, own], { encoding: 'utf8' }); why = b.status ? b.stderr.trim().split('\n').at(-1) : ''; } catch (e) { why = e.message; } if (why || !fs.existsSync(own)) { console.log(`${path.basename(file)}: its moves could not be made for the map, it stands still there (${why.slice(0, 160)})`); return { file, pose: PERSON_POSE }; } } }
  r.vehicle = 'walk'; delete r.action; return { file: own, pose: PERSON_POSE, clip };
}
scenes.forEach((s) => { for (const r of s.visual?.spec?.scene === 'map' ? [...(s.visual.spec.routes ?? []), ...(s.visual.spec.elements ?? []).filter((e) => e.type === 'object')] : []) { if (r.vehicle === 'none' || r.vehicle === 'dot' || r.model === false) { delete r.model; continue; } if (r.model && typeof r.model === 'object') continue; if (isModelFile(r.model)) { r.model = ownOnMap(r); continue; } const who = r.model && !fs.existsSync(r.model) && !lib3d.get(r.model) ? personFile(r.model) : null; if (who) { r.model = { file: who, pose: PERSON_POSE, clip: r.action ?? (r.type === 'object' ? 'idle' : 'walk') }; r.vehicle = 'walk'; delete r.action; continue; } const plain = story.theme !== 'knowledgia' && story.look !== 'vintage', word = r.model ?? r.vehicle ?? 'plane', real = REAL && (r.model || plain) && !(r.model && (fs.existsSync(r.model) || lib3d.get(r.model))) ? realVehicle(word, { exact: true }) : null; if (real) { r.model = real; continue; }
  const file = r.model && fs.existsSync(r.model) && r.model, it = file ? null : lib3d.model(r.model ?? r.vehicle ?? 'plane', { auto: !r.model && plain }); if (r.model && !file && !it) throw new Error(`No 3D model "${r.model}" in the library. Models: ${lib3d.items.filter((i) => i.type === 'model3d').map((i) => i.id).slice(0, 20).join(', ') || 'none yet'}. Without "model" the built-in ${r.vehicle ?? 'plane'} is used.`); if (file) r.model = { file: path.resolve(file) }; else if (it) r.model = { library: it.id }; } });
// a flight goes into a 3D scene or cut-away and out again as one move: no cut to be seen
scenes.forEach((s, i) => {
  const use = (k) => String(scenes[k]?.use ?? scenes[k]?.visual?.order?.use ?? ''), solid = (k) => isCut(use(k)) || isShot(use(k)), map = (k) => use(k).startsWith('map'), t = typeof s.transition === 'string' ? s.transition : s.transition?.type; if (!i || (t !== undefined && t !== 'dive')) return;
  if (solid(i) && map(i - 1) && (t === 'dive' || use(i - 1) === 'map.flight') && !/^shot\.(ground|city)$/.test(use(i))) s.transition = { type: 'dive', dir: 'in', ...(typeof s.transition === 'object' ? s.transition : {}) };
  if (map(i) && solid(i - 1) && (t === 'dive' || use(i) === 'map.flight' || use(i - 2) === 'map.flight')) s.transition = use(i - 1) === 'shot.ground' ? { type: 'dissolve', dur: 0.4 } : { type: 'dive', dir: 'out', ...(typeof s.transition === 'object' ? s.transition : {}) };
});
const joined = chainMaps(scenes.map((s, i) => ({ spec: ['scene', 'geo'].includes(s.visual?.type) ? s.visual.spec : undefined, shot: s.visual?.type === 'blender' ? s.visual.spec : undefined, dur: +(ends[i] - starts[i]).toFixed(3), order: s.visual?.order ?? (s.use ? { use: s.use } : undefined), transition: s.transition })));
// the rhythm of the camera: words and the time since the last move go into every map scene, then a short report
{ const { beatsOf, kickReport, planOfSpec } = await (await import('tsx/esm/api')).tsImport('../src/engine/kick.ts', import.meta.url), done = []; let last = null;
  scenes.forEach((s, i) => { const spec = s.visual?.type === 'scene' && s.visual.spec, len = +(ends[i] - starts[i]).toFixed(3); if (!spec || spec.scene !== 'map' || spec.cameraRhythm !== 'kick') { last = null; return; }
    spec.beats = beatsOf(allWords.filter((w) => w.start >= starts[i] - 0.02 && w.start < ends[i]).map((w) => ({ text: w.text, start: Math.max(0, w.start - starts[i]) })), last !== null ? Math.max(joined[i] ? 0 : 2.1, starts[i] - last) : undefined);
    const moves = planOfSpec(spec, len); done.push({ start: starts[i], dur: len, moves }); const m = moves.filter((x) => x.t < len).at(-1); last = m ? starts[i] + m.t : last; });
  if (done.length) { const r = kickReport(done); j.cameraRhythm = { ...r, starts: done.flatMap((d) => d.moves.filter((m) => m.t < d.dur).map((m) => +(d.start + m.t).toFixed(2))) }; console.log(`camera: ${r.moves} moves, ${r.perMinute} per minute, longest time without a new move ${r.longest.toFixed(1)} s (at ${r.at.toFixed(1)} s)${r.longest > 3.05 ? ' - more than the 3 s that were wanted' : ''}`); } }
const NEW_TRANS = ['dissolve', 'whip', 'zoom', 'flash', 'dip', 'glitch', 'luma', 'punch', 'dive', 'ink'];
const transOf = (i, s) => { const t = i && !joined[i] ? (s.transition ?? story.transition) : undefined; if (!t || t === 'none') return null; const o = typeof t === 'string' ? { type: t } : t; return NEW_TRANS.includes(o.type) ? o : null; };
const legacyTrans = (i, s) => { if (transOf(i, s)) return 'none'; const t = i && !joined[i] ? (s.transition ?? story.transition ?? 'none') : 'none'; return typeof t === 'string' ? t : 'none'; };
const TRANS_DUR = { dissolve: 0.5, whip: 0.45, zoom: 0.5, flash: 0.35, dip: 0.7, glitch: 0.4, luma: 0.6, punch: 0.3, dive: 0.8, ink: 1 };
function clipFx(s, v, dur, i) {
  const f = {};
  if (s.cam) f.cam = s.cam;
  if (s.speedRamp || s.freeze || s.reverse) f.remap = buildRemap({ dur, offset: v.offset ?? 0, speedRamp: s.speedRamp, freeze: s.freeze, reverse: s.reverse });
  const tr = transOf(i, s); if (tr) f.trans = { ...tr, dur: tr.dur ?? TRANS_DUR[tr.type] };
  return f;
}
scenes.forEach((s, i) => {
  if (s.visual?.spec) { resolveCues(s.visual.spec, starts[i]); naturalSpec(s.visual.spec); }
  if (EARTH && s.visual?.type === 'blender') for (const o of s.visual.spec.objects ?? []) if (o.kind === 'shot' && o.model === 'earth') { o.fine ??= true; if (o.fine) s.visual.credits = { ...s.visual.credits, space: true }; }
  const id = `scene${i + 1}`; let v = s.visual ?? { type: 'title', text: s.narration };
  const dur = +(ends[i] - starts[i]).toFixed(3);
  // visual {type:"blender", spec:{...3d spec}, res?, samples?}: real Blender render (scripts/blender.mjs), cached by hash in library/media/blender
  if (v.type === 'blender') {
    if (story.trees === 'flat') v.spec.trees ??= 'flat';
    const h = createHash('sha1').update(JSON.stringify(['v3', v.spec, v.res, v.samples, dur, story.fps ?? 30, ...(FINE ? ['fine'] : [])])).digest('hex').slice(0, 12), mp4 = path.join(root, 'library/media/blender', `${h}.mp4`);
    const sf = path.join(root, 'library/media/blender', `${h}.json`), bo = { seconds: dur, fps: story.fps ?? 30, res: v.res ?? (aspect === '9:16' ? (FINE ? '576x1024' : '540x960') : FINE ? '1024x576' : '960x540'), samples: v.samples ?? (FINE ? 8 : 3), ...(FINE && !v.res && v.spec.engine !== 'film' ? { up: aspect === '9:16' ? '1080x1920' : '1920x1080' } : {}), trackFile: sf.replace(/\.json$/, '.track.json') };
    fs.mkdirSync(path.dirname(sf), { recursive: true }); fs.writeFileSync(sf, JSON.stringify(v.spec));
    let file = mp4;
    if (!fs.existsSync(mp4)) {
      if (DRAFT) {   // C1: 3 key frames now, full render in the background; render.mjs swaps the real one in
        console.log(`blender: scene ${i + 1} (${dur}s) draft...`); const keys = s.pins || v.spec.objects?.[0]?.build ? Math.max(4, Math.min(20, Math.round(dur * 1.3))) : 3; file = makeDraft(sf, mp4.replace(/\.mp4$/, keys === 3 ? '.draft.mp4' : `.draft${keys}.mp4`), { ...bo, keys }); startBackground(sf, mp4, bo);
      } else if (runningPid(mp4)) console.log(`blender: scene ${i + 1} is rendering in the background; render.mjs will wait for it`);
      else { console.log(`blender: rendering scene ${i + 1} (${dur}s)...`); renderBlender(sf, mp4, { ...bo, resume: true }); }
    }
    if (v.labels?.length) { for (const k of v.labels) if (k?.word) { k.t = { word: k.word, occ: k.occ, offset: k.offset }; delete k.word; delete k.occ; delete k.offset; } resolveCues(v.labels, starts[i]); s.pins ??= { list: v.labels, ends: [] }; }
    if (s.pins && !fs.existsSync(bo.trackFile)) { console.log(`blender: scene ${i + 1}: where the things are, for the labels...`); renderBlender(sf, mp4, { ...bo, trackOnly: true, framesDir: `${mp4}.trackonly`, quiet: true }); } if (s.pins) s.pins.file = bo.trackFile;
    const few = v.spec.engine === 'film' ? '' : fewHouses(v.spec); if (few) console.log(`scene ${i + 1}: ${few}`);
    const blender = { final: mp4, spec: sf, opts: bo };
    const objs = v.spec.objects ?? [];
    // credits for what Blender used (the scene becomes a plain video): GLB/HDRI library items, satellite drape, OSM
    const credits = v.spec.engine === 'film' ? filmCredits(v.spec) : { library: [...objs.flatMap((o) => [o.library, ...(o.cast ?? []).map((c) => c.library)]), v.spec.hdri?.library ?? (typeof v.spec.hdri === 'string' && !v.spec.hdri.includes('/') ? v.spec.hdri : undefined)].filter(Boolean),
      imagery: [...new Set(objs.filter((o) => o.kind === 'place' || o.model === 'wall').map((o) => o.drape?.source ?? o.source ?? 's2'))], eox: objs.some((o) => o.kind === 'place' && (o.drape?.source ?? o.source ?? 's2').startsWith('eox')), osm: objs.some((o) => o.kind === 'place' && o.osm) };
    { const all = buildingCredits([...new Set(objs.flatMap((o) => builtFrom(o)))]); if (all.length) credits.lines = [...(credits.lines ?? []), ...all]; }
    v = { type: 'video', file: fs.existsSync(mp4) ? mp4 : file, credits, blender };
  }
  let asset;
  if (v.type === 'scene') asset = { id, name: id, kind: 'procedural-scene', duration: dur, spec: v.spec };
  else if (v.type === 'geo') asset = { id, name: id, kind: 'procedural-geo', duration: dur, spec: v.spec };
  else if (v.type === '3d') {
    asset = { id, name: id, kind: 'procedural-3d', duration: dur, spec: v.spec };
    if (!DRAFT) console.warn(`WARNING scene ${i + 1}: "type":"3d" is the in-app DRAFT renderer (simple shading, no satellite place). For the final video use "type":"blender" with the same spec.`);
  }
  else if (v.type === 'infographic') asset = { id, name: id, kind: 'procedural-infographic', duration: dur, spec: v.spec };
  else if (v.type === 'title') asset = { id, name: id, kind: 'procedural-infographic', duration: dur, spec: { theme: v.theme ?? 'dark', items: [{ kind: 'title', t: 0, text: v.text ?? '', sub: v.sub, rect: [0.06, 0.3, 0.88, 0.4] }] } };
  else if (v.library) asset = { id, library: v.library, duration: dur };
  else asset = { id, name: id, kind: v.type === 'video' ? 'video' : 'image', duration: v.type === 'video' ? v.assetDuration ?? dur : dur, src: path.resolve(v.file) };
  if (v.credits) asset.credits = v.credits;
  if (v.blender) asset.blender = v.blender;
  if (s.n && s.n !== i + 1) asset.n = s.n;
  j.assets[id] = asset;
  vtrack.clips.push({ ...tmpl, id: `clip_${id}`, trackId: vtrack.id, assetId: id, name: id, startTime: starts[i], duration: dur, sourceDuration: asset.duration, mediaOffset: v.offset ?? 0, speed: 1, speedCurve: [], speedCurvePreset: 'none', keyframes: [], transitionIn: legacyTrans(i, s), transitionOut: 'none', transitionDuration: 0.4, ...clipFx(s, v, dur, i) });
});

const fxEvents = [], over = (i) => (scenes[i + 1]?._zoom ? ends[i + 1] : ends[i]);   // what lies over the picture stays through both parts of a map.city
// scene `fx`: overlay graphics (photo cards, arrow/circle/underline/box, spotlight) -> one overlay clip per scene on top of the picture
const otrack = j.project.tracks.find((t) => t.type === 'overlay');
// scene `track`: texts, arrows, circles, pictures pinned to something in the video (scripts/lib/track.mjs)
scenes.forEach((s, i) => {
  if (!s.track?.length) return;
  const id = `track${i + 1}`, dur = +(ends[i] - starts[i]).toFixed(3), clip = vtrack.clips.find((c) => c.id === `clip_scene${i + 1}`), a = j.assets[`scene${i + 1}`], file = a.library ? lib3d.filePath(lib3d.get(a.library)) : a.src, [W, H] = aspect === '9:16' ? [1080, 1920] : aspect === '16:9' ? [1920, 1080] : [1080, 1080];
  resolveCues(s.track, starts[i]);
  try { const { width: vw, height: vh } = videoSize(file); j.assets[id] = { id, name: id, kind: 'procedural-fx', duration: dur, spec: buildTracks(s.track, { file, vw, vh, offset: clip.mediaOffset, remap: clip.remap, cam: clip.cam, dur }, W, H, `Scene ${i + 1}`, (x) => console.log(x)) }; } catch (e) { console.error(`TRACK: ${e.message}`); process.exit(1); }
  otrack.clips.push({ ...tmpl, id: `clip_${id}`, kind: 'overlay', trackId: otrack.id, assetId: id, name: id, startTime: starts[i], duration: dur, sourceDuration: dur, mediaOffset: 0, speed: 1, speedCurve: [], speedCurvePreset: 'none', keyframes: [], transitionIn: 'none', transitionOut: 'none', transitionDuration: 0.4, opacity: 1, blendMode: 'source-over' });
  for (const it of j.assets[id].spec.items) fxEvents.push({ t: starts[i] + it.t, kind: { arrow: 'arrow', circle: 'ring', picture: 'card' }[it.kind] ?? 'move:s' });
});
// scene `labels` of a Blender scene: words, arrows, rings and rulers that hold on to its things (scripts/lib/pins3d.mjs)
{ const { frameOf } = await (await import('tsx/esm/api')).tsImport('../src/engine/scenes/kit.ts', import.meta.url), { captionBand } = await (await import('tsx/esm/api')).tsImport('../src/engine/scenes/captionBand.ts', import.meta.url);
  scenes.forEach((s, i) => {
    if (!s.pins?.file) return; const id = `pins${i + 1}`, dur = +(ends[i] - starts[i]).toFixed(3), [W, H] = aspect === '9:16' ? [1080, 1920] : aspect === '16:9' ? [1920, 1080] : [1080, 1080], caps = story.captions !== false, f = frameOf(W, H, caps).box, band = captionBand(W, H, caps), safe = { x: f.x * 0.6, y: f.y, w: f.w + f.x * 0.4, h: (band ? band.y : f.y + f.h) - f.y - 8 };
    try { const items = buildPins(s.pins.list, JSON.parse(fs.readFileSync(s.pins.file, 'utf8')), dur, { W, H, safe, ends: s.pins.ends, where: `Scene ${i + 1}`, say: (x) => console.log(x) }); j.assets[id] = { id, name: id, kind: 'procedural-fx', duration: dur, spec: { items } }; for (const x of pinSounds(items)) fxEvents.push({ ...x, t: starts[i] + x.t }); } catch (e) { console.error(`LABELS: ${e.message}`); process.exit(1); }
    otrack.clips.push({ ...tmpl, id: `clip_${id}`, kind: 'overlay', trackId: otrack.id, assetId: id, name: id, startTime: starts[i], duration: dur, sourceDuration: dur, mediaOffset: 0, speed: 1, speedCurve: [], speedCurvePreset: 'none', keyframes: [], transitionIn: 'none', transitionOut: 'none', transitionDuration: 0.4, opacity: 1, blendMode: 'source-over' });
  });
}
// scene `cutout`: photos and videos without their background, in front of the picture (words can pass behind them)
scenes.forEach((s, i) => {
  if (!s.cutout?.length) return;
  const id = `cutout${i + 1}`, dur = +(over(i) - starts[i]).toFixed(3); resolveCues(s.cutout, starts[i]);
  try { j.assets[id] = { id, name: id, kind: 'procedural-fx', duration: dur, spec: { items: buildCutouts(s.cutout) } }; } catch (e) { console.error(`CUTOUT: scene ${i + 1}: ${e.message}`); process.exit(1); }
  otrack.clips.push({ ...tmpl, id: `clip_${id}`, kind: 'overlay', trackId: otrack.id, assetId: id, name: id, startTime: starts[i], duration: dur, sourceDuration: dur, mediaOffset: 0, speed: 1, speedCurve: [], speedCurvePreset: 'none', keyframes: [], transitionIn: 'none', transitionOut: 'none', transitionDuration: 0.4, opacity: 1, blendMode: 'source-over' });
  for (const c of s.cutout) fxEvents.push({ t: starts[i] + (c.t ?? 0), kind: 'card' });
});
scenes.forEach((s, i) => {
  if (!s.fx?.length) return;
  const id = `fx${i + 1}`, dur = +(over(i) - starts[i]).toFixed(3);
  resolveCues(s.fx, starts[i]);
  j.assets[id] = { id, name: id, kind: 'procedural-fx', duration: dur, spec: { items: s.fx } };
  otrack.clips.push({ ...tmpl, id: `clip_${id}`, kind: 'overlay', trackId: otrack.id, assetId: id, name: id, startTime: starts[i], duration: dur, sourceDuration: dur, mediaOffset: 0, speed: 1, speedCurve: [], speedCurvePreset: 'none', keyframes: [], transitionIn: 'none', transitionOut: 'none', transitionDuration: 0.4, opacity: 1, blendMode: 'source-over' });
  for (const it of s.fx) { const t0 = starts[i] + (it.t ?? 0); fxEvents.push({ t: t0, kind: { card: 'card', arrow: 'arrow', circle: 'ring', underline: 'draw', box: 'draw', banner: 'move:s' }[it.type] ?? 'move:s' }); }
});
// ready-made overlays (name strip, subscribe button, number...) of a scene; story-level "overlay" runs over the whole video
const ovClip = (id, start, dur, items) => {
  j.assets[id] = { id, name: id, kind: 'procedural-scene', duration: dur, spec: { scene: 'overlay', look: story.look, items } };
  otrack.clips.push({ ...tmpl, id: `clip_${id}`, kind: 'overlay', trackId: otrack.id, assetId: id, name: id, startTime: start, duration: dur, sourceDuration: dur, mediaOffset: 0, speed: 1, speedCurve: [], speedCurvePreset: 'none', keyframes: [], transitionIn: 'none', transitionOut: 'none', transitionDuration: 0.4, opacity: 1, blendMode: 'source-over' });
  for (const e of sceneSounds(j.assets[id].spec, dur)) fxEvents.push({ ...e, t: start + e.t });
};
scenes.forEach((s, i) => { if (s.overlay?.length) { // stickers on the map below keep out of these
  const m = s.visual?.spec; if (m?.scene === 'map' && m.elements?.some((e) => e.type === 'sticker')) { const over = s.overlay.filter((o) => ['number', 'location', 'stamp'].includes(o.type)).map(({ type, text, at }) => ({ type, text, at })); if (over.length) m.over = over; }
  for (const o of s.overlay) if (o.type === 'sticker') { if (o.word) { o.t = { word: o.word }; delete o.word; } for (const k of ['ban', 'react']) if (typeof o[k] === 'string') o[k] = { word: o[k] }; } resolveCues(s.overlay, starts[i]); ovClip(`overlay${i + 1}`, starts[i], +(over(i) - starts[i]).toFixed(3), s.overlay); } });
if (story.overlay?.length) { checkScenes([{ use: 'background', overlay: story.overlay }]); ovClip('overlay_all', 0, +total.toFixed(3), story.overlay); }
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
// captions: karaoke phrases (break at punctuation, pauses and width; all at one size, see lib/captions.mjs) with the spoken word highlighted
const cap = story.captions === false ? null : { y: aspect === '9:16' ? 66 : 86, ...(aspect === '9:16' ? { ...(story.living ? { fontSize: 56, maxWords: 4, maxChars: 26, lines: 1, strokeWidth: 4, maxWidth: 80 } : { fontSize: 78, maxWords: 3, maxChars: 20, lines: 2, strokeWidth: 5, maxWidth: 76 }) } : { fontSize: 46, maxWords: 4, maxChars: 32, lines: 1, maxWidth: 90 }), color: '#FFFFFF', highlight: '#FFD60A', mode: 'karaoke', ...(typeof story.captions === 'object' ? story.captions : {}) };
if (cap) {
  const phrases = splitPhrases(allWords, { fontSize: cap.fontSize, font: cap.font, maxWords: cap.maxWords, maxChars: cap.maxChars, lines: cap.lines, maxWidth: cap.maxWidth, W: aspect === '9:16' ? 1080 : 1920, H: aspect === '9:16' ? 1920 : 1080 });
  phrases.forEach(({ words: ws, br }, i) => {
    const sceneIdx = Math.max(0, starts.findLastIndex((t) => t <= ws[0].start + 0.01)), sc = scenes[sceneIdx] ?? {};
    const text = ws.map((w) => w.text).join(' ');
    const capY = (sc.caption !== undefined || sc.avoid) ? placeCaption({ want: sc.caption ?? cap.pos ?? cap.y, avoid: sc.avoid ?? [], chars: br ? Math.max(ws.slice(0, br).map((w) => w.text).join(' ').length, ws.slice(br).map((w) => w.text).join(' ').length) : text.length, lines: br ? 2 : 1, fontSize: cap.fontSize, W: aspect === '9:16' ? 1080 : 1920, H: aspect === '9:16' ? 1920 : 1080 }) : cap.y;
    const start = Math.max(0, ws[0].start - 0.04), nextStart = phrases[i + 1]?.words[0].start ?? total;
    const endcardAt = scenes.findIndex((x) => x._endcard), capLimit = endcardAt >= 0 ? starts[endcardAt] - 0.02 : total;   // captions never run into the end card
    const end = Math.min(ws.at(-1).end + 0.22, nextStart - 0.04, capLimit);
    if (end - start < 0.15) return;
    ttrack.clips.push({ ...tmpl, id: `cap_${i}`, trackId: ttrack.id, name: `cap ${i + 1}`, kind: 'text', assetId: undefined, startTime: +start.toFixed(3), duration: +(end - start).toFixed(3), mediaOffset: 0, sourceDuration: end - start, speed: 1, speedCurve: [], speedCurvePreset: 'none', keyframes: [], fadeIn: 0, fadeOut: 0, transitionIn: 'none', transitionOut: 'none', volume: 0, muted: true,
      textStyle: { content: br ? `${ws.slice(0, br).map((w) => w.text).join(' ')}\n${ws.slice(br).map((w) => w.text).join(' ')}` : text, fitGroup: 'captions', fontFamily: cap.font ?? 'Montserrat', fontSize: cap.fontSize, color: cap.color, highlightColor: cap.highlight, backgroundColor: 'transparent', x: aspect === '9:16' ? 45 : 50, y: capY, maxWidth: cap.maxWidth, textAlign: 'center', strokeColor: cap.stroke ?? '#000', strokeWidth: cap.strokeWidth ?? 2.5, animation: cap.mode === 'karaoke' ? 'karaoke' : 'fade', words: ws.map((w, k) => ({ text: w.text, start: w.start, end: w.end, ...(br && k === br ? { br: true } : {}) })) } });
  });
}

// overlays per scene: year pill / typed text / counting number / free text.  t = scene-local seconds or {word}.
//   {type:"year",text:"1917",t:{word:"1917"},dur:2.5,y:18}  {type:"typed",text:"Halifax, 1917",...}  {type:"count",text:"2,000 died",from:0}
const overlayEvents = [];
scenes.forEach((sc, i) => (sc.overlays ?? []).forEach((o, k) => {
  const abs = o.t && typeof o.t === 'object' ? cueTime(o.t, starts[i]) : starts[i] + (o.t ?? 0.3);
  const dur = Math.max(0.3, Math.min(o.dur ?? Math.max(1.5, Math.min(4, over(i) - abs)), total - abs));
  const kind = o.type ?? 'text';
  const common = { content: o.text, fontFamily: 'Montserrat', fontSize: o.fontSize ?? (aspect === '9:16' ? 64 : 56), color: o.color ?? '#FFFFFF', x: o.x ?? 50, y: o.y ?? (kind === 'year' ? 16 : 30), textAlign: 'center', strokeColor: '#000', strokeWidth: 2 };
  const style = kind === 'year' ? { ...common, backgroundColor: o.bg ?? '#C0392B', animation: 'scale-pop', pill: true, fontSize: o.fontSize ?? 58 }
    : kind === 'typed' ? { ...common, backgroundColor: o.bg ?? 'rgba(0,0,0,0.55)', animation: 'typewriter', typeCps: o.cps ?? 14 }
    : kind === 'count' ? { ...common, backgroundColor: o.bg ?? 'transparent', animation: 'count', countFrom: o.from ?? 0, countDur: o.countDur ?? 1.6, fontSize: o.fontSize ?? 84, color: o.color ?? '#FFD60A' }
    : { ...common, backgroundColor: o.bg ?? 'transparent', animation: o.animation ?? 'slide-up' };
  ttrack.clips.push({ ...tmpl, id: `ov_${i}_${k}`, trackId: ttrack.id, name: `${kind} ${o.text}`, kind: 'text', assetId: undefined, startTime: +abs.toFixed(3), duration: +dur.toFixed(3), mediaOffset: 0, sourceDuration: dur, speed: 1, speedCurve: [], speedCurvePreset: 'none', keyframes: [], fadeIn: 0, fadeOut: 0, transitionIn: 'none', transitionOut: 'none', volume: 0, muted: true, textStyle: style });
  if (kind === 'year') overlayEvents.push({ t: abs, kind: 'stamp', gain: 0.8 });
  else if (kind === 'typed') { const n = o.text.length, cps = o.cps ?? 14; for (let c = 0; c < Math.min(n, Math.floor(dur * cps)); c++) overlayEvents.push({ t: abs + c / cps, kind: 'type' }); }
  else if (kind === 'count') { const cd = o.countDur ?? 1.6; for (let c = 0; c < 8; c++) overlayEvents.push({ t: abs + (cd * (1 - (1 - c / 8) ** 2)), kind: 'tick' }); overlayEvents.push({ t: abs + cd, kind: 'ding' }); }
  else overlayEvents.push({ t: abs, kind: 'pop' });
}));

if (story.voice) j.audio.push({ file: path.resolve(story.voice), role: 'voice', start: 0, volume: story.voiceVolume ?? 1 });
const storySeed = typeof story.seed === 'number' ? story.seed : [...String(story.title ?? inFile)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
if (story.music) {
  // "tense" | {mood | library | file, drop?} | a list of two or three with "at" (see lib/music.mjs); ducks under the voice (mixer)
  const parts = musicParts(story.music), lib = new Library(path.join(root, 'library'));
  const timeOf = (v) => { if (v && typeof v === 'object') return v.t !== undefined ? Number(v.t) : cueTime(v); if (!(v >= 1 && v <= scenes.length)) { console.error(`music: there is no scene ${v} (1 to ${scenes.length})`); process.exit(1); } return starts[v - 1]; };
  try { j.audio.push(...planMusic({ lib, parts, total, timeOf, seed: storySeed, log: (m) => console.log(m) })); } catch (e) { console.error(e.message); process.exit(1); }
  if (parts.some((m) => m.auto) && !j.audio.some((a) => a.role === 'music')) console.log('tip: no music in the library yet. Get it: node scripts/packs.mjs music story.json');
}

if (story.hidden) { const h = await placeHidden(j, story.hidden); console.log(h.text); if (!h.ok) process.exit(1); }
// "guide": the camera is calmed and the marks for the eye are worked out before the sounds, so that a whoosh comes with its move
{ const g = await guideJob(j, allWords); if (g.scenes) { console.log(`guide: ${g.scenes} map scenes planned${g.slowed ? `, camera calmed in ${g.slowed}` : ''}${g.notes.some((n) => n.level === 'bad') ? `, ${g.notes.filter((n) => n.level === 'bad').length} to fix` : ''}`); for (const n of g.notes) console.log(`${n.level === 'bad' ? '✖' : '·'} guide, scene ${n.scene}, ${n.t.toFixed(1)} s (${n.part}): ${n.text}`); } }

// auto SFX: whoosh on cuts + camera moves, pop on pins/labels, ding on highlights (real library recordings win over the synth pack)
// density: "low" | "normal" | "high" (default for Shorts); own sounds: "sfx" on a scene, "cues": [{t, sound, dur?}] on a scene or on the story
let sfxCount = 0, sfxNote = '', allEvents = [], hush = null, motifAt = null; const heard = story.sfx !== false && (story.soundPlace || story.air) ? await mapPlaces(j) : [];
const cueList = [...(story.cues ?? []).map((c) => ({ ...c, at: 0, where: 'cues' })), ...scenes.flatMap((s, i) => (s.cues ?? []).map((c) => ({ ...c, at: starts[i], where: `scene ${i + 1}: cues` })))];
if (story.sfx !== false || cueList.length) {
  const lib = new Library(path.join(root, 'library')), opt = typeof story.sfx === 'object' && !Array.isArray(story.sfx) ? story.sfx : {}, density = opt.density ?? (aspect === '9:16' ? 'high' : 'normal'), wrong = [];
  if (!DENSITIES.includes(density)) { console.error(`sfx: density "${density}" is not known. Use one of: ${DENSITIES.join(', ')}`); process.exit(1); }
  ensureSynthPack(lib);
  const events = [], auto = story.sfx !== false;
  const TRANS_SFX = { whip: 'move:m', zoom: 'move:l', flash: 'boom', dip: 'move:s', glitch: 'riser', luma: 'move:m', punch: 'thud', dive: 'move:l', ink: 'move:m', dissolve: 'move:s' };
  for (const c of cueList) { const t = c.t && typeof c.t === 'object' ? cueTime(c.t) : c.at + (c.t ?? NaN), kind = c.sound ?? c.kind, bad = !Number.isFinite(t) ? `every cue needs "t" (seconds)` : !kind ? 'every cue needs "sound"' : checkSound(lib, kind); if (bad) wrong.push(`${c.where}: ${bad}`); else events.push({ t, kind, own: true, ...(c.dur ? { dur: c.dur } : {}), ...(c.gain ? { gain: c.gain } : {}) }); }
  if (auto) scenes.forEach((s, i) => {
    const tr = transOf(i, s), len = ends[i] - starts[i]; if (i > 0) events.push({ t: starts[i], kind: tr ? TRANS_SFX[tr.type] ?? 'cut' : 'cut' }); if (s.sfx === false) return;
    for (const x of [].concat(s.sfx ?? [])) { const e = typeof x === 'string' ? { t: 0.1, kind: x } : { ...x, kind: x.kind ?? x.sound }; const bad = checkSound(lib, e.kind); if (bad) { wrong.push(`scene ${i + 1}: ${bad}`); continue; } events.push({ ...e, own: true, t: Math.max(0, starts[i] + (e.t ?? 0.1)) }); }
    const ev = s.visual?.type === 'scene' || s.visual?.spec?.engine === 'film' ? sceneSounds(s.visual.spec, s.visual.dur ?? len).map((e) => { const w = s.visual.spec?.guided?.warp, at = (t) => starts[i] + (/^(move|land)/.test(e.kind) || t === e.land ? unwarped(w, t) : t); return { ...e, t: at(e.t), ...(e.land !== undefined ? { land: at(e.land) } : {}) }; }) : sceneEvents({ ...s.visual, dur: len }, starts[i]); events.push(...ev); const first = events.length - ev.length;
    // every place has a background: what the scene itself brings, else what its words say, else wind over a map and still air behind a chart
    const above = story.air && heard.find((m) => m.n === i + 1); if (above) { const o = s.visual?.order ?? s; for (const e of ev) if (e.kind.startsWith('bed:') && (e.dur ?? 0) > len * 0.7) events.splice(events.indexOf(e), 1); events.push(...airOf(above, bedFor(`${o.bed ?? s.bed ?? ''} ${JSON.stringify([o.place, o.places, o.at, o.country, o.title, o.text])} ${s.narration ?? ''}`) ?? 'bed:forest')); }
    else if (density !== 'low' && !ev.some((e) => e.kind.startsWith('bed:') && (e.dur ?? 0) > len * 0.7)) { const map = s.visual?.type === 'geo' || s.visual?.spec?.scene === 'map', o = s.visual?.order ?? s; events.push({ t: starts[i], kind: bedFor(`${o.bed ?? s.bed ?? ''} ${JSON.stringify([o.place, o.places, o.at, o.country, o.title, o.text, o.use])} ${s.narration ?? ''}`) ?? (map ? 'bed:wind' : 'bed:air'), dur: len }); }
    if (typeof s.sfxVolume === 'number') for (const e of events.slice(first)) e.gain = +((e.gain ?? 1) * s.sfxVolume).toFixed(2);   // patch.mjs "scene 4 quieter"
  });
  if (wrong.length) { console.error(wrong.join('\n')); process.exit(1); }
  if (auto) events.push(...overlayEvents, ...fxEvents);
  if (story.soundPlace && heard.length) console.log(`soundPlace: ${placeEvents(events, heard)} sounds have their side of the picture`);
  if (story.hush || story.motif) { hush = hushTime(story.hush, { events, starts, total, wordTime: cueTime }); if (hush === null) console.log('hush: no moment stands out enough; name one: "hush": {"word": "..."}'); }
  allEvents = events; const caps = ttrack.clips.filter((c) => c.id.startsWith('cap_')).map((c) => c.startTime), speech = allWords.length && typeof story.voice === 'string' ? detectSpeech(story.voice).segs : [];
  const plan = auto ? planSfx(events, { density, total, phrases: caps, words: allWords.map((w) => w.start), big: events.filter((e) => e.land !== undefined).map((e) => e.land) }) : events;
  const voiceDb = speech.length ? voiceLevel(story.voice, speech, story.voiceVolume ?? 1) : -20, entries = sfxEntries(lib, hush !== null && story.hush ? hushEvents(plan, hush) : plan, { volume: opt.volume ?? 1, seed: storySeed % 97, end: total, speech, voiceDb });
  if (hush !== null && story.hush) { hushEntries(entries, hush); console.log(`hush: silence before ${hush.toFixed(1)} s, then one deep soft hit`); }
  if (hush !== null && story.motif) motifAt = { lib, voiceDb };
  j.audio.push(...entries); const st = sfxStats(entries, total); sfxCount = st.count; sfxNote = ` (${st.perSecond} per second, ${density})`; j.project.sfxDensity = auto ? density : 'low';
  if (auto && !entries.some((e) => !String(e.id).startsWith('sfx-synth-'))) console.log('tip: only sounds made in code are there, library/starter is missing');
}

if (story.music && j.audio.some((a) => a.role === 'music')) {   // strong beats on the big moments, a breath before the biggest ("big": {"word"} chooses it, "fit": false and "breath": false switch it off)
  const parts = musicParts(story.music), b = parts.find((m) => m.big !== undefined)?.big ?? (hush !== null ? { t: hush } : undefined); fitMusic(j.audio, { events: allEvents, starts, total, parts, big: b === undefined ? null : typeof b === 'number' ? starts[b - 1] ?? null : b.t !== undefined ? Number(b.t) : cueTime(b), log: (m) => console.log(m) });
}

if (motifAt) {   // after the music has found its place: the notes take its key
  const m = j.audio.find((a) => a.role === 'music' && (a.start ?? 0) <= hush && hush < (a.start ?? 0) + (a.duration ?? Infinity)); let key = null; if (m) { const r = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(Math.max(0, (m.offset ?? 0) + hush - (m.start ?? 0) - 12)), '-t', '24', '-i', m.file, '-ac', '1', '-ar', '11025', '-f', 's16le', '-'], { maxBuffer: 1 << 26 }); if (r.stdout?.length > 50000) key = keyOf(r.stdout, 11025); }
  j.audio.push(...motifEntries(motifAt.lib, story.motif, hush, { voiceDb: motifAt.voiceDb, key, marks: soundMarks, log: (x) => console.log(x) }));
}
{ let old = null; try { old = JSON.parse(fs.readFileSync(outFile, 'utf8')); } catch { /* the first time */ } const gone = stopUnneeded(old, j); if (gone.length) console.log(`stopped ${gone.length} render(s) of scenes that have changed`); }
fs.writeFileSync(outFile, JSON.stringify(j, null, 2));
console.log(`wrote ${outFile}: ${scenes.length} scenes, ${total.toFixed(1)}s, ${aspect}${story.voice ? ', synced to voice' : ', timed from text'}${sfxCount ? `, ${sfxCount} sfx${sfxNote}` : ''}`);
starts.forEach((s, i) => console.log(`  scene ${i + 1}: ${s.toFixed(2)}–${ends[i].toFixed(2)}  ${(scenes[i].visual?.type ?? 'title')}`));
