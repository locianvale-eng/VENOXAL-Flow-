#!/usr/bin/env node
// Headless frame-by-frame render. Several hidden browsers draw different parts of the video at the same time.
//   node scripts/render.mjs job.json out.mp4 [--fps N] [--max-seconds N] [--scale 0.5] [--best]
//        [--best]                     smallest loss: slow encoder, and map grounds drawn with every dot (default 3 of 4 without a graphics card)
//        [--draft]                    quick look: half size, 15 fps (about 8x less work)
//        [--workers N]                browsers drawing at once (default: from cores and free memory)
//        [--blur [N]]                 motion blur on fast camera moves (N = max sub-frames, default 8)
//        [--cache]                    keep every finished part in out.cache/ and redraw only parts whose content changed
//        [--audio-only]               keep the pictures of the finished out.mp4 and mix only the sound again (seconds, not minutes)
//        [--captions-only]            draw only the texts again over the pictures in out.cache/ (made by --cache, as make.mjs does)
//        [--no-resume]                ignore finished parts of an interrupted run
// A run that was stopped goes on where it was: finished parts stay in out.parts/ (or out.cache/) until the video is complete.
import './lib/brief.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { diskFree, LIMIT, why } from './lib/stall.mjs';
import { emptyEnds, openJob, steadyRange } from './lib/renderer.mjs';
import { collectAudio } from './lib/audio.mjs';
import { startMixdown } from './lib/mixdown.mjs';
import { onlyTexts, planParts, shareParts, segmentHash, segmentRanges, withoutTexts, workerCount } from './lib/segcache.mjs';

