import test from 'node:test';
import assert from 'node:assert/strict';
import { loopsOver, pickFrame } from './frameTimes';

const clip = (n: number) => ({ ts: Array.from({ length: n }, (_, i) => i / 30), end: n / 30, first: 0 });

test('a clip a few milliseconds shorter than its scene holds its last frame before the cut, it does not flash its first one', () => {
  const f = clip(55), scene = { mediaOffset: 0, duration: 1.84, speed: 1 };   // 1.84 s = 55.2 frames
  assert.equal(loopsOver(f, scene), false); assert.equal(pickFrame(f, 55 / 30, loopsOver(f, scene)), 54);
});
test('a clip that is really shorter than its scene still starts again', () => {
  const f = clip(55), scene = { mediaOffset: 0, duration: 4, speed: 1 };
  assert.equal(loopsOver(f, scene), true); assert.equal(pickFrame(f, 55 / 30, true), 0);
  assert.equal(loopsOver(f, { ...scene, remap: [{}] }), false);
});
