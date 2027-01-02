#!/usr/bin/env node
// C4: one command from a story to an upload-ready folder.
//   node scripts/make.mjs story.json out/ [--background] [--best] [--no-cache] [--thumb-at 12.4] [--thumb-title "TEXT"] [--sheet-only] [--audio-only] [--drive] [--verbose] [--json]
// --drive: also out/video-drive.mp4, a copy under 7 MB to look at on the phone. The full video.mp4 stays the one for YouTube.
// --audio-only: the pictures of out/video.mp4 stay, only the sound is mixed again (after a change of music, voice volume or effects).
// Steps: music (packs.mjs music) -> story (Blender scenes as drafts + background render) -> robot check (robot.mjs) -> empty check (empty.mjs) -> preview sheet (sheet-small.jpg = the one for Claude) -> sound and captions repaired -> render (scene cache)
//        -> inspect --strict, qa, look (every frame, look.mjs), credits, pack, thumbnail at the same time. Only a failed story, preview or render stops it (nothing to go on with);
// every later step always runs, and one summary at the end lists what needs fixing. Prints a short line per step; the full
// output of each step is in out/logs/. --verbose prints everything, --json prints the summary as JSON.
// Safe to run again after an interruption: finished scenes, Blender frames and voices are cached.
// --background returns at once; `node scripts/status.mjs` shows percent and time left, out/logs/make.log the summary.
import './lib/brief.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { noteRun, readRun } from './lib/runs.mjs';
import { readStory } from './lib/storyfile.mjs';
import { thumbPlan } from './lib/pack.mjs';
import { toLook } from './lib/brief.mjs';
import { logLine } from './lib/videolog.mjs';
import { expected } from './lib/pace.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '..');
const argv = process.argv.slice(2), VAL = new Set(['--thumb-at', '--thumb-title']);
const pos = argv.filter((a, i) => !a.startsWith('--') && !VAL.has(argv[i - 1]));
const flag = (n) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : undefined; };
const [storyFile, outDir] = pos;
if (!storyFile || !outDir) { console.error('usage: make.mjs story.json out/ [--best] [--no-cache] [--thumb-at S] [--thumb-title "TEXT"] [--sheet-only] [--drive] [--background]'); process.exit(2); }
fs.mkdirSync(path.join(outDir, 'logs'), { recursive: true });
{ const r = readRun(outDir); if (r?.running && r.pid !== process.pid) { console.error(`This video is already being made (${r.step ?? 'starting'}${r.percent != null ? `, ${r.percent}%` : ''}). See: node scripts/status.mjs`); process.exit(3); } }
const story = readStory(storyFile);
const P = (f) => path.resolve(outDir, f);
if (argv.includes('--background')) {
  const log = P('logs/make.log'), fd = fs.openSync(log, 'w'), c = spawn(process.execPath, [fileURLToPath(import.meta.url), ...argv.filter((a) => a !== '--background')], { detached: true, stdio: ['ignore', fd, fd] });
  noteRun(outDir, { pid: c.pid, title: story.title, start: Date.now(), step: 'starting' }); c.unref();
  console.log(`started in the background. Look with: node scripts/status.mjs   (summary at the end: ${log})`); process.exit(0);
}
const out = { job: P('job.json'), sheet: P('sheet.png'), small: P('sheet-small.jpg'), video: P('video.mp4'), inspect: P('inspect'), credits: P('credits.txt'), upload: P('upload.txt'), drive: P('video-drive.mp4'), thumb: P('thumbnail.png'), risky: P('risky.jpg') };
const times = [];
const t00 = Date.now();

const verbose = argv.includes('--verbose'), asJson = argv.includes('--json'), say = (t) => { if (verbose && !asJson) console.log(t); }, fixed = [];   // short by default: the summary says it all
const LOGS = P('logs'); fs.mkdirSync(LOGS, { recursive: true });
const problems = [], notes = [], failed = [], run = { pid: process.pid, title: typeof story.title === 'string' ? story.title : undefined, start: Date.now() }, note = (x) => { Object.assign(run, x); noteRun(outDir, run); };
process.on('exit', (code) => { if (code !== 130) note({ end: Date.now(), code }); });
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => { children.forEach((c) => c.kill()); process.exit(130); });
const children = new Set();

