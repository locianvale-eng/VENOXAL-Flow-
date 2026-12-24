import { test, expect } from 'bun:test';
import { placeBox, overlap } from '../src/engine/layout.ts';
import { layoutProblems } from './lib/resguard.mjs';

test('collision avoidance: a text that would cover the caption band moves off it, never overlaps', () => {
  const W = 1080, H = 1920, caption = { x: 0, y: H * 0.6, w: W, h: H * 0.14 }, placed = [caption];
  const want = { x: 400, y: H * 0.62, w: 300, h: 60 };
  const p = placeBox(want, placed, W, H);
  expect(p.ok).toBe(true);
  const got = placed.at(-1);
  expect(overlap(got, caption)).toBe(false);
  // a second text at the same spot also finds its own free place
  const p2 = placeBox(want, placed, W, H); expect(p2.ok).toBe(true);
  expect(overlap(placed.at(-1), placed.at(-2))).toBe(false);
});
test('collision avoidance: shrinks when there is no room to move, reports when nothing fits', () => {
  const W = 400, H = 300, placed = [{ x: 0, y: 0, w: 400, h: 120 }, { x: 0, y: 180, w: 400, h: 120 }];
  const p = placeBox({ x: 100, y: 110, w: 200, h: 80 }, placed, W, H);
  expect(p.ok).toBe(true); expect(p.scale).toBeLessThan(1);
  const full = [{ x: 0, y: 0, w: W, h: H }];
  expect(placeBox({ x: 10, y: 10, w: 50, h: 20 }, full, W, H).ok).toBe(false);
});
test('qa layout report: overlaps between texts and with captions on screen at that time', () => {
  const frames = [{ t: 1, boxes: [{ kind: 'decal', text: '60 m', x: 0.4, y: 0.62, w: 0.1, h: 0.03, ok: true }, { kind: 'label', text: 'Oodaaq', x: 0.45, y: 0.62, w: 0.1, h: 0.03, ok: true }] }];
  const caps = [{ t0: 0.5, t1: 2, text: 'it was only thirty', x: 0.1, y: 0.6, w: 0.8, h: 0.06 }];
  const r = layoutProblems(frames, caps);
  expect(r.some((m) => m.includes('covers caption'))).toBe(true);
  expect(r.some((m) => m.includes('overlaps label "Oodaaq"'))).toBe(true);
  expect(layoutProblems([{ t: 3, boxes: frames[0].boxes.slice(0, 1) }], caps)).toEqual([]);
});
