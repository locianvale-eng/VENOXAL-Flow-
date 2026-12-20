import { test, expect } from 'bun:test';
import { elastic, backOut, resample, sampleLine, metresPerPixel } from '../src/engine/mapOverlays.ts';

test('elastic/backOut easing: endpoints exact, overshoot present', () => {
  expect(elastic(0)).toBe(0); expect(elastic(1)).toBe(1);
  expect(Math.max(...Array.from({ length: 100 }, (_, i) => elastic(i / 99)))).toBeGreaterThan(1.05);
  expect(backOut(1)).toBeCloseTo(1, 6); expect(Math.max(...Array.from({ length: 100 }, (_, i) => backOut(i / 99)))).toBeGreaterThan(1.1);
});
test('resample keeps endpoints and is evenly spaced', () => {
  const r = resample([[0, 0], [10, 0], [10, 10]], 21);
  expect(r[0]).toEqual([0, 0]); expect(r[20][0]).toBeCloseTo(10); expect(r[20][1]).toBeCloseTo(10);
  const d = r.slice(1).map((p, i) => Math.hypot(p[0] - r[i][0], p[1] - r[i][1]));
  expect(Math.max(...d) - Math.min(...d)).toBeLessThan(1e-6);
});
test('sampleLine covers every vertex; metresPerPixel from a linear projection', () => {
  const s = sampleLine([[0, 0], [5, 5], [10, 0]], true, 4); expect(s.length).toBe(9); expect(s[4]).toEqual([5, 5]);
  const proj = (p) => [p[0] * 100, -p[1] * 100]; // 100 px per degree
  expect(metresPerPixel(proj, [0, 0])).toBeCloseTo(1113.2, 0);
});