/** Runs a script, keeps its full output in out/logs/<step>.log and shows its live progress lines ("progress: ..."). */
function step(name, script, args, { fatal = false, show } = {}) {
  const t0 = Date.now(), log = path.join(LOGS, `${name.replace(/\W+/g, '-')}.log`);
  return new Promise((done) => {
    const fd = fs.createWriteStream(log), c = spawn(process.execPath, [path.join(here, script), ...args], { cwd: root }); children.add(c); note({ step: name, percent: null, stepStart: t0, detail: undefined });
    let txt = '', line = '', shown = t0, noted = 0, loud = 0;
    const on = (b) => { const t = b.toString(); fd.write(t); txt += t; if (verbose && !asJson) { process.stdout.write(t); return; }
      if (!asJson) for (const m of t.matchAll(/STUCK: .*/g)) console.log(`   ${name}: ${m[0]}`);
      line = (line + t).slice(-400); const pc = [...line.matchAll(/(\d+(?:\.\d+)?)\s?%/g)].at(-1)?.[1]; if (pc && Date.now() - noted > 3000) { noted = Date.now(); note({ percent: +pc, detail: t.trim().split('\n').at(-1).slice(0, 160) }); }
      if (pc && !asJson && Date.now() - shown > 60000 && loud < 4) { loud++; shown = Date.now(); console.log(`   ${name}: ${pc}%  (${((Date.now() - t0) / 1000).toFixed(0)} s)`); } };
    c.stdout.on('data', on); c.stderr.on('data', on);
    c.on('close', (code) => {
      children.delete(c); fd.end(); const s = (Date.now() - t0) / 1000; times.push([name, s]);
      say(`${code === 0 ? '✓' : '✗'} ${name.padEnd(14)} ${s.toFixed(0).padStart(4)} s${show && code === 0 && show(txt) ? '  ' + show(txt) : ''}`);
      fixed.push(...txt.split('\n').filter((l) => l.startsWith('fixed: ')).map((l) => l.slice(7)));
      if (code !== 0) {
        failed.push(name); const tail = txt.trim().split('\n').slice(-(fatal ? 10 : 6)).join('\n');
        if (fatal) { if (asJson) console.log(JSON.stringify({ ok: false, stoppedAt: name, error: tail, log })); else console.error(`\nSTOPPED at "${name}". Change this and run the same command again:\n${tail}\nfull log: ${log}`); process.exit(1); }
      }
      done({ code, txt, log });
    });
  });
}
const bullets = (txt, head) => { const m = new RegExp(`${head}[^\\n]*\\n((?:\\s+[-•✖⚠✗].*\\n?)+)`).exec(txt); return m ? m[1].trim().split('\n').map((l) => l.replace(/^\s*[-•✖⚠✗]+\s*/, '').trim()).filter(Boolean) : []; };
const marked = (txt, mark) => txt.split('\n').filter((l) => l.trim().startsWith(mark)).map((l) => l.trim().slice(1).trim());

// real sounds come with the app (library/starter); music that is missing is fetched from its source, never left out in silence
if (story.music !== false && !argv.includes('--offline')) { const m = await step('music', 'packs.mjs', ['music', path.resolve(storyFile)], { show: (t) => /^music: (.*)/m.exec(t)?.[1] }); if (m.code) problems.push(m.txt.trim().split('\n').at(-1)); }
const st0 = await step('story', 'story.mjs', [path.resolve(storyFile), out.job, '--draft'], { fatal: true, show: (t) => /wrote [^:]+: (.*)/.exec(t)?.[1] });
st0.txt.split('\n').filter((l) => /^([✖·] )?guide[:,]/.test(l)).forEach((l) => { say(`   ${l}`); if (l.startsWith('✖')) notes.push(l.slice(2)); });
st0.txt.split('\n').filter((l) => /is shown instead|shot\.city: few houses/.test(l.trim())).forEach((l) => notes.push(l.trim()));
const job = JSON.parse(fs.readFileSync(out.job, 'utf8'));
const dur = job.project?.duration ?? 0;
const soundOnly = argv.includes('--audio-only');
// said before anything long begins
const time = expected(job); if (!soundOnly && !asJson && !argv.includes('--sheet-only')) console.log([time.text, time.quicker].filter(Boolean).join('\n'));
// scenes that will look mechanical are named now, when changing them costs nothing
if (!soundOnly && story.robotCheck !== false) { let rb = await step('robot check', 'robot.mjs', [out.job], { show: (t) => /^robot check: (.*)/m.exec(t)?.[1] }); 
  // too fast, too stiff, all at once: natural camera for exactly these scenes, then the check runs again
  const stiff = rb.code ? [] : [...rb.txt.matchAll(/^✖ scene (\d+) .*\n((?: {4}.*\n?)+)/gm)].filter((m) => /fix: .*"natural": true/.test(m[2])).map((m) => m[1]).filter((n) => story.scenes?.[n - 1]?.natural === undefined && story.natural === undefined);
  if (stiff.length) { const keep = fs.readFileSync(out.job), before = rb.txt, count = (t) => (t.match(/^ {4}\s*[\d.]+ s /gm) ?? []).length; await step('camera', 'story.mjs', [path.resolve(storyFile), out.job, '--draft', '--natural', stiff.join(',')]); rb = await step('robot check', 'robot.mjs', [out.job]); if (rb.code || count(rb.txt) >= count(before)) { fs.writeFileSync(out.job, keep); rb.txt = before; } else fixed.push(`camera of scene ${stiff.join(', ')} made natural`); }
  if (!rb.code) { const said = rb.txt.slice(rb.txt.indexOf('robot check:')).trim().split('\n').slice(1); said.forEach((l) => say(`   ${l}`)); marked(rb.txt, '✖').forEach((l) => notes.push(`looks mechanical: ${l.replace(/:$/, '')}`)); } }
