import { expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { joinFrames } from './blender.mjs';
const run = (a, o = {}) => spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...a], o);
test('frames that were not rendered are made, rendered ones are used as they are', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'join-')), total = 13, picked = [1, 3, 5, 7, 9, 11, 13];
  for (let n = 1; n <= total; n++) if (picked.includes(n) || n === 6) run(['-f', 'lavfi', '-i', `color=${n === 6 ? 'red' : '#204060'}:s=128x224`, '-frames:v', '1', path.join(d, `f${String(n).padStart(4, '0')}.png`)]);
  const out = path.join(d, 'o.mp4'); joinFrames(d, out, { fps: 30, total, picked, step: 2 });
  const raw = run(['-i', out, '-vf', 'scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']).stdout;
  expect(raw.length).toBe(total * 3);
  const red = Array.from({ length: total }, (_, i) => raw[i * 3] > 180);
  expect(red.map((r, i) => (r ? i + 1 : 0)).filter(Boolean)).toEqual([6]);   // the rendered frame 6 is there, and nothing is out of place
  fs.rmSync(d, { recursive: true, force: true });
});
