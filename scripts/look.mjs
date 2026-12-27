#!/usr/bin/env node
// Automatic look check:  node scripts/look.mjs job.json [video.mp4] [out folder] [--step 0.2] [--json] [--frames logs/lookfix.json]
// Frames most likely to be wrong on one picture:  node scripts/look.mjs out.mp4 --risky [sheet.jpg]   (finds job.json beside the video)
// Goes through the whole video and lists what looks wrong, with times and small pictures of only those frames (problems.jpg):
//   from the renderer (5 times a second): texts on each other, a name on top of a model, texts cut off, captions under the buttons of
//   YouTube Shorts, a ship on land or a car on water, models whose front is not known, places that are spoken but never shown
//   from the video (every frame): nothing moves for over a second, nearly empty pictures, one-frame jumps; blurred satellite pictures
import './lib/brief.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Library } from './lib/library.mjs';
import { PictureMeter, placementProblems, readingProblems, sharpness, unseenPlaces } from './lib/look.mjs';
import { openJob } from './lib/renderer.mjs';
import { CLOSE, dirtySea, seaProblems } from './lib/pictureFaults.mjs';
import { pictureKey } from './lib/lookfix.mjs';
import { jobBeside, risky } from './lib/risky.mjs';
import { readFrames } from './lib/videoAnalysis.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), argv = process.argv.slice(2), pos = argv.filter((a, i) => !a.startsWith('--') && !['--step', '--frames', '--max'].includes(argv[i - 1]));
const jobFile = pos[0], video = pos.slice(1).find((f) => /\.(mp4|mov|webm)$/i.test(f)), outDir = pos.slice(1).find((f) => f !== video) ?? path.join(path.dirname(path.resolve(jobFile ?? '.')), 'look'), json = argv.includes('--json');
if (argv.includes('--risky')) {   // node scripts/look.mjs out.mp4 [job.json] --risky [out.jpg]
  const vid = pos.find((f) => /\.(mp4|mov|webm)$/i.test(f)), jf = pos.find((f) => /\.json$/i.test(f)) ?? (vid && jobBeside(vid)), to = pos.find((f) => /\.(jpe?g|png)$/i.test(f)) ?? (vid && vid.replace(/\.\w+$/, '-risky.jpg'));
  if (!vid || !fs.existsSync(vid)) { console.error('usage: node scripts/look.mjs out.mp4 [job.json] --risky [sheet.jpg]'); process.exit(2); }
  const list = await risky(vid, { job: jf ? JSON.parse(fs.readFileSync(jf, 'utf8')) : null, out: to, max: Number(argv[argv.indexOf('--max') + 1]) || 30 }); if (json) console.log(JSON.stringify({ moments: list, sheet: to })); else { list.forEach((m, n) => console.log(`${String(n + 1).padStart(2)}  ${m.t.toFixed(2).padStart(6)} s  ${m.why}`)); console.log(`${list.length} frames to look at: ${to}${jf ? '' : ' (with the job file it also knows the labels)'}`); } process.exit(0);
}
if (!jobFile) { console.error('usage: node scripts/look.mjs job.json [video.mp4] [out folder] [--step 0.2] [--json]'); process.exit(2); }
const job = JSON.parse(fs.readFileSync(jobFile, 'utf8')), dur = job.project.duration, i = argv.indexOf('--step'), step = i >= 0 ? Number(argv[i + 1]) : dur > 180 ? 0.4 : 0.2, found = [];

// ---- scenes and transitions ----
const clips = job.project.tracks.filter((t) => t.type === 'video').flatMap((t) => t.clips).sort((a, b) => a.startTime - b.startTime);
const kindAt = (c) => { const a = job.assets?.[c.assetId], s = a?.spec, map = s?.scene === 'map' || a?.kind === 'procedural-geo'; return { id: c.id, moving: map || a?.kind === 'procedural-3d' || !!a?.blender || a?.kind === 'video', near: a?.kind === 'procedural-geo' ? !!s?.basemap?.source : map && s?.source !== false && (s?.ride || (s?.camera ?? []).some((k) => (k.zoom ?? 0) + (k.closer ?? 0) > 11)), clip: c, asset: a }; };
const all = clips.map(kindAt), sceneAt = (t) => all.filter((s) => t >= s.clip.startTime - 1e-6 && t < s.clip.startTime + s.clip.duration).at(-1);
const skip = (t) => clips.some((c, n) => n && t > c.startTime - 0.12 && t < c.startTime + (c.trans && c.trans.type !== 'none' ? c.trans.dur ?? 0.6 : 0) + 0.12);