// places where only the map and the caption are to be seen, or nothing new comes: said first, because they cost the most viewers
if (!soundOnly && story.emptyCheck !== false) { const em = await step('empty check', 'empty.mjs', [out.job], { show: (t) => /^empty check: (.*)/m.exec(t)?.[1] }); const said = em.code ? [] : em.txt.trim().split('\n').slice(1); said.forEach((l) => say(`   ${l}`)); notes.unshift(...said.flatMap((l, i) => (l.startsWith('✖') ? [`empty picture, ${l.slice(2)}; ${said[i + 1]?.trim() ?? ''}`] : []))); }
if (!soundOnly && story.holdCheck !== false) { const h = await step('hold check', 'holds.mjs', [out.job], { show: (t) => /^hold check: (.*)/m.exec(t)?.[1] }); marked(h.txt, '✖').forEach((l) => { say(`   ${l}`); notes.push(l); }); }
if (!soundOnly) await step('preview sheet', 'preview.mjs', [out.job, out.sheet, '--grid', '16', '--cols', '4', '--scale', '0.4', '--small', out.small], { fatal: true });
if (!soundOnly && story.viewer === true) { const v = await step('test viewer', 'viewer.mjs', [out.job], { show: (t) => /^viewer: (.*)/m.exec(t)?.[1] }); say(v.txt.trim().split('\n').slice(1).join('\n')); marked(v.txt, '✖').forEach((l) => notes.push(`viewer: ${l}`)); }
if (argv.includes('--sheet-only')) { toLook();
  console.log(asJson ? JSON.stringify({ ok: true, look: out.small, sheet: out.sheet, job: out.job, fixed: [...new Set(fixed)], notes }) : [`READY: ${(job.scenes ?? []).length} scenes, ${dur.toFixed(1)} s. Look at one picture: ${out.small}`, ...[...new Set(fixed)].slice(0, 5).map((x) => `  fixed by itself: ${x}`), ...notes.slice(0, 4).map((x) => `  ✗ ${x}`), `the full video: ${time.text}`, ...(time.quicker ? [time.quicker] : []), `Change: node scripts/patch.mjs ${storyFile} "scene 3 slower"     Video: node scripts/make.mjs ${storyFile} ${outDir}`].join('\n')); process.exit(0); }
if (story.soundCheck !== false && (job.audio ?? []).some((a) => a.role === 'voice')) { const sd = await step('sound', 'fixsound.mjs', [out.job, '--work', LOGS], { show: (t) => /^sound: (.*)/m.exec(t)?.[1] }); sd.txt.split('\n').filter((l) => /^  round/.test(l)).forEach((l) => { say(`  ${l}`); fixed.push(`sound, ${l.trim()}`); }); }
// captions that lie on something are moved now: finding it after the render would mean rendering again
const NOTES = path.join(LOGS, 'lookfix.json');
if (story.lookCheck !== false) { const fx = await step('captions', 'fixlook.mjs', [out.job, '--work', LOGS], { show: (t) => /^captions: (.*)/m.exec(t)?.[1] }); if (/moved|repaired|changed/.test(/^captions: (.*)/m.exec(fx.txt)?.[1] ?? '')) fixed.push(`captions, ${/^captions: (.*)/m.exec(fx.txt)[1]}`); const left = marked(fx.txt, '✖'); if (left.length) { say('   still to fix in the story (stop now, or fix it after the render):'); left.forEach((l) => say(`   ✗ ${l}`)); } }
await step('render', 'render.mjs', [out.job, out.video, ...(soundOnly ? ['--audio-only'] : []), ...(argv.includes('--no-cache') ? [] : ['--cache']), ...(argv.includes('--best') ? ['--best'] : [])], { fatal: true });
// from here on there is a video: always make everything that goes with it
// None of these needs the result of another, so they run at the same time; the summary keeps this order.
const th = story.thumb ?? {}, plan = thumbPlan(JSON.parse(fs.readFileSync(out.job, 'utf8')), story);
const at = Number(flag('thumb-at') ?? plan.at), title = flag('thumb-title') ?? plan.text;
const [ins, qa, lk, cr, pk, tb, rk] = await Promise.all([
  step('inspect', 'inspect.mjs', [out.video, out.inspect, '--strict', '--no-place', '--job', out.job], { show: (t) => /loudness: (-?[\d.]+ LUFS)/.exec(t)?.[1] }),
  step('qa', 'qa.mjs', [out.job, out.video, '--no-place']),   // what lies on what: look.mjs, five times a second
  step('look', 'look.mjs', [out.job, out.video, P('look'), '--frames', NOTES], { show: (t) => /LOOK: (.*?)(, pictures|$)/m.exec(t)?.[1] }),
  step('credits', 'credits.mjs', [out.job, '--out', out.credits]),
  step('pack', 'pack.mjs', [out.job, '--video', out.video, '--out', out.upload]),
  step('thumbnail', 'thumb.mjs', [out.job, '--at', String(at), out.thumb, ...(title ? ['--title', title] : []), ...(th.size ? ['--size', th.size] : [])]),
  soundOnly ? null : step('risky frames', 'look.mjs', [out.video, out.job, '--risky', out.risky, '--max', '12']),
]);
problems.push(...bullets(ins.txt, 'ERRORS \\(').map((m) => `video: ${m}`)); notes.push(...bullets(ins.txt, 'NOTES \\('));
problems.push(...marked(qa.txt, '✖').map((m) => `check: ${m}`)); notes.push(...marked(qa.txt, '⚠'));
if (qa.code && !marked(qa.txt, '✖').length) problems.push(`check failed, see ${qa.log}`);
problems.push(...marked(lk.txt, '✖').map((m) => `look: ${m}`)); notes.push(...marked(lk.txt, '⚠').map((m) => `look: ${m}`));
if (lk.code && !marked(lk.txt, '✖').length) notes.push(`the look check did not finish, see ${lk.log}`);
if (cr.code) problems.push(`credits: an asset has a licence that is not allowed, see ${cr.log}`);
else for (const [, w] of fs.readFileSync(out.credits, 'utf8').matchAll(/^WARNING: (.*)$/gm)) problems.push(`credits: ${w}`);
if (pk.code && !cr.code) problems.push(`upload text: see ${pk.log}`);
if (tb.code) problems.push(`thumbnail was not made, see ${tb.log}`);