const argv = process.argv.slice(2), has = (n) => argv.includes('--' + n);
const flagWithValue = new Set(['fps', 'max-seconds', 'scale', 'segment-seconds', 'workers']);
const pos = argv.filter((a, i) => !a.startsWith('--') && !(argv[i - 1]?.startsWith('--') && (flagWithValue.has(argv[i - 1].slice(2)) || (argv[i - 1] === '--blur' && /^\d+$/.test(a)))));
const [jobFile, outFile] = pos;
const opt = (n) => { const i = argv.indexOf('--' + n); return i >= 0 ? Number(argv[i + 1]) : undefined; };
if (!jobFile || !outFile) { console.error('usage: node scripts/render.mjs job.json out.mp4 [--draft] [--best] [--cache] [--audio-only] [--captions-only] [--workers N] [--fps N] [--max-seconds N] [--scale 0.5] [--blur [N]] [--no-resume]'); process.exit(2); }
const blurIdx = argv.indexOf('--blur');
const blur = blurIdx >= 0 ? (/^\d+$/.test(argv[blurIdx + 1] ?? '') ? Number(argv[blurIdx + 1]) : 8) : 0;
for (const x of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(x, () => process.exit(130));   // the browser library would only close its browser and leave this running
const started = Date.now(), secs = (ms) => { const s = Math.round(ms / 1000); return s < 90 ? `${s}s` : `${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}s`; };

const JOB = JSON.parse(fs.readFileSync(jobFile, 'utf8')), scale = opt('scale') ?? (has('draft') ? 0.5 : 1);
{ const { resolveBlenderAssets } = await import('./lib/blenderjobs.mjs'), { expected } = await import('./lib/pace.mjs'), t = expected(JOB); if (t.scenes.length) console.log([t.text, t.quicker].filter(Boolean).join('\n')); if (await resolveBlenderAssets(JOB)) console.log('blender: using the full renders (drafts replaced)'); }
// which pictures a finished video holds: written into the file, so that --audio-only never puts new sound under old pictures unseen
const pictureTag = () => `venoxal-picture ${segmentHash(JOB, 0, JOB.project.duration, { anyBuild: true })}`, seconds = (f) => Number(spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' }).stdout);
const loopOf = (p, full) => { const lp = p.loop ?? has('loop'); return lp ? Math.min(typeof lp === 'number' ? lp : lp === true ? 0.4 : (lp.xfade ?? 0.4), full / 4) : 0; };
const SOUND = (duration) => ['-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-t', String(duration)];
const tag = pictureTag();
if (has('audio-only')) {
  if (!fs.existsSync(outFile)) { console.error(`--audio-only needs the finished video ${outFile}: render it once without this option.`); process.exit(1); }
  const have = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format_tags=comment', '-of', 'csv=p=0', outFile], { encoding: 'utf8' }).stdout.trim(), length = seconds(outFile), want = JOB.project.duration - loopOf(JOB.project, JOB.project.duration);
  if (Math.abs(length - want) > 0.1) { console.error(`--audio-only: ${outFile} is ${length.toFixed(2)} s long, the job ${want.toFixed(2)} s. The scenes have changed: render without this option.`); process.exit(1); }
  if (have.startsWith('venoxal-picture') && have !== tag) { console.error(`--audio-only: the scenes or captions of the job have changed since ${outFile} was made. Render without this option${has('force') ? '' : ' (or add --force to keep the old pictures)'}.`); if (!has('force')) process.exit(1); }
  const dir = `${outFile.replace(/\.mp4$/i, '')}.sound`, tmp = `${outFile}.tmp.mp4`; let file; try { file = await startMixdown({ entries: collectAudio(JOB), duration: JOB.project.duration, loop: loopOf(JOB.project, JOB.project.duration) }, dir); } catch (e) { console.error(`the sound could not be mixed: ${e.message}`); process.exit(1); }
  const code = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', outFile, ...(file ? ['-i', file, '-map', '0:v', '-map', '1:a', ...SOUND(length)] : ['-map', '0:v']), '-c:v', 'copy', '-map_metadata', '0', '-movflags', '+faststart', tmp], { stdio: 'inherit' }).status;
  if (code === 0) fs.renameSync(tmp, outFile); else fs.rmSync(tmp, { force: true }); fs.rmSync(dir, { recursive: true, force: true });
  console.log(code === 0 ? `done: ${outFile} (new sound, same pictures, ${secs(Date.now() - started)})` : 'ffmpeg failed'); process.exit(code || 0);
}
let r;
try { r = await openJob(JOB, { scale, fine: has('best') ? 1 : 0.75 }); } catch (e) { console.error(e.message); process.exit(1); }
const { info, job } = r;
{ const empty = await emptyEnds(r); if (empty.length) { console.error(empty.join('\n')); await r.close(); process.exit(1); } }
const fps = opt('fps') ?? (has('draft') ? 15 : info.fps);
const fullDur = Math.min(info.duration, opt('max-seconds') ?? Infinity);
// seamless loop: project.loop (true | seconds | {xfade}) or --loop: the last L s crossfade into the first L s, output is fullDur - L long
const L = loopOf(job.project, fullDur);
const duration = fullDur - L, total = Math.round(duration * fps);

// parts: scene by scene (long scenes are cut), so that a changed scene is the only thing drawn again
const useCache = has('cache') || has('captions-only'), base = outFile.replace(/\.mp4$/i, ''), dir = base + (useCache ? '.cache' : '.parts');
if (has('no-resume')) fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
const look = { fps, blur, scale, w: info.width, h: info.height, loop: L, best: has('best'), ...(r.fine < 1 ? { fine: r.fine } : {}) };
// with the cache the parts hold the pictures without texts; captions are drawn over them at the end, so changing a caption draws no scene again
const layers = useCache && job.project.tracks.some((t) => t.type === 'text' && t.visible !== false && t.clips.length), pics = layers ? withoutTexts(job) : job; if (layers) look.layer = 'picture';
const browsers = opt('workers') || workerCount(os.cpus().length, os.freemem(), info.width * info.height), plan = planParts(segmentRanges(job, duration), fps, total, opt('segment-seconds') || 5);
const parts = (opt('segment-seconds') || useCache ? plan : shareParts(plan, browsers, fps)).map(([from, to], k) => {
  const a = from / fps, b = to / fps, h = segmentHash(pics, a, b, L && a < L ? { ...look, tail: segmentHash(pics, fullDur - L, fullDur, look) } : look);
  return { k, from, to, file: path.join(dir, `${h}_${from}-${to}.mp4`) };
});
const todo = parts.filter((p) => !(fs.existsSync(p.file) && fs.statSync(p.file).size > 1000));
const workers = Math.min(browsers, Math.max(1, todo.length));
console.log(`rendering ${total} frames${L ? ` (seamless loop, ${L}s crossfade)` : ''} ${info.width}x${info.height} @ ${fps}fps -> ${outFile}${blur ? ` (motion blur ≤${blur} samples)` : ''}, ${workers} at once${r.gpu ? ' on the graphics card' : ''}${todo.length < parts.length ? `, ${parts.length - todo.length} of ${parts.length} parts already done` : ''}`);
const sound = startMixdown({ entries: collectAudio(job), duration: fullDur, loop: L }, dir).then((file) => ({ file }), (error) => ({ error }));

// H.264 High, yuv420p, CRF 18, veryfast (--best = slow preset), GOP 2 s; audio AAC 192k 48 kHz; +faststart
const VIDEO = (final) => ['-c:v', 'libx264', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-preset', has('best') ? 'slow' : has('draft') ? 'ultrafast' : 'veryfast', '-crf', has('draft') ? '24' : layers && !final ? '14' : '18', '-g', String(Math.round(fps * 2))];
let drawn = 0, blurred = 0, repeated = 0, lastSaid = Date.now();
const toDraw = todo.reduce((n, p) => n + p.to - p.from, 0), drawStart = Date.now();

async function renderPart(w, p) {
  const tmp = p.file + '.tmp.mp4', before = drawn;
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${info.width}x${info.height}`, '-framerate', String(fps), '-i', '-', ...VIDEO(false), tmp], { stdio: ['pipe', 'inherit', 'inherit'] });
  let dead = false; const done = new Promise((res) => ff.on('close', (c) => { dead = true; res(c); })); ff.stdin.on('error', () => { dead = true; });
  let last = [], stuck = null, moved = Date.now(); const calm = LIMIT() * 1000, stall = new Promise((_, no) => { stuck = setInterval(() => { if (Date.now() - moved > calm) no(new Error(`no new picture for ${Math.round(calm / 60000)} min: ${why({ disk: diskFree(dir) }).replace(/^it computes, but.*/, 'the browser does not answer')}`)); }, Math.min(5000, calm / 4)); }); stall.catch(() => {});
  const write = (chunk) => new Promise((res, rej) => (dead ? rej(new Error('ffmpeg stopped')) : ff.stdin.write(chunk, (e) => (e ? rej(e) : res()))));
  try {
    const o = await Promise.race([stall, w.range(p.from, p.to, { fps, blur, loop: L, fullDuration: fullDur, ...(layers ? { layer: 'picture' } : {}) }, async (chunks) => {
      if (chunks.length) last = chunks;
      for (const c of last) await write(c);
      drawn++; moved = Date.now();
      if (Date.now() - lastSaid > 10000) { lastSaid = Date.now(); const left = ((Date.now() - drawStart) / drawn) * (toDraw - drawn); console.log(`${Math.round((drawn / toDraw) * 100)}% (${drawn}/${toDraw} frames), about ${secs(left)} left`); }
    })]);
    ff.stdin.end();
    if ((await done) !== 0) throw new Error('ffmpeg could not write the part');
    fs.renameSync(tmp, p.file); blurred += o.blurred; repeated += o.repeated;
  } catch (e) { drawn = before; ff.kill('SIGKILL'); await done; fs.rmSync(tmp, { force: true }); throw e; } finally { clearInterval(stuck); }
}

// each browser takes the next part; a part that fails gets one more try in a new browser
let failure = null; const queue = [...todo];
void sound.then((s) => { failure ??= s.error ?? null; });   // no sound: stop now, not after an hour of drawing
await Promise.all(Array.from({ length: todo.length ? workers : 0 }, async (_, n) => {
  let w = null;
  while (queue.length && !failure) {
    const p = queue.shift();
    for (let attempt = 0; ; attempt++) {
      try { w ??= await r.worker(n > 0 || attempt > 0); await renderPart(w, p); break; } catch (e) {
        await w?.close(); w = null;
        if (attempt) { failure ??= e; break; }
        console.warn(`part ${p.k + 1} (${(p.from / fps).toFixed(1)}s) stopped: ${String(e.message).split('\n')[0]}. Trying once more.`);
      }
    }
  }
  await w?.close();
}));
await r.close();
const snd = await sound; if (snd.error) failure ??= snd.error;
if (failure) { console.error(`render failed: ${failure.message}\nFinished parts are kept; run the same command again to go on.`); process.exit(1); }

const list = path.join(dir, 'list.txt');
fs.writeFileSync(list, parts.map((p) => `file '${path.resolve(p.file).replace(/'/g, "'\\''")}'`).join('\n'));
const code = layers ? await drawTexts() : spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, ...(snd.file ? ['-i', snd.file, '-map', '0:v', '-map', '1:a', ...SOUND(duration)] : []), '-c:v', 'copy', '-metadata', `comment=${tag}`, '-movflags', '+faststart', outFile], { stdio: 'inherit' }).status;
/** texts over the finished pictures: one browser draws only the text layer (a new one goes on when it stops), ffmpeg lays it on top */
async function drawTexts() {
  const t0 = Date.now(), t = await openJob(onlyTexts(JOB), { scale }), tmp = `${outFile}.tmp.mp4`;
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${info.width}x${info.height}`, '-framerate', String(fps), '-i', '-', ...(snd.file ? ['-i', snd.file] : []),
    '-filter_complex', `[0:v]fps=${fps},setpts=N/${fps}/TB[a];[1:v]setpts=N/${fps}/TB[b];[a][b]overlay=format=auto:eof_action=pass[v]`, '-map', '[v]', ...(snd.file ? ['-map', '2:a', ...SOUND(duration)] : []), '-frames:v', String(total), ...VIDEO(true), '-metadata', `comment=${tag}`, '-movflags', '+faststart', tmp], { stdio: ['pipe', 'inherit', 'inherit'] });
  let dead = false, last = [], said = Date.now(); const done = new Promise((res) => ff.on('close', (c) => { dead = true; res(c); })); ff.stdin.on('error', () => { dead = true; });
  const write = (c) => new Promise((res, rej) => (dead ? rej(new Error('ffmpeg stopped')) : ff.stdin.write(c, (e) => (e ? rej(e) : res()))));
  const put = async (chunks, n) => { if (chunks.length) last = chunks; for (const c of last) await write(c); if (Date.now() - said > 10000) { said = Date.now(); console.log(`texts ${Math.round(((n + 1) / total) * 100)}%, about ${secs(((Date.now() - t0) / (n + 1)) * (total - n - 1))} left`); } };
  try { await steadyRange({ open: (fresh) => t.worker(fresh), total, options: { fps, blur: 0, loop: 0, fullDuration: fullDur, layer: 'text' }, write: put, stopped: () => dead, log: (m) => console.warn(`texts: ${m}`) }); } catch (e) { console.error(`texts: ${e.message}`); ff.kill('SIGKILL'); }
  if (!dead) ff.stdin.end(); const c = await done; await t.close(); if (c === 0) { fs.renameSync(tmp, outFile); console.log(`texts drawn over the pictures in ${secs(Date.now() - t0)}`); } else fs.rmSync(tmp, { force: true }); return c ?? 1;
}
if (code === 0) {
  if (!useCache) fs.rmSync(dir, { recursive: true, force: true });
  else { const used = new Set(parts.map((p) => path.basename(p.file))); for (const f of fs.readdirSync(dir)) if (f.endsWith('.mp4') && !used.has(f)) fs.rmSync(path.join(dir, f)); }   // drop stale parts
}
if (useCache) console.log(`scene cache: ${todo.length} parts drawn, ${parts.length - todo.length} reused`);
if (blur) console.log(`motion blur applied on ${blurred}/${total} frames`);
console.log(code === 0 ? `done: ${outFile} (${secs(duration * 1000)} of video in ${secs(Date.now() - started)}${repeated ? `, ${repeated} frames were unchanged` : ''})` : 'ffmpeg failed');
process.exit(code || (r.pageErrors.length ? 3 : 0));
