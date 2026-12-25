import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { flatCells, repeatedFrames, stutter } from './lib/pictureCheck.mjs';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-')), ff = (...a) => { const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...a], { encoding: 'utf8' }); if (r.status) throw new Error(r.stderr); };
const MOVE = 'mandelbrot=size=270x480:rate=30:start_scale=1:end_scale=0.05:end_pts=90', X = ['-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', '-t', '3'];

test('fix C3: a video that shows every third frame twice is found, a smooth one and a still one are not', async () => {
  ff('-f', 'lavfi', '-i', MOVE, ...X, path.join(dir, 'ok.mp4')); ff('-i', path.join(dir, 'ok.mp4'), '-vf', 'select=not(eq(mod(n\\,3)\\,2)),setpts=N*1.5/30/TB,fps=30', ...X, path.join(dir, 'bad.mp4')); ff('-f', 'lavfi', '-i', 'color=c=navy:size=270x480:rate=30', ...X, path.join(dir, 'still.mp4'));
  const [ok, bad, still] = await Promise.all(['ok', 'bad', 'still'].map((x) => stutter(path.join(dir, `${x}.mp4`))));
  expect(ok.repeated).toBe(0); expect(ok.moving).toBeGreaterThan(80); expect(still).toMatchObject({ repeated: 0, moving: 0 }); expect(bad.repeated).toBeGreaterThan(20); expect(bad.errors[0]).toMatch(/stutters at/);
}, 60000);
test('fix C3: black space around a globe is not a missing tile, a grey hole in a map is', () => {
  const w = 256, h = 456, pic = (f) => { const g = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g[y * w + x] = f(x, y); return g; }, land = (x, y) => 90 + ((x * 7 + y * 13) % 60);
  expect(flatCells(pic((x, y) => (Math.hypot(x - 128, y - 228) < 122 ? land(x, y) : 9)), w, h)).toBe(0);
  expect(flatCells(pic((x, y) => (x > 90 && x < 200 && y > 100 && y < 330 ? 60 : land(x, y))), w, h)).toBeGreaterThan(5);
  expect(flatCells(pic((x, y) => (Math.hypot(x - 128, y - 228) < 127 ? (x < 128 && y > 114 && y < 342 ? 70 : land(x, y)) : 9)), w, h)).toBeGreaterThan(5);   // a hole on the globe itself still counts
});

test('a calm end of a scene right before a fast cut is no stutter, repeats inside a move are', () => {
  const calm = [NaN, 6.46, 6.43, 5.76, 5.61, 5.32, 5.64, 4.42, 4.05, 3.62, 2.76, 2.69, 1.98, 1.71, 1.27, 0.8, 0.56, 0.29, 0.3, 0.4, 9.15, 6.96, 8.83, 19.07, 21.91, 35.36, 39.71, 32.78, 27.03, 17.8, 9.01, 4.27, 2.44, 4.02, 1.13, 1.14, 1.33, 1.21, 1.27, 1.32, 1.53, 1.58, 1.42, 4.13, 7.95, 3.73];   // measured: end of a map, whip, start of a calm cut-away
  expect(repeatedFrames(calm, 30).repeated).toBe(0);
  const bad = [NaN, ...Array(60).fill(0).map((_, i) => (i % 3 ? 4 : 0))]; expect(repeatedFrames(bad, 30).repeated).toBeGreaterThan(15);
});
