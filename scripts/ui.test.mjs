import { test, expect } from 'bun:test';
import { uiScale } from '../src/engine/uiScale.ts';

// E2: a sprite of size N must cover the same fraction of the frame in a 0.35 preview as in the final render
test('preview sprite size equals render sprite size (relative to frame)', () => {
  const size = 330;
  const rel = (w, h) => (size * uiScale(w, h)) / w;
  expect(rel(378, 672)).toBeCloseTo(rel(1080, 1920), 6);
  expect(rel(540, 960)).toBeCloseTo(rel(1080, 1920), 6);
  expect(rel(672, 378)).toBeCloseTo(rel(1920, 1080), 6);
  expect(uiScale(1080, 1920)).toBe(1);   // final export unchanged
  expect(uiScale(2160, 3840)).toBe(2);
});
