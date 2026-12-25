import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { flatCells, stutter } from './lib/pictureCheck.mjs';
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
