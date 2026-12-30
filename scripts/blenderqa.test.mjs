import { test, expect } from 'bun:test';
import { diagnoseFrames, measureRgbFrames } from './lib/blenderqa.mjs';

function makeFrame(w, h, fn) {
  const buf = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b] = fn(x, y);
      const i = (y * w + x) * 3;
      buf[i] = r;
      buf[i + 1] = g;
      buf[i + 2] = b;
    }
  }
  return buf;
}

test('blenderqa passes healthy animated frames', () => {
  const w = 32, h = 18;
  const frames = [0, 1, 2, 3].map((f) =>
    makeFrame(w, h, (x) => ((x + f * 3) % 10 < 5 ? [40, 120, 220] : [210, 190, 160])),
  );
  const stats = measureRgbFrames(frames, w, h);
  const res = diagnoseFrames(stats, { fps: 24, expectMotion: true });
  expect(res.ok).toBe(true);
  expect(res.problems.length).toBe(0);
});

test('blenderqa catches all-black unlit frames', () => {
  const w = 16, h = 9;
  const frames = [makeFrame(w, h, () => [0, 0, 0]), makeFrame(w, h, () => [2, 2, 2])];
  const res = diagnoseFrames(measureRgbFrames(frames, w, h), { fps: 24, expectMotion: false });
  expect(res.ok).toBe(false);
  expect(res.problems[0].kind).toBe('black-frames');
});

test('blenderqa catches blown-out white frames', () => {
  const w = 16, h = 9;
  const frames = [makeFrame(w, h, () => [254, 255, 254])];
  const res = diagnoseFrames(measureRgbFrames(frames, w, h), { fps: 24, expectMotion: false });
  expect(res.ok).toBe(false);
  expect(res.problems[0].kind).toBe('overexposed-frames');
});

test('blenderqa catches flat empty frustum frames', () => {
  const w = 16, h = 9;
  const frames = [makeFrame(w, h, () => [110, 120, 130]), makeFrame(w, h, () => [110, 120, 130])];
  const res = diagnoseFrames(measureRgbFrames(frames, w, h), { fps: 2, expectMotion: false });
  expect(res.ok).toBe(false);
  expect(res.problems[0].kind).toBe('empty-frames');
});

test('blenderqa flags frozen static animation sequence but allows --static still image', () => {
  const w = 24, h = 16;
  const still = makeFrame(w, h, (x) => (x < 12 ? [30, 80, 140] : [200, 180, 150]));
  const seq = Array.from({ length: 14 }, () => still);
  const stats = measureRgbFrames(seq, w, h);
  const animRes = diagnoseFrames(stats, { fps: 12, expectMotion: true, minFrozenSec: 1.0 });
  expect(animRes.ok).toBe(true);
  expect(animRes.problems[0].kind).toBe('frozen-motion');

  const stillRes = diagnoseFrames(stats.slice(0, 1), { fps: 1, expectMotion: false });
  expect(stillRes.problems.length).toBe(0);
});
