#!/usr/bin/env node
// Headless frame-by-frame render:  node scripts/render.mjs job.json out.mp4 [--fps N] [--max-seconds N]
// Builds the app (once), serves dist/, drives Chromium to draw each frame, pipes PNGs into ffmpeg.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { validateJob } from './validate.mjs';
import { Library, resolveJobAssets } from './lib/library.mjs';
import { findChromium } from './lib/chromium.mjs';

const [jobFile, outFile] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const opt = (n) => { const i = process.argv.indexOf('--' + n); return i > 0 ? Number(process.argv[i + 1]) : undefined; };
if (!jobFile || !outFile) { console.error('usage: node scripts/render.mjs job.json out.mp4 [--fps N] [--max-seconds N]'); process.exit(2); }

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const job = JSON.parse(fs.readFileSync(jobFile, 'utf8'));
resolveJobAssets(job, new Library(path.join(root, 'library')));
const errs = validateJob(job);
if (errs.length) { console.error('INVALID job:\n- ' + errs.join('\n- ')); process.exit(1); }

if (!fs.existsSync(path.join(root, 'dist/render.html'))) {
  console.log('building app...');
  execFileSync('npx', ['vite', 'build'], { cwd: root, stdio: 'inherit' });
}

// local files are exposed at /__files/<n> ; page gets URLs only
const files = [];
const mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.webm': 'video/webm', '.glb': 'model/gltf-binary' };
const assets = {};
for (const [id, a] of Object.entries(job.assets ?? {})) {
  const { src, ...rest } = a;
  assets[id] = { ...rest, id, name: a.name ?? id };
  if (src) {
    if (/^https?:|^data:/.test(src)) assets[id].objectUrl = src;
    else { files.push(path.resolve(src)); assets[id].objectUrl = `/__files/${files.length - 1}${path.extname(src)}`; }
  }
}

const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  let f;
  const m = u.match(/^\/__files\/(\d+)/);
  if (m) f = files[Number(m[1])];
  else f = path.join(root, 'dist', u === '/' ? 'index.html' : u);
  if (!f || !f.startsWith(m ? '/' : path.join(root, 'dist')) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  const size = fs.statSync(f).size, ct = mime[path.extname(f)] ?? (f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'text/html');
  const range = req.headers.range?.match(/bytes=(\d*)-(\d*)/);
  if (range) { // needed so <video> can seek
    const s = Number(range[1] || 0), e = range[2] ? Number(range[2]) : size - 1;
    res.writeHead(206, { 'Content-Type': ct, 'Content-Range': `bytes ${s}-${e}/${size}`, 'Accept-Ranges': 'bytes', 'Content-Length': e - s + 1 });
    return fs.createReadStream(f, { start: s, end: e }).pipe(res);
  }
  res.writeHead(200, { 'Content-Type': ct, 'Content-Length': size, 'Accept-Ranges': 'bytes' });
  fs.createReadStream(f).pipe(res);
}).listen(0);
const port = server.address().port;

const browser = await chromium.launch({
  executablePath: findChromium(),
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('page error:', e.message));
await page.goto(`http://127.0.0.1:${port}/render.html`);
await page.waitForFunction('window.venoxal');
const info = await page.evaluate((j) => window.venoxal.setup(j), { project: job.project, assets });
const fps = opt('fps') ?? info.fps;
const duration = Math.min(info.duration, opt('max-seconds') ?? Infinity);
const total = Math.round(duration * fps);
console.log(`rendering ${total} frames ${info.width}x${info.height} @ ${fps}fps -> ${outFile}`);

const args = ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-i', '-'];
const audio = (job.audio ?? []);
audio.forEach((a) => args.push('-i', a.file));
if (audio.length) {
  const parts = audio.map((a, i) => `[${i + 1}:a]adelay=${Math.round((a.start ?? 0) * 1000)}|${Math.round((a.start ?? 0) * 1000)},volume=${a.volume ?? 1}[a${i}]`);
  parts.push(audio.map((_, i) => `[a${i}]`).join('') + `amix=inputs=${audio.length}:normalize=0[aout]`);
  args.push('-filter_complex', parts.join(';'), '-map', '0:v', '-map', '[aout]', '-c:a', 'aac', '-t', String(duration));
}
args.push('-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'medium', '-crf', '18', '-movflags', '+faststart', outFile);
const ff = spawn('ffmpeg', args, { stdio: ['pipe', 'inherit', 'inherit'] });
const done = new Promise((r) => ff.on('close', r));

for (let i = 0; i < total; i++) {
  const url = await page.evaluate((t) => window.venoxal.frame(t), i / fps);
  if (!ff.stdin.write(Buffer.from(url.split(',')[1], 'base64'))) await new Promise((r) => ff.stdin.once('drain', r));
  if (i % 60 === 0) console.log(`frame ${i}/${total}`);
}
ff.stdin.end();
const code = await done;
await browser.close(); server.close();
console.log(`\n${code === 0 ? 'done' : 'ffmpeg failed'}: ${outFile}`);
process.exit(code);
