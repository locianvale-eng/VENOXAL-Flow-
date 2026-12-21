import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seaMask } from './seaMask';

test('seaMask: water touching the border is sea, a small inland pond is not', () => {
  const w = 40, h = 40, wt = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < 10; x++) wt[y * w + x] = 1;           // sea strip on the left edge
  for (let y = 20; y < 23; y++) for (let x = 25; x < 28; x++) wt[y * w + x] = 1;        // 3x3 pond inland
  const m = seaMask(wt, w, h);
  assert.equal(m[5 * w + 2], 255); assert.equal(m[21 * w + 26], 0); assert.equal(m[0], 255);
});
test('seaMask: a big closed water body counts as sea, bytes input works', () => {
  const w = 20, h = 20, wt = new Uint8Array(w * h);
  for (let y = 5; y < 15; y++) for (let x = 5; x < 15; x++) wt[y * w + x] = 200;          // 25 % of the image, not on the border
  assert.equal(seaMask(wt, w, h, {}, true)[10 * w + 10], 255);
  assert.equal(seaMask(wt, w, h, { bigFrac: 0.5 }, true)[10 * w + 10], 0);
});
