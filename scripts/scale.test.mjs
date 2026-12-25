// B14: a small preview shows map sprites as large, compared with the picture, as the full render does
import { test, expect } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { openJob } from './lib/renderer.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scale-')), png = path.join(dir, 'red.png');
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=red:s=64x64', '-frames:v', '1', png]);
const jpg = path.join(dir, 'map.jpg'); execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=gray:s=1024x512', '-frames:v', '1', jpg]);
const story = path.join(dir, 's.json'), jobFile = path.join(dir, 's.job.json');
fs.writeFileSync(story, JSON.stringify({ title: 's', aspect: '9:16', resolution: '1080p', captions: false, scenes: [{ duration: 2, visual: { type: 'geo', spec: { basemap: { file: jpg }, camera: [{ t: 0, center: [78, 22], zoom: 4 }], sprites: [{ src: png, at: [78, 22], size: 200, t: 0 }] } } }] }));
execFileSync('node', ['scripts/story.mjs', story, jobFile]); const job = JSON.parse(fs.readFileSync(jobFile, 'utf8'));
async function redWidth(scale) {
  const r = await openJob(structuredClone(job), { scale }), f = path.join(dir, `${scale}.png`); fs.writeFileSync(f, await r.frame(1.5)); await r.close();
  const [w, h] = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', f]).toString().trim().split(',').map(Number), px = execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 28 });
  let n = 0; const y = Math.floor(h / 2); for (let x = 0; x < w; x++) { const i = (y * w + x) * 3; if (px[i] > 180 && px[i + 1] < 70 && px[i + 2] < 70) n++; } return n / w;
}
test('sprites keep their share of the picture at every preview size', async () => {
  const [a, b] = [await redWidth(1), await redWidth(0.35)]; expect(a).toBeGreaterThan(0.1); expect(Math.abs(b / a - 1)).toBeLessThan(0.06);
}, 90000);
