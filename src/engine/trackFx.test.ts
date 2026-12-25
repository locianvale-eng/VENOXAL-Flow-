import test from 'node:test';
import assert from 'node:assert/strict';
import { put, sizeAndTurn, squareTo, trackMatrix, type TrackVideo } from './trackFx';

const I = [1, 0, 0, 0, 1, 0, 0, 0, 1], v: TrackVideo = { ts: [0, 0.04, 0.08, 0.12], end: 0.16, width: 1920, height: 1080 }, near = (a: number[], b: number[]) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < 1e-6, `${a} is not ${b}`));
test('an overlay lands on the same pixel as the video, cut to the frame', () => {
  near(put(trackMatrix({ first: 0, m: [I] }, v, 0, 1080, 1920), [0.5, 0.28125]), [540, 960]);
  near(put(trackMatrix({ first: 0, m: [I] }, v, 0, 1920, 1080), [0, 0]), [0, 0]);
});
test('the camera move of the clip carries the overlay along', () => {
  const m = trackMatrix({ first: 0, m: [I] }, { ...v, cam: [{ t: 0, zoom: 2, x: 10 }] }, 0, 1920, 1080);
  near(put(m, [0.5, 0.28125]), [960 + 192, 540]); near(put(m, [0.6, 0.28125]), [960 + 192 + 384, 540]);
});
test('the matrix belongs to the frame that is shown, also in slow motion and backwards', () => {
  const m = [0, 1, 2, 3].map((k) => [1, 0, k, 0, 1, 0, 0, 0, 1]), x = (w: TrackVideo, t: number) => Math.round(put(trackMatrix({ first: 0, m }, w, t, 1920, 1080), [0, 0])[0] / 1920);
  assert.equal(x(v, 0.09), 2); assert.equal(x({ ...v, remap: [{ t: 0, src: 0 }, { t: 1, src: 0.1 }] }, 0.42), 1); assert.equal(x({ ...v, remap: [{ t: 0, src: 0.13 }, { t: 0.13, src: 0 }] }, 0.0), 3);
});
test('a picture is laid exactly on the four corners', () => {
  const q: [number, number][] = [[10, 20], [200, 30], [180, 150], [25, 120]], m = squareTo(q);
  near(put(m, [0, 0]), q[0]); near(put(m, [1, 0]), q[1]); near(put(m, [1, 1]), q[2]); near(put(m, [0, 1]), q[3]);
});
test('size and turn of the thing', () => { const a = 0.3, m = [200 * Math.cos(a), -200 * Math.sin(a), 5, 200 * Math.sin(a), 200 * Math.cos(a), 9, 0, 0, 1], s = sizeAndTurn(m, [0.4, 0.4], 100); near([s.scale, s.turn], [2, a]); });
