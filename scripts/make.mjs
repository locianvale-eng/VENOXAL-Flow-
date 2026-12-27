#!/usr/bin/env node
// C4: one command from a story to an upload-ready folder.
//   node scripts/make.mjs story.json out/ [--background] [--best] [--no-cache] [--thumb-at 12.4] [--thumb-title "TEXT"] [--sheet-only] [--audio-only] [--drive] [--verbose] [--json]
// --drive: also out/video-drive.mp4, a copy under 7 MB to look at on the phone. The full video.mp4 stays the one for YouTube.
// --audio-only: the pictures of out/video.mp4 stay, only the sound is mixed again (after a change of music, voice volume or effects).
// Steps: story (Blender scenes as drafts + background render) -> robot check (robot.mjs) -> preview sheet (sheet-small.jpg = the one for Claude) -> sound and captions repaired -> render (scene cache)
//        -> inspect --strict, qa, look (every frame, look.mjs), credits, pack, thumbnail at the same time. Only a failed story, preview or render stops it (nothing to go on with);
// every later step always runs, and one summary at the end lists what needs fixing. Prints a short line per step; the full
// output of each step is in out/logs/. --verbose prints everything, --json prints the summary as JSON.
// Safe to run again after an interruption: finished scenes, Blender frames and voices are cached.
// --background returns at once; `node scripts/status.mjs` shows percent and time left, out/logs/make.log the summary.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { noteRun, readRun } from './lib/runs.mjs';
import { readStory } from './lib/storyfile.mjs';
import { thumbPlan } from './lib/pack.mjs';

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
const out = { job: P('job.json'), sheet: P('sheet.png'), small: P('sheet-small.jpg'), video: P('video.mp4'), inspect: P('inspect'), credits: P('credits.txt'), upload: P('upload.txt'), drive: P('video-drive.mp4'), thumb: P('thumbnail.png') };
const times = [];
const t00 = Date.now();

const verbose = argv.includes('--verbose'), asJson = argv.includes('--json'), say = (t) => { if (!asJson) console.log(t); };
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
    let txt = '', line = '', shown = 0, noted = 0;
    const on = (b) => { const t = b.toString(); fd.write(t); txt += t; if (verbose && !asJson) { process.stdout.write(t); return; }
      line = (line + t).slice(-400); const pc = [...line.matchAll(/(\d+(?:\.\d+)?)\s?%/g)].at(-1)?.[1]; if (pc && Date.now() - noted > 3000) { noted = Date.now(); note({ percent: +pc, detail: t.trim().split('\n').at(-1).slice(0, 160) }); }
      if (pc && !asJson && Date.now() - shown > 15000) { shown = Date.now(); console.log(`   ${name}: ${pc}%  (${((Date.now() - t0) / 1000).toFixed(0)} s)`); } };
    c.stdout.on('data', on); c.stderr.on('data', on);
    c.on('close', (code) => {
      children.delete(c); fd.end(); const s = (Date.now() - t0) / 1000; times.push([name, s]);
      say(`${code === 0 ? '✓' : '✗'} ${name.padEnd(14)} ${s.toFixed(0).padStart(4)} s${show && code === 0 && show(txt) ? '  ' + show(txt) : ''}`);
      if (code !== 0) {
        failed.push(name); const tail = txt.trim().split('\n').slice(-(fatal ? 15 : 6)).join('\n');
        if (fatal) { if (asJson) console.log(JSON.stringify({ ok: false, stoppedAt: name, error: tail, log })); else console.error(`\nSTOPPED at "${name}". Fix this and run the same command again (finished parts are cached):\n${tail}\nfull log: ${log}`); process.exit(1); }
      }
      done({ code, txt, log });
    });
  });
}
const bullets = (txt, head) => { const m = new RegExp(`${head}[^\\n]*\\n((?:\\s+[-•✖⚠✗].*\\n?)+)`).exec(txt); return m ? m[1].trim().split('\n').map((l) => l.replace(/^\s*[-•✖⚠✗]+\s*/, '').trim()).filter(Boolean) : []; };
const marked = (txt, mark) => txt.split('\n').filter((l) => l.trim().startsWith(mark)).map((l) => l.trim().slice(1).trim());

