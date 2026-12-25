import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bandFade, bandLift, captionBand, inBand, spokenUntil } from './captionBand';
import { frameOf } from './kit';

const W = 1080, H = 1920, area = frameOf(W, H).box, band = captionBand(W, H)!;
test('the caption strip lies right under the area for content and is gone without captions', () => {
  assert.ok(Math.abs(band.y - area.y - area.h) < 20 && band.y + band.h > H * 0.73); assert.equal(captionBand(W, H, false), null); assert.equal(inBand({ x: 0, y: 1300, w: 9, h: 50 }, band), 1); assert.equal(inBand({ x: 0, y: 300, w: 9, h: 50 }, band), 0);
  assert.equal(bandFade({ x: 0, y: 300, w: 9, h: 50 }, band), 1); assert.equal(bandFade({ x: 0, y: 1300, w: 9, h: 50 }, band), 0);
});
test('while a place is spoken about the picture moves up softly until it stands above the captions', () => {
  const at = (mid: number, half = 60) => () => ({ mid, top: mid - half, bottom: mid + half }), f = bandLift([{ from: 1, to: 4, at: at(1250) }], area, H, 8);
  for (let t = 1.2; t < 3.8; t += 0.1) assert.ok(1250 + 60 - f(t) <= area.y + area.h, `still under the captions at ${t}`); assert.ok(f(7) < 1);
  for (let t = 0; t < 8; t += 1 / 30) assert.ok(Math.abs(f(t + 1 / 30) - f(t)) < 25, `jump at ${t}`);
  assert.equal(bandLift([{ from: 1, to: 4, at: at(600) }], area, H, 8)(2), 0); assert.ok(bandLift([{ from: 0, to: 4, at: at(1250) }], area, H, 8, { start: true })(0) === 0); assert.ok(bandLift([{ from: 0, to: 8, at: at(1250) }], area, H, 8, { end: true })(8) === 0);
  const both = bandLift([{ from: 0, to: 8, at: at(1250) }, { from: 0, to: 8, at: at(330) }], area, H, 8); assert.ok(330 - 60 - both(4) >= area.y * 0.7, 'the other place is not pushed out at the top');
});
test('a thing is spoken about until the next one is said', () => assert.deepEqual(spokenUntil([0.2, 0.4, 3], 9), [3, 3, 9]));
