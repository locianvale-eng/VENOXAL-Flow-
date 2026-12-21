#!/usr/bin/env node
// C4: one command from a story to an upload-ready folder.
//   node scripts/make.mjs story.json out/ [--best] [--no-cache] [--thumb-at 12.4] [--thumb-title "TEXT"] [--sheet-only]
// Steps: story (Blender scenes as drafts + background render) -> preview sheet -> render (scene cache) -> inspect --strict
//        -> qa -> credits -> pack -> thumbnail. Stops at the first real problem with the step name and its output.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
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

function step(name, script, args, { okCodes = [0], keep = 25 } = {}) {
  const t0 = Date.now();
  process.stdout.write(`\n== ${name} ...\n`);
  const r = spawnSync(process.execPath, [path.join(here, script), ...args], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
  const txt = (r.stdout ?? '') + (r.stderr ?? '');
  const s = (Date.now() - t0) / 1000; times.push([name, s]);
  console.log(txt.trim().split('\n').slice(-keep).join('\n'));
  if (!okCodes.includes(r.status)) {
    console.error(`\nSTOPPED at "${name}" (exit ${r.status}, ${s.toFixed(0)} s). Fix the problem above, then run make.mjs again (finished Blender/scene renders are cached).`);
    process.exit(1);
  }
  return txt;
}

step('story', 'story.mjs', [path.resolve(storyFile), out.job, '--draft']);
const job = JSON.parse(fs.readFileSync(out.job, 'utf8'));
const dur = job.project?.duration ?? 0;
step('preview sheet', 'preview.mjs', [out.job, out.sheet, '--grid', '16', '--cols', '4', '--scale', '0.4']);
if (argv.includes('--sheet-only')) { console.log(`\nsheet: ${out.sheet}`); process.exit(0); }
step('render', 'render.mjs', [out.job, out.video, ...(argv.includes('--no-cache') ? [] : ['--cache']), ...(argv.includes('--best') ? ['--best'] : [])], { keep: 8 });
step('inspect', 'inspect.mjs', [out.video, out.inspect, '--strict']);
step('qa', 'qa.mjs', [out.job, out.video]);
step('credits', 'credits.mjs', [out.job, '--out', out.credits]);
step('pack', 'pack.mjs', [out.job, '--video', out.video, '--out', out.upload], { keep: 6 });
const th = story.thumb ?? {};
const at = Number(flag('thumb-at') ?? th.at ?? (dur * 0.4).toFixed(2));
const title = flag('thumb-title') ?? th.title ?? (typeof story.title === 'string' ? story.title : story.title?.en);
step('thumbnail', 'thumb.mjs', [out.job, '--at', String(at), out.thumb, ...(title ? ['--title', title] : []), ...(th.size ? ['--size', th.size] : [])], { keep: 3 });

console.log(`\nDONE in ${((Date.now() - t00) / 60000).toFixed(1)} min  (${times.map(([n, s]) => `${n} ${s.toFixed(0)}s`).join(', ')})`);
console.log(`  video:     ${out.video}\n  sheet:     ${out.sheet}\n  upload:    ${out.upload}\n  thumbnail: ${out.thumb}\n  report:    ${path.join(out.inspect, 'report.txt')}\n  credits:   ${out.credits}`);