const st0 = await step('story', 'story.mjs', [path.resolve(storyFile), out.job, '--draft'], { fatal: true, show: (t) => /wrote [^:]+: (.*)/.exec(t)?.[1] });
st0.txt.split('\n').filter((l) => /^([✖·] )?guide[:,]/.test(l)).forEach((l) => { say(`   ${l}`); if (l.startsWith('✖')) notes.push(l.slice(2)); });
const job = JSON.parse(fs.readFileSync(out.job, 'utf8'));
const dur = job.project?.duration ?? 0;
const soundOnly = argv.includes('--audio-only');
// scenes that will look mechanical are named now, when changing them costs nothing
if (!soundOnly && story.robotCheck !== false) { const rb = await step('robot check', 'robot.mjs', [out.job], { show: (t) => /^robot check: (.*)/m.exec(t)?.[1] }); if (!rb.code) { const said = rb.txt.slice(rb.txt.indexOf('robot check:')).trim().split('\n').slice(1); said.forEach((l) => say(`   ${l}`)); marked(rb.txt, '✖').forEach((l) => notes.push(`looks mechanical: ${l.replace(/:$/, '')}`)); } }
if (!soundOnly && story.holdCheck !== false) { const h = await step('hold check', 'holds.mjs', [out.job], { show: (t) => /^hold check: (.*)/m.exec(t)?.[1] }); marked(h.txt, '✖').forEach((l) => { say(`   ${l}`); notes.push(l); }); }
if (!soundOnly) await step('preview sheet', 'preview.mjs', [out.job, out.sheet, '--grid', '16', '--cols', '4', '--scale', '0.4', '--small', out.small], { fatal: true });
if (!soundOnly && story.viewer === true) { const v = await step('test viewer', 'viewer.mjs', [out.job], { show: (t) => /^viewer: (.*)/m.exec(t)?.[1] }); say(v.txt.trim().split('\n').slice(1).join('\n')); marked(v.txt, '✖').forEach((l) => notes.push(`viewer: ${l}`)); }
if (argv.includes('--sheet-only')) { console.log(asJson ? JSON.stringify({ ok: true, look: out.small, sheet: out.sheet, job: out.job }) : `\nlook at: ${out.small}\nlarge:   ${out.sheet}`); process.exit(0); }
if (story.soundCheck !== false && (job.audio ?? []).some((a) => a.role === 'voice')) { const sd = await step('sound', 'fixsound.mjs', [out.job, '--work', LOGS], { show: (t) => /^sound: (.*)/m.exec(t)?.[1] }); sd.txt.split('\n').filter((l) => /^  round/.test(l)).forEach((l) => { say(`  ${l}`); notes.push(`sound repaired, ${l.trim()}`); }); }
// captions that lie on something are moved now: finding it after the render would mean rendering again
const NOTES = path.join(LOGS, 'lookfix.json');
if (story.lookCheck !== false) { const fx = await step('captions', 'fixlook.mjs', [out.job, '--work', LOGS], { show: (t) => /^captions: (.*)/m.exec(t)?.[1] }); const left = marked(fx.txt, '✖'); if (left.length) { say('   still to fix in the story (stop now, or fix it after the render):'); left.forEach((l) => say(`   ✗ ${l}`)); } }
await step('render', 'render.mjs', [out.job, out.video, ...(soundOnly ? ['--audio-only'] : []), ...(argv.includes('--no-cache') ? [] : ['--cache']), ...(argv.includes('--best') ? ['--best'] : [])], { fatal: true });
// from here on there is a video: always make everything that goes with it
// None of these needs the result of another, so they run at the same time; the summary keeps this order.
const th = story.thumb ?? {}, plan = thumbPlan(JSON.parse(fs.readFileSync(out.job, 'utf8')), story);
const at = Number(flag('thumb-at') ?? plan.at), title = flag('thumb-title') ?? plan.text;
const [ins, qa, lk, cr, pk, tb] = await Promise.all([
  step('inspect', 'inspect.mjs', [out.video, out.inspect, '--strict', '--no-place', '--job', out.job], { show: (t) => /loudness: (-?[\d.]+ LUFS)/.exec(t)?.[1] }),
  step('qa', 'qa.mjs', [out.job, out.video, '--no-place']),   // what lies on what: look.mjs, five times a second
  step('look', 'look.mjs', [out.job, out.video, P('look'), '--frames', NOTES], { show: (t) => /LOOK: (.*?)(, pictures|$)/m.exec(t)?.[1] }),
  step('credits', 'credits.mjs', [out.job, '--out', out.credits]),
  step('pack', 'pack.mjs', [out.job, '--video', out.video, '--out', out.upload]),
  step('thumbnail', 'thumb.mjs', [out.job, '--at', String(at), out.thumb, ...(title ? ['--title', title] : []), ...(th.size ? ['--size', th.size] : [])]),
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
const minutes = (Date.now() - t00) / 60000, files = Object.fromEntries(Object.entries({ video: out.video, ...(argv.includes('--drive') ? { 'drive copy': out.drive } : {}), 'look at': out.small, sheet: out.sheet, upload: out.upload, thumbnail: out.thumb, credits: out.credits, 'problem frames': P('look/problems.jpg'), report: path.join(out.inspect, 'report.txt'), logs: LOGS }).filter(([, f]) => fs.existsSync(f)));
const uniq = (a) => [...new Set(a)];
const summary = { ok: !problems.length, minutes: +minutes.toFixed(1), seconds: +dur.toFixed(1), problems: uniq(problems), notes: uniq(notes), steps: Object.fromEntries(times.map(([n, s]) => [n, Math.round(s)])), files };
if (asJson) console.log(JSON.stringify(summary));
else {
  console.log(`\n${summary.ok ? 'DONE' : `DONE, but ${summary.problems.length} thing(s) to fix`}: ${dur.toFixed(1)} s video in ${minutes.toFixed(1)} min`);
  summary.problems.forEach((p) => console.log(`  ✗ ${p}`)); summary.notes.slice(0, 6).forEach((p) => console.log(`  · ${p}`)); if (summary.notes.length > 6) console.log(`  · ${summary.notes.length - 6} more notes in the logs`);
  for (const [k, f] of Object.entries(files)) console.log(`  ${(k + ':').padEnd(11)}${f}`);
}
process.exitCode = summary.ok ? 0 : 1;
