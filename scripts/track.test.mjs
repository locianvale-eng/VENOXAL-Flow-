import { test, expect } from 'bun:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildTracks, toVideo, trackProblems } from './lib/track.mjs';
import { hasVision, visionPython } from './lib/vision.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'track-')), there = hasVision();
const film = (name, hide) => { const f = path.join(dir, name); const r = spawnSync(visionPython(), [path.join(import.meta.dir, 'dev/moving_picture.py'), f, hide]); if (r.status) throw new Error(String(r.stderr)); return f; };
const clip = (file) => ({ file, vw: 960, vh: 540, offset: 0, dur: 3.8 }), on = (m, x, y) => { const w = m[6] * x + m[7] * y + m[8]; return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w]; };

test('a point of the frame is found in the video, whatever is cut off', () => {
  expect(toVideo([50, 50], 1080, 1920, 1920, 1080)).toEqual([0.5, 0.5]);
  expect(toVideo([0, 0], 1080, 1920, 1920, 1080)[0]).toBeCloseTo(0.5 - (1080 / (1920 * (1920 / 1080))) / 2, 6);
  expect(toVideo([100, 100], 1920, 1080, 1920, 1080)).toEqual([1, 1]);
});
test('wrong "track" fields are named', () => {
  const v = { type: 'video', file: 'a.mp4' };
  expect(trackProblems([{ at: [5, 5], text: 'Dam' }], v, 'Scene 1')).toEqual([]);
  expect(trackProblems([{ at: [5, 5] }], v, 'Scene 1')[0]).toContain('needs "text"');
  expect(trackProblems([{ text: 'x', surface: [[1, 1]] }], v, 'Scene 1')[0]).toContain('four corners');
  expect(trackProblems([{ at: [1, 1], text: 'x', colour: 'red' }], v, 'Scene 1')[0]).toContain('"colour"');
  expect(trackProblems([{ at: [1, 1], text: 'x' }], { type: 'image' }, 'Scene 1')[0]).toContain('needs a video');
});
test.skipIf(!there)('point and surface stay on the thing, also over a short hiding', () => {
  const f = film('a.mp4', '[2.0,2.2]'), truth = JSON.parse(fs.readFileSync(`${f}.json`));
  const s = buildTracks([{ at: [50, 50], text: 'p' }, { surface: [[40, 35], [60, 35], [60, 60], [40, 60]], text: 's' }], clip(f), 960, 540), T = truth.map((m) => m.flat());
  const back = (m, [X, Y]) => { const [a, b, c, d, e, g, h, i, j] = m, D = a * (e * j - g * i) - b * (d * j - g * h) + c * (d * i - e * h), I = [e * j - g * i, c * i - b * j, b * g - c * e, g * h - d * j, a * j - c * h, c * d - a * g, d * i - e * h, b * h - a * i, a * e - b * d].map((v) => v / D); return on(I, X, Y); };
  for (const it of s.items) { const p = it.at ?? it.surface[0], home = back(T[0], [p[0] * 960, p[1] * 540]); let worst = 0;
    it.m.forEach((m, k) => { const want = on(T[it.first + k], ...home), got = on(m, p[0], p[1] * (540 / 960)).map((v) => v * 960); if (want[0] > 0 && want[0] < 960 && want[1] > 0 && want[1] < 540) worst = Math.max(worst, Math.hypot(got[0] - want[0], got[1] - want[1])); });
    expect(worst).toBeLessThan(4); }
}, 60000);
test.skipIf(!there)('lost: stops with the time, or fades out there when asked to', () => {
  const f = film('b.mp4', '[2.0,3.0]');
  expect(() => buildTracks([{ at: [50, 50], text: 'Dam' }], clip(f), 960, 540, 'Scene 4')).toThrow(/Scene 4, track 1 "Dam": lost at 2\.00 s of the video/);
  const s = buildTracks([{ at: [50, 50], text: 'Dam', lost: 'hide' }], clip(f), 960, 540); expect(s.items[0].dur).toBeGreaterThan(1.7); expect(s.items[0].dur).toBeLessThan(2.01);
  expect(() => buildTracks([{ at: [50, 50], text: 'Dam' }], { ...clip(f), dur: 9 }, 960, 540)).toThrow(/video ends at 4\.0/);
}, 60000);
