import assert from 'node:assert/strict';
import test from 'node:test';
import { checkElements } from './elementList';
import { blockBox, blockNow, GRID, gridHeights, heightTimes, solidOf } from './block';
test('the block rises, turns and is back in its place when the scene ends', () => {
  const e = { t: 1, dur: 1.5 }; assert.equal(blockNow(e, 0.9, 7).up, 0); assert.equal(blockNow(e, 3, 7).up, 1); assert.equal(blockNow(e, 6.8, 7).up, 0); assert.equal(blockNow({ ...e, stay: true }, 7, 7).up, 1); assert.ok(blockNow(e, 5, 7).turn > blockNow(e, 3, 7).turn);
});
test('its box is as wide as it is said, and small relief is drawn higher', () => {
  const b = blockBox([10, 60], 100); assert.ok(Math.abs((b[3] - b[1]) * 111.2 - 100) < 0.1); assert.ok(Math.abs((b[2] - b[0]) * 55.6 - 100) < 0.5); assert.equal(heightTimes(0, 8000, 30), 1); assert.equal(heightTimes(0, 10, 500), 12); assert.ok(heightTimes(0, 1000, 60) > 5);
});
test('the solid is closed at its four corners and has water only where the sea is', () => {
  const w = 64, data = new Float32Array(w * w); for (let i = 0; i < w * w; i++) data[i] = i % w < 32 ? -500 : 900; const box = blockBox([0, 0], 1000), f = { key: 'x', x: 0.4, y: 0.4, s: 0.2, w, h: w, data }, H = gridHeights(f, box); assert.ok(H[0] < 0 && H[GRID] > 0);
  const s = solidOf('x', H, 1000), dry = solidOf('y', H.map((x) => Math.abs(x)), 1000); assert.ok(s.sea && !dry.sea); assert.ok(s.ix.length > dry.ix.length); assert.ok(Math.max(...s.ix) < s.src.length); assert.equal(s.low, 0);
});
test('fields out of range are said', () => { assert.match(checkElements('map', [{ type: 'block', km: 0 }]), /km is 1 to 2500/); assert.equal(checkElements('map', [{ type: 'block' }]), ''); });
