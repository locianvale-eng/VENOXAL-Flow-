import assert from 'node:assert/strict';
import test from 'node:test';
import { cutoutFrame, matchGain } from './cutouts';

test('a cut-out takes on the colour and the light of the place, never more than a little', () => {
  const grey: [number, number, number] = [128, 128, 128], night = matchGain(grey, [20, 30, 70], 1), noon = matchGain(grey, [190, 190, 190], 1), dusk = matchGain(grey, [200, 120, 60], 1);
  assert.ok(night[2] > night[0], 'blue night'); assert.ok(dusk[0] > dusk[2], 'warm evening');
  assert.ok(Math.max(...night) < Math.max(...noon), 'darker at night'); assert.ok([...night, ...noon, ...dusk].every((v) => v >= 0.45 && v <= 1));
  assert.deepEqual(matchGain(grey, [20, 30, 70], 0), [1, 1, 1]);
});
test('the frame of a cut-out depends on the time only', () => {
  const o = { urls: ['a', 'b', 'c', 'd'], fps: 2 };
  assert.deepEqual([0, 0.6, 1.1, 2.1].map((t) => cutoutFrame(o, t)), ['a', 'b', 'c', 'a']);
  assert.equal(cutoutFrame({ ...o, loop: false }, 9), 'd'); assert.equal(cutoutFrame({ urls: ['a'], fps: 1 }, 5), 'a');
});
