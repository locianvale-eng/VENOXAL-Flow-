#!/usr/bin/env node
// C4: story.json -> everything for upload, in one command. Stops at the first real problem.
//   node scripts/make.mjs story.json out/ [--best] [--draft] [--no-cache] [--keep-going] [--thumb-at 12.4] [--blur 8]
// steps: story -> preview sheet -> render (scene cache) -> inspect -> qa -> credits -> pack -> thumbnail
// outputs in out/: <name>.job.json  <name>.mp4  <name>.sheet.png  <name>.contact*.png (inspect)  credits.txt  upload.txt  thumbnail.png
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2), VAL = new Set(['thumb-at', 'blur']);
const flag = (n) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : undefined; };
const [storyFile, outDir = 'out'] = argv.filter((a, i) => !a.startsWith('--') && !VAL.has((argv[i - 1] ?? '').slice(2)));
if (!storyFile) { console.error('usage: make.mjs story.json outdir/ [--best] [--draft] [--no-cache] [--keep-going] [--thumb-at S] [--blur N]'); process.exit(2); }
const keepGoing = argv.includes('--keep-going');
fs.mkdirSync(outDir, { recursive: true });
const name = path.basename(storyFile).replace(/\.json$/i, ''), P = (f) => path.join(outDir, f);
const job = P(`${name}.job.json`), mp4 = P(`${name}.mp4`), sheet = P(`${name}.sheet.png`), credits = P('credits.txt'), upload = P('upload.txt'), thumb = P('thumbnail.png');
const t0 = Date.now(), times = [];
let failed = null;

function step(label, script, args, { capture = false, soft = false } = {}) {
  if (failed && !keepGoing) return { status: 1, out: '' };
  const s0 = Date.now(); console.log(`\n=== ${label} ===`);
  const r = spawnSync(process.execPath, [path.join(here, script), ...args], { encoding: 'utf8', stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit', maxBuffer: 1 << 28 });
  if (capture) process.stdout.write(r.stdout ?? '');
  times.push([label, (Date.now() - s0) / 1000]);
  if (r.status !== 0 && !soft) { failed = failed ?? `${label} failed (exit ${r.status})`; console.error(`\n✗ ${failed}`); }
  return { status: r.status, out: r.stdout ?? '' };
}

step('1/8 story -> job', 'story.mjs', [storyFile, job, ...(argv.includes('--draft') ? ['--draft'] : [])]);
step('2/8 preview sheet', 'preview.mjs', [job, sheet, '--grid', '12', '--cols', '4', '--scale', '0.4', '--safe-guide']);
step('3/8 render', 'render.mjs', [job, mp4, ...(argv.includes('--no-cache') ? [] : ['--cache']), ...(argv.includes('--best') ? ['--best'] : []), ...(flag('blur') ? ['--blur', flag('blur')] : [])]);
const insp = step('4/8 inspect', 'inspect.mjs', [mp4, P('inspect')], { capture: true });
// inspect never fails by itself: its warnings are the problems (clipping, loudness, black frames, delivery format, missing tiles). A loop-seam note is ignored (loop is optional).
const bad = (insp.out.match(/^.*⚠.*$/gm) ?? []).filter((l) => !/loop seam/i.test(l));
if (bad.length && !failed) { failed = 'inspect found problems'; console.error('\n✗ inspect found problems:\n  ' + bad.join('\n  ')); }
step('5/8 qa', 'qa.mjs', [job, mp4]);
step('6/8 credits', 'credits.mjs', [job, '--out', credits]);
step('7/8 upload pack', 'pack.mjs', [job, '--video', mp4, '--out', upload]);
let at = flag('thumb-at');
if (at === undefined && fs.existsSync(mp4)) { const d = parseFloat(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mp4], { encoding: 'utf8' }).stdout); at = Number.isFinite(d) ? (d * 0.35).toFixed(1) : '3'; }
let title; try { title = JSON.parse(fs.readFileSync(storyFile, 'utf8')).title; } catch { /* ignore */ }
step('8/8 thumbnail', 'thumb.mjs', [job, '--at', at ?? '3', thumb, ...(title ? ['--title', String(title)] : [])]);

console.log('\n──────── make summary ────────');
for (const [l, s] of times) console.log(`  ${l.padEnd(22)} ${s.toFixed(1)} s`);
console.log(`  total ${((Date.now() - t0) / 1000).toFixed(1)} s`);
const show = (label, f) => console.log(`  ${label.padEnd(14)} ${fs.existsSync(f) ? path.resolve(f) : '(not made)'}`);
show('video', mp4); show('preview sheet', sheet); show('contact sheet', P('inspect/sheet1.png')); show('credits', credits); show('upload.txt', upload); show('thumbnail', thumb);
if (failed) { console.error(`\n✗ STOPPED: ${failed}`); process.exit(1); }
console.log('\n✓ all steps passed');
