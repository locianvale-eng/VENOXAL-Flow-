#!/usr/bin/env node
// C4: one command from a story to an upload-ready folder.
//   node scripts/make.mjs story.json out/ [--best] [--no-cache] [--thumb-at 12.4] [--thumb-title "TEXT"] [--sheet-only] [--verbose] [--json]
// Steps: story (Blender scenes as drafts + background render) -> preview sheet -> render (scene cache) -> inspect --strict
//        -> qa -> credits -> pack -> thumbnail. Only a failed story, preview or render stops it (nothing to go on with);
// every later step always runs, and one summary at the end lists what needs fixing. Prints a short line per step; the full
// output of each step is in out/logs/. --verbose prints everything, --json prints the summary as JSON.
// Safe to run again after an interruption: finished scenes, Blender frames and voices are cached.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '..');
const argv = process.argv.slice(2), VAL = new Set(['--thumb-at', '--thumb-title']);
const pos = argv.filter((a, i) => !a.startsWith('--') && !VAL.has(argv[i - 1]));
const flag = (n) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : undefined; };
const [storyFile, outDir] = pos;
if (!storyFile || !outDir) { console.error('usage: make.mjs story.json out/ [--best] [--no-cache] [--thumb-at S] [--thumb-title "TEXT"] [--sheet-only]'); process.exit(2); }
fs.mkdirSync(outDir, { recursive: true });
const story = JSON.parse(fs.readFileSync(storyFile, 'utf8'));
const P = (f) => path.resolve(outDir, f);
const out = { job: P('job.json'), sheet: P('sheet.png'), video: P('video.mp4'), inspect: P('inspect'), credits: P('credits.txt'), upload: P('upload.txt'), thumb: P('thumbnail.png') };
const times = [];
const t00 = Date.now();

const verbose = argv.includes('--verbose'), asJson = argv.includes('--json'), say = (t) => { if (!asJson) console.log(t); };
const LOGS = P('logs'); fs.mkdirSync(LOGS, { recursive: true });
const problems = [], notes = [], failed = [];

/** Runs a script, keeps its full output in out/logs/<step>.log and shows its live progress lines ("progress: ..."). */
function step(name, script, args, { fatal = false, show } = {}) {
  const t0 = Date.now(), log = path.join(LOGS, `${name.replace(/\W+/g, '-')}.log`);
  return new Promise((done) => {
    const fd = fs.createWriteStream(log), c = spawn(process.execPath, [path.join(here, script), ...args], { cwd: root });
    let txt = '', line = '', shown = 0;
    const on = (b) => { const t = b.toString(); fd.write(t); txt += t; if (verbose && !asJson) { process.stdout.write(t); return; }
      line = (line + t).slice(-400); const pc = [...line.matchAll(/(\d+(?:\.\d+)?)\s?%/g)].at(-1)?.[1]; if (pc && !asJson && Date.now() - shown > 15000) { shown = Date.now(); console.log(`   ${name}: ${pc}%  (${((Date.now() - t0) / 1000).toFixed(0)} s)`); } };
    c.stdout.on('data', on); c.stderr.on('data', on);
    c.on('close', (code) => {
      fd.end(); const s = (Date.now() - t0) / 1000; times.push([name, s]);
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

await step('story', 'story.mjs', [path.resolve(storyFile), out.job, '--draft'], { fatal: true, show: (t) => /wrote [^:]+: (.*)/.exec(t)?.[1] });
const job = JSON.parse(fs.readFileSync(out.job, 'utf8'));
const dur = job.project?.duration ?? 0;
await step('preview sheet', 'preview.mjs', [out.job, out.sheet, '--grid', '16', '--cols', '4', '--scale', '0.4'], { fatal: true });
if (argv.includes('--sheet-only')) { console.log(asJson ? JSON.stringify({ ok: true, sheet: out.sheet, job: out.job }) : `\nsheet: ${out.sheet}`); process.exit(0); }
await step('render', 'render.mjs', [out.job, out.video, ...(argv.includes('--no-cache') ? [] : ['--cache']), ...(argv.includes('--best') ? ['--best'] : [])], { fatal: true });
// from here on there is a video: always make everything that goes with it
const ins = await step('inspect', 'inspect.mjs', [out.video, out.inspect, '--strict', '--job', out.job], { show: (t) => /loudness: (-?[\d.]+ LUFS)/.exec(t)?.[1] });
problems.push(...bullets(ins.txt, 'ERRORS \\(').map((m) => `video: ${m}`)); notes.push(...bullets(ins.txt, 'NOTES \\('));
const qa = await step('qa', 'qa.mjs', [out.job, out.video]);
problems.push(...marked(qa.txt, '✖').map((m) => `check: ${m}`)); notes.push(...marked(qa.txt, '⚠'));
if (qa.code && !marked(qa.txt, '✖').length) problems.push(`check failed, see ${qa.log}`);
const cr = await step('credits', 'credits.mjs', [out.job, '--out', out.credits]);
if (cr.code) problems.push(`credits: an asset has a licence that is not allowed, see ${cr.log}`);
const pk = await step('pack', 'pack.mjs', [out.job, '--video', out.video, '--out', out.upload]);
if (pk.code && !cr.code) problems.push(`upload text: see ${pk.log}`);
const th = story.thumb ?? {};
const at = Number(flag('thumb-at') ?? th.at ?? (dur * 0.4).toFixed(2));
const title = flag('thumb-title') ?? th.title ?? (typeof story.title === 'string' ? story.title : story.title?.en);
const tb = await step('thumbnail', 'thumb.mjs', [out.job, '--at', String(at), out.thumb, ...(title ? ['--title', title] : []), ...(th.size ? ['--size', th.size] : [])]);
if (tb.code) problems.push(`thumbnail was not made, see ${tb.log}`);

const minutes = (Date.now() - t00) / 60000, files = Object.fromEntries(Object.entries({ video: out.video, sheet: out.sheet, upload: out.upload, thumbnail: out.thumb, credits: out.credits, report: path.join(out.inspect, 'report.txt'), logs: LOGS }).filter(([, f]) => fs.existsSync(f)));
const uniq = (a) => [...new Set(a)];
const summary = { ok: !problems.length, minutes: +minutes.toFixed(1), seconds: +dur.toFixed(1), problems: uniq(problems), notes: uniq(notes), steps: Object.fromEntries(times.map(([n, s]) => [n, Math.round(s)])), files };
if (asJson) console.log(JSON.stringify(summary));
else {
  console.log(`\n${summary.ok ? 'DONE' : `DONE, but ${summary.problems.length} thing(s) to fix`}: ${dur.toFixed(1)} s video in ${minutes.toFixed(1)} min`);
  summary.problems.forEach((p) => console.log(`  ✗ ${p}`)); summary.notes.slice(0, 6).forEach((p) => console.log(`  · ${p}`)); if (summary.notes.length > 6) console.log(`  · ${summary.notes.length - 6} more notes in the logs`);
  for (const [k, f] of Object.entries(files)) console.log(`  ${(k + ':').padEnd(11)}${f}`);
}
process.exitCode = summary.ok ? 0 : 1;