// ---- what is where, from the renderer ----
let portrait = true, frames = [], size = null, stepNow = step;
{ const fi = argv.indexOf('--frames'); let n = null; if (fi >= 0) try { n = JSON.parse(fs.readFileSync(argv[fi + 1], 'utf8')); } catch { /* looked at anew */ }
  if (n?.frames?.length && i < 0 && n.key === pictureKey(job, root)) { frames = n.frames; size = { width: n.width, height: n.height }; stepNow = n.step; }   // looked at before the render, nothing changed since
  else { const J = await openJob(job, { scale: 0.25 }); size = J.info; try { const times = Array.from({ length: Math.floor((dur - 0.02) / step) + 1 }, (_, k) => +(k * step).toFixed(3)); let said = Date.now(); for (let k = 0; k < times.length; k += 20) { frames.push(...(await J.page.evaluate((t) => window.venoxal.look(t), times.slice(k, k + 20)))); if (!json && Date.now() - said > 10000) { said = Date.now(); console.log(`${Math.round((k / times.length) * (video ? 80 : 100))}%`); } } } finally { await J.close(); } }
  portrait = size.height > size.width; }
found.push(...placementProblems(frames, { step: stepNow, portrait, skip }));
{ const guided = Object.values(job.assets ?? {}).some((a) => a.spec?.guide), inSpec = new Map(), said = (t) => { const s = sceneAt(t)?.asset?.spec; if (!s) return ''; if (!inSpec.has(s)) inSpec.set(s, JSON.stringify(s).toLowerCase()); return inSpec.get(s); };
  found.push(...readingProblems(frames, { step: stepNow, level: guided ? 'bad' : 'note', skip, end: frames.at(-1)?.t }).filter((p) => { const s = sceneAt(p.t)?.asset?.spec; return s?.scene !== 'map' || said(p.t).includes((/^"([^"]*?)(\.\.\.)?"/.exec(p.text)?.[1] ?? '').toLowerCase()); })); }

// ---- spoken places ----
{ const words = job.project.tracks.filter((t) => t.type === 'text').flatMap((t) => t.clips).filter((c) => c.textStyle?.words?.length).flatMap((c) => c.textStyle.words.map((w) => ({ text: w.text, t: w.start }))).sort((a, b) => a.t - b.t);
  if (words.length) {
    const { resolvePlace } = await (await import('tsx/esm/api')).tsImport('../src/engine/scenes/places.ts', import.meta.url), memo = new Map();
    const known = (n) => { if (!memo.has(n)) { let p = null; if (n.length > 3 || n === n.toUpperCase()) try { const q = resolvePlace(n); p = q.kind === 'city' && (q.pop ?? 0) < 300000 ? null : { name: q.name, main: q.kind === 'country' || q.kind === 'region' }; } catch { /* no place */ } memo.set(n, p); } return memo.get(n); };
    found.push(...unseenPlaces(words, frames, known, (names, t) => { const s = sceneAt(t + 0.5)?.asset?.spec, x = s ? JSON.stringify([s.highlights, s.pins, s.labels, s.elements, s.items]).toLowerCase() : ''; return names.some((n) => x.includes(`"${n}`)); })); }
}
// ---- models whose front is only guessed ----
{ const lib = new Library(path.join(root, 'library')); for (const s of all) { const ids = new Set(); JSON.stringify(s.asset ?? {}, (k, v) => { if (k === 'library' && typeof v === 'string') ids.add(v); return v; }); if (s.asset?.blender?.spec && fs.existsSync(s.asset.blender.spec)) JSON.stringify(JSON.parse(fs.readFileSync(s.asset.blender.spec, 'utf8')), (k, v) => { if (k === 'library' && typeof v === 'string') ids.add(v); return v; });
  for (const id of ids) { const it = lib.get(id); if (it?.type === 'model3d' && (!it.pose || (it.pose.sure ?? 1) < 0.3)) found.push({ kind: 'model direction', t: s.clip.startTime + s.clip.duration / 2, until: s.clip.startTime + s.clip.duration, text: `the front of "${it.title}" is only a guess: see if it moves backwards (node scripts/model-check.mjs ${id})`, level: 'note' }); } } }

// ---- the finished pictures ----
let fps = 30; if (video) {
  const [a, b] = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=avg_frame_rate', '-of', 'csv=p=0', video], { encoding: 'utf8' }).stdout.trim().split('/').map(Number); fps = a / (b || 1) || 30;
  const caps = frames.flatMap((f) => f.texts.filter((x) => x.caption)), band = caps.length ? [Math.min(...caps.map((c) => c.y)) - 0.02, Math.max(...caps.map((c) => c.y + c.h)) + 0.02] : null, w = 96, h = Math.round((w * size.height) / size.width / 2) * 2, m = new PictureMeter(w, h, fps, band);
  await readFrames(video, { fps, width: w, height: h }, (f) => m.add(f)); found.push(...m.problems(sceneAt));
  const frameAt = (t) => frames[Math.min(frames.length - 1, Math.round(t / stepNow))], close = (t) => sceneAt(t)?.near || (frameAt(t)?.ground?.zoom ?? 0) > CLOSE;
  if (frames.some((f) => f.ground?.sea?.length)) { const w2 = 90, h2 = Math.round((w2 * size.height) / size.width / 2) * 2, notes = []; await readFrames(video, { fps: 1 / stepNow, width: w2, height: h2 }, (f, n) => { const t = n * stepNow, at = frames[n]; if (!at?.ground?.sea?.length || skip(t)) return; notes.push({ t, ...dirtySea(f, w2, h2, at.ground.sea, [...at.texts, ...at.models, ...(at.flags ?? []), ...(at.stickers ?? [])]) }); }); found.push(...seaProblems(notes, stepNow)); }
  if (all.some((s) => s.near) || frames.some((f) => (f.ground?.zoom ?? 0) > CLOSE)) {
    const W = 540, H = Math.round((W * size.height) / size.width / 2) * 2, g = new Uint8Array(W * H), blur = []; await readFrames(video, { fps: 4, width: W, height: H }, (f, n) => { const t = n / 4 + 0.125; if (!close(t) || skip(t)) return; for (let k = 0, j = 0; k < g.length; k++, j += 3) g[k] = (f[j] * 77 + f[j + 1] * 150 + f[j + 2] * 29) >> 8; const at = frames[Math.min(frames.length - 1, Math.round(t / stepNow))], s = sharpness(g, W, H, [...at.texts, ...at.models]); if (s !== null && s < 0.296) blur.push(t); });
    let run = []; for (const t of [...blur, Infinity]) { if (run.length && t - run.at(-1) > 0.35) { if (run.length > 1) found.push({ kind: 'blurry', t: run[0], until: run.at(-1), text: `the satellite picture is blurred for ${(run.at(-1) - run[0] + 0.25).toFixed(1)} s (go less close, or allow sharper sources)`, level: 'bad' }); run = []; } run.push(t); }
  }
}

// ---- report: list + small pictures of only the problem frames ----
const order = { bad: 0, note: 1 }; found.sort((a, b) => order[a.level] - order[b.level] || a.t - b.t); fs.mkdirSync(outDir, { recursive: true });
const clock = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`, line = (p) => `${p.level === 'bad' ? '✖' : '⚠'} ${clock(p.t)}${p.until - p.t > 0.3 ? `-${clock(p.until)}` : ''}  ${p.text}`;
fs.writeFileSync(path.join(outDir, 'look.json'), JSON.stringify({ problems: found.map((p) => ({ ...p, t: +p.t.toFixed(2), until: +p.until.toFixed(2) })) }, null, 1)); fs.writeFileSync(path.join(outDir, 'look.txt'), found.map(line).join('\n') + '\n');
const sheet = path.join(outDir, 'problems.jpg'); fs.rmSync(sheet, { force: true });
if (video && found.length) {
  const tiles = found.slice(0, 24), W = portrait ? 216 : 384, H = Math.round((W * size.height) / size.width / 2) * 2, font = path.join(root, 'node_modules/@fontsource/noto-sans/files/noto-sans-latin-700-normal.woff'), parts = [], files = []; void font;
  tiles.forEach((p, n) => {
    const t = Math.min(dur - 0.1, Math.max(0, p.until - p.t > 0.3 ? (p.t + p.until) / 2 : p.t)), f = path.join(outDir, `.p${n}.png`), b = p.box, red = p.level === 'bad' ? 'red' : 'yellow';
    const rect = b ? `,drawbox=x=${Math.max(0, Math.round(b.x * W) - 3)}:y=${Math.max(0, Math.round(b.y * H) - 3)}:w=${Math.round(b.w * W) + 6}:h=${Math.round(b.h * H) + 6}:color=${red}:t=2` : '';
    spawnSync('ffmpeg', ['-y', '-v', 'error', '-ss', t.toFixed(3), '-i', video, '-frames:v', '1', '-vf', `scale=${W}:${H}${rect},pad=${W + 6}:${H + 30}:3:27:black,drawtext=text='${n + 1}  ${clock(t).replace(':', '\\:')}  ${p.kind}':x=5:y=6:fontsize=14:fontcolor=white`, f]); if (fs.existsSync(f)) { files.push(f); parts.push('-i', f); }
  });
  if (files.length) { const cols = Math.min(portrait ? 6 : 4, files.length), lay = files.map((_, n) => `${(n % cols) * (W + 6)}_${Math.floor(n / cols) * (H + 30)}`).join('|'); if (files.length === 1) spawnSync('ffmpeg', ['-y', '-v', 'error', '-i', files[0], sheet]); else spawnSync('ffmpeg', ['-y', '-v', 'error', ...parts, '-filter_complex', `xstack=inputs=${files.length}:layout=${lay}:fill=black`, '-frames:v', '1', '-q:v', '3', sheet]); files.forEach((f) => fs.rmSync(f)); }
}
const bad = found.filter((p) => p.level === 'bad').length;
if (json) console.log(JSON.stringify({ ok: !bad, problems: found, sheet: fs.existsSync(sheet) ? sheet : null }));
else { found.slice(0, 30).forEach((p) => console.log(line(p))); if (found.length > 30) console.log(`... ${found.length - 30} more in look.txt`); console.log(found.length ? `LOOK: ${bad} to fix, ${found.length - bad} to look at${fs.existsSync(sheet) ? `, pictures: ${sheet}` : ''}` : 'LOOK: nothing found'); }
process.exit(bad ? 1 : 0);