if (argv.includes('--drive')) { const d = await step('drive copy', 'drive.mjs', [out.video, out.drive], { show: (t) => /\(([\d.]+ MB, [\dx]+)/.exec(t)?.[1] }); if (d.code) problems.push(`small copy for Drive: ${d.txt.trim().split('\n').at(-1)}`); }

await step('noted', 'holds.mjs', [out.job, '--note']);   // the next video is compared with this one
const minutes = (Date.now() - t00) / 60000, uniq = (a) => [...new Set(a)], files = Object.fromEntries(Object.entries({ video: out.video, ...(argv.includes('--drive') ? { 'drive copy': out.drive } : {}), sheet: out.small, 'risky frames': out.risky, upload: out.upload, thumbnail: out.thumb, credits: out.credits, 'problem frames': P('look/problems.jpg'), report: path.join(out.inspect, 'report.txt'), logs: LOGS }).filter(([, f]) => fs.existsSync(f)));
const summary = { ok: !problems.length, minutes: +minutes.toFixed(1), seconds: +dur.toFixed(1), fixed: uniq(fixed), problems: uniq(problems), notes: uniq(notes), steps: Object.fromEntries(times.map(([n, s]) => [n, Math.round(s)])), files };
if (!soundOnly) toLook(); try { summary.log = logLine({ file: path.join(root, 'library/video-log.tsv'), story, storyFile, seconds: dur, minutes, problems: summary.problems.length }); } catch (e) { summary.log = `not logged: ${e.message}`; }
if (asJson) console.log(JSON.stringify(summary));
else {   // at most 15 lines
  const some = (l, n, f) => [...l.slice(0, n).map(f), ...(l.length > n ? [`  ... ${l.length - n} more in ${path.join(LOGS, 'summary.json')}`] : [])];
  console.log([`${summary.ok ? 'DONE' : `DONE, but ${summary.problems.length} thing(s) to fix`}: ${dur.toFixed(1)} s video in ${minutes.toFixed(1)} min   ${out.video}`,
    ...some(summary.problems, 4, (p) => `  ✗ ${p}`), ...some(summary.fixed, 2, (p) => `  fixed by itself: ${p}`), ...some(summary.notes, 2, (p) => `  · ${p}`),
    ...(/^own code (?!0 KB)/.test(summary.log) ? ['own code was used: keep it as a scene with node scripts/save-scene.mjs (rule 1 of docs/QUICK.md)'] : []),
    `look at: ${fs.existsSync(out.risky) ? out.risky : out.small}`, `upload text, thumbnail, credits: ${path.resolve(outDir)}`, `log: ${summary.log}`].join('\n'));
}
fs.writeFileSync(path.join(LOGS, 'summary.json'), JSON.stringify(summary, null, 1));
process.exitCode = summary.ok ? 0 : 1;
