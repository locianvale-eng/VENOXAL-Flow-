import { test } from 'node:test';
import assert from 'node:assert/strict';
import { insertFade } from './mapSprites';
import { strokePx } from './fxRenderer';

test('B14: an insert without fadeZoom shows at the zoom where it is a visible part of the picture', () => {
  const [a, b] = insertFade({ bbox: [77, 28, 78, 29] }); // one degree wide: 54 px at zoom 6.2, 162 px at 7.8
  assert.ok(a > 5.5 && a < 7 && b > a && b < 8.5); assert.deepEqual(insertFade({ bbox: [77, 28, 78, 29], fadeZoom: [3, 4] }), [3, 4]);
});
test('B14: a title outline is a part of the letters up to 1, pixels above', () => {
  assert.equal(strokePx(0.1, 100, 1), 10); assert.equal(strokePx(8, 100, 1), 8); assert.equal(strokePx(8, 100, 0.5), 4); assert.ok(Math.abs(strokePx(undefined, 100, 1) - 14) < 1e-9);
});
