import test from 'node:test';
import assert from 'node:assert/strict';
import { flightCamera } from './flightPath';
import { dotAt, inNaip, NAIP_ZOOM } from './groundSource';

test('NAIP: only the 48 states, not Canada, Mexico, Alaska or Hawaii', () => {
  for (const p of [[-112.11, 36.1], [-74, 40.7], [-95.4, 29.8]] as [number, number][]) assert.ok(inNaip(p), String(p));
  for (const p of [[-79.4, 43.7], [-106.1, 28.6], [-149.9, 61.2], [-156.4, 20.8], [77.2, 28.6]] as [number, number][]) assert.ok(!inNaip(p), String(p));
  assert.equal(dotAt('naip', [77.2, 28.6]), 10); assert.equal(dotAt(undefined, [-112, 36]), 10);
});
test('"sharpest": aerial photos in the USA, Sentinel-2 elsewhere, and it says how close the camera may go; without it nothing changes', () => {
  const go = (place: [number, number], source?: string) => flightCamera([{ place, width: 9e6 }, { place, width: 420 }] as never, 6, { source });
  const us = go([-112.11, 36.1], 'sharpest'), india = go([77.2, 28.6], 'sharpest'), old = go([-112.11, 36.1]);
  assert.equal(us.source, 'naip'); assert.match(us.notes.join(), /0\.6 m per dot.*390 m/); assert.ok(us.keys.at(-1)!.zoom > 17.5 && us.keys.at(-1)!.zoom <= NAIP_ZOOM + 0.3);
  assert.equal(india.source, undefined); assert.match(india.notes.join(), /10 m per dot.*4\.9 km/); assert.equal(old.source, undefined); assert.ok(old.keys.at(-1)!.zoom < 14.8);
});
