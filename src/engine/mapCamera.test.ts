import test from 'node:test';
import assert from 'node:assert/strict';
import { autoMoves, cameraAtKeys, makeView, nearLon, projectLonLat, tilesFor, type CamKey } from './mapCamera';

const base: CamKey[] = [{ t: 0, center: [78, 22], zoom: 4 }, { t: 2, center: [77, 28], zoom: 6, ease: 'kick', dur: 1.2 }];
test('B9: the date line: shortest way, tiles and places on both sides', () => {
  assert.equal(nearLon(-179, 179), 181);
  const c = cameraAtKeys([{ t: 0, center: [178, -18], zoom: 6 }, { t: 1, center: [-178, -18], zoom: 6, ease: 'linear' }], 0.5); assert.ok(Math.abs(nearLon(c.lon, 180) - 180) < 0.01);
  const v = makeView({ lon: 179.5, lat: -17.5, zoom: 7, pitch: 0, bearing: 0 }, 1080, 1920), tiles = tilesFor(v, 7);
  assert.ok(tiles.some((k) => k.x === 127) && tiles.some((k) => k.x === 0)); assert.ok(tiles.every((k) => k.x >= 0 && k.x < 128));
  const e = projectLonLat(v, -179.5, -17.5), w = projectLonLat(v, 178.5, -17.5); assert.ok(e[0] > 540 && e[0] < 1080 && w[0] < 540 && w[0] > 0);
});
test('B4: a move at least every 3 s, fast start, long settle, never quite still', () => {
  const ks = autoMoves(base, 20, { seed: 3 }), at = (t: number) => cameraAtKeys(ks, t);
  const starts = ks.filter((k) => k.ease === 'kick').map((k) => k.t - (k.dur ?? 0.9)).filter((t) => t >= 0);
  for (let i = 1; i < starts.length; i++) { const gap = starts[i] - starts[i - 1]; assert.ok(gap >= 1.5 - 1e-6 && gap <= 3 + 1e-6, `gap ${gap}`); }
  assert.ok(starts.at(-1)! > 16);
  for (let t = 0.2; t < 19.8; t += 0.1) { const a = at(t), b = at(t + 0.5); assert.ok(Math.abs(a.zoom - b.zoom) * 100 + Math.abs(a.bearing - b.bearing) * 10 + Math.abs(a.lon - b.lon) * 100 + Math.abs(a.pitch - b.pitch) > 0.3, `still at ${t}`); }
  const z = ks.slice(2).map((k) => k.zoom! - 6); assert.ok(Math.max(...z) > 0.15 && Math.min(...z) < -0.1, 'in and out');
  assert.ok(ks.some((k) => (k.pitch ?? 0) >= 20 && (k.pitch ?? 0) <= 50)); assert.ok(ks.some((k) => (k.pitch ?? 0) === 0 && k.t > 4));
  assert.ok(ks.every((k) => Math.abs(k.bearing ?? 0) <= 12));
});
test('B4: moves do not depend on the length of the clip; own drift, "calm" and "still" are kept', () => {
  const a = autoMoves(base, 8, { seed: 1 }), b = autoMoves(base, 30, { seed: 1 }); a.slice(0, -1).forEach((k, i) => assert.deepEqual(k, b[i]));
  assert.deepEqual(autoMoves(base, 20, { motion: 'still' }), base);
  const own: CamKey[] = [base[0], { ...base[1], drift: { bearing: 3 } }]; assert.equal(autoMoves(own, 20, {}).length, autoMoves(own, 2, {}).length);
  assert.ok(autoMoves(base, 20, { seed: 1, tilt: false }).every((k) => !k.pitch));
});
