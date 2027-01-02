import { test, expect } from 'bun:test';
import zlib from 'node:zlib';
import { buildingCredits, fillGaps, fullHouses, newestOverture } from './lib/fullcity.mjs';
import { openPMTiles, tileId } from './lib/pmtiles.mjs';
import { cityMiddle } from './lib/cityview.mjs';
import { splitCities } from '../src/engine/scenes/cityZoom.ts';
import { checkOrder, expandShot } from '../src/engine/scenes/presets.ts';
import { flightAt, joinFlight } from '../src/engine/scenes/flightPath.ts';

const C = [10, 50], kx = 111320 * Math.cos((50 * Math.PI) / 180), ky = 110574, ll = ([x, y]) => [C[0] + x / kx, C[1] + y / ky], M = 700, BOX = [...ll([-M, -M]), ...ll([M, M])];
const poly = (kind, x, y, w, h, more = {}) => ({ type: 'Feature', properties: { kind, height: 9, ...more }, geometry: { type: 'Polygon', coordinates: [[[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]].map(ll)] } });
const road = (pts, highway = 'residential') => ({ type: 'Feature', properties: { kind: 'road', highway }, geometry: { type: 'LineString', coordinates: pts.map(ll) } });
const net = (step, highway) => Array.from({ length: Math.floor((2 * M) / step) + 1 }, (_, i) => -M + i * step).flatMap((v) => [road([[v, -M], [v, M]], highway), road([[-M, v], [M, v]], highway)]), middle = (f) => { const r = f.geometry.coordinates[0].slice(0, 4); return [0, 1].map((k) => r.reduce((a, p) => a + (p[k] - C[k]) * [kx, ky][k], 0) / 4); };

test('houses are made up beside streets without houses, never in a park, on a road or where houses stand', () => {
  const gj = { features: [...net(90), poly('park', -700, -700, 500, 1400), ...Array.from({ length: 64 }, (_, i) => poly('building', 250 + (i % 8) * 50 + 8, 250 + Math.floor(i / 8) * 50 + 8, 25, 25))] }, made = fillGaps(gj, BOX);
  expect(made.length).toBeGreaterThan(100); expect(fillGaps(gj, BOX)).toEqual(made);
  for (const f of made) { const [x, y] = middle(f); expect(f.properties.filled).toBe(true); expect(x).toBeGreaterThan(-201); expect(x > 260 && x < 600 && y > 260 && y < 600).toBe(false); expect(Math.abs(((x + M + 45) % 90) - 45)).toBeGreaterThan(3.5); expect(Math.abs(((y + M + 45) % 90) - 45)).toBeGreaterThan(3.5); }
});
test('open country with a few roads stays open', () => { expect(fillGaps({ features: [road([[-700, 0], [700, 0]], 'primary'), road([[0, -700], [0, 700]])] }, BOX)).toEqual([]); });
test('without Overture the city is still there, and nothing is kept for the next time', () => {
  const said = [], r = fullHouses({ features: net(90) }, BOX, { open: () => { throw new Error('no network'); }, log: (x) => said.push(x) }); expect(r.whole).toBe(false); expect(r.added).toBe(0); expect(r.filled).toBeGreaterThan(100); expect(said[0]).toMatch(/WARNING Overture.*no network/);
});
test('tile numbers and a small PMTiles file', () => {
  expect([[0, 0, 0], [1, 0, 0], [1, 0, 1], [1, 1, 1], [1, 1, 0], [2, 0, 0]].map((a) => tileId(...a))).toEqual([0, 1, 2, 3, 4, 5]);
  const tile = Buffer.from('hello'), dir = zlib.gzipSync(Buffer.from([2, 1, 2, 1, 1, 5, 5, 1, 0])), h = Buffer.alloc(127), file = () => Buffer.concat([h, dir, tile, Buffer.from('world')]);   // tiles 1 and 3
  h.write('PMTiles'); h[7] = 3; h.writeBigUInt64LE(127n, 8); h.writeBigUInt64LE(BigInt(dir.length), 16); h.writeBigUInt64LE(BigInt(127 + dir.length), 56); h[97] = 2; h[98] = 1; h[101] = 1;
  const p = openPMTiles('x', (a, n) => file().subarray(a, a + n)); expect(p.tile(1, 0, 0).toString()).toBe('hello'); expect(p.tile(1, 1, 1).toString()).toBe('world'); expect(p.tile(1, 0, 1)).toBeNull(); expect(p.tile(1, 1, 0)).toBeNull();
});
test('the newest release is taken', () => { expect(newestOverture(() => '<Prefix>tiles/</Prefix><Prefix>tiles/2026-12-16.0/</Prefix><Prefix>tiles/2026-11-18.0/</Prefix>')).toMatch(/tiles\/2026-12-16\.0\/buildings\.pmtiles$/); expect(() => newestOverture(() => '')).toThrow(/no release/); });
test('the camera goes to the town when the point lies beside it, and stays when it is in it', () => {
  const town = Array.from({ length: 400 }, (_, i) => poly('building', 800 + (i % 20) * 20, 600 + Math.floor(i / 20) * 20, 14, 14)), at = cityMiddle({ features: town }, C), d = [(at[0] - C[0]) * kx, (at[1] - C[1]) * ky];
  expect(Math.hypot(d[0] - 1000, d[1] - 800)).toBeLessThan(300); const inside = ll([1000, 800]); expect(cityMiddle({ features: town }, inside)).toBe(inside);
});
test('one map.city becomes a flight and a 3D city; the words, sounds and overlays stay with the first', () => {
  const [a, b, c] = splitCities([{ use: 'map.city', place: 'Delhi', say: 'This is Delhi.', word: 'Delhi', time: 'sunset', sfx: 'whoosh', duration: 6 }, { use: 'text.title', text: 'x' }], false, true);
  expect([a.use, a.say, a.sfx, a.duration, a.n, a.time]).toEqual(['map.flight', 'This is Delhi.', 'whoosh', 6, 1, undefined]); expect([b.use, b.say, b.houses, b.end, b.time, b.street, b.n]).toEqual(['shot.city', undefined, 'all', 'air', 'sunset', 'india', 1]); expect(b._zoom).toEqual({ word: 'Delhi' }); expect(c.n).toBe(2);
});
test('"cities": "3d" opens the city only on a close zoom to a town, never for a country', () => {
  const uses = (s, all = true) => splitCities([s], all, false).map((x) => x.use);
  expect(uses({ use: 'map.place', place: 'Paris', close: 'city' })).toEqual(['map.flight', 'shot.city']); expect(uses({ use: 'map.place', place: 'Paris' })).toEqual(['map.place']); expect(uses({ use: 'map.place', place: 'India', close: 'city' })).toEqual(['map.place']);
  expect(uses({ use: 'map.country', place: 'India' })).toEqual(['map.country']); expect(uses({ use: 'map.place', place: 'Paris', close: 'city' }, false)).toEqual(['map.place']); expect(splitCities([{ use: 'shot.city', place: 'Paris' }], false, false)[0].houses).toBeUndefined();
});
test('wrong places are named, city states are towns', () => {
  expect(checkOrder({ use: 'map.city', place: 'Singapore' })).toBe(''); expect(checkOrder({ use: 'map.city', place: 'Delhi' })).toBe(''); expect(checkOrder({ use: 'map.city', place: [77.2, 28.6] })).toBe(''); expect(checkOrder({ use: 'map.city', place: 'India' })).toMatch(/is a country/); expect(checkOrder({ use: 'map.city', place: 'Qwxz' })).toMatch(/not known/); expect(checkOrder({ use: 'map.city', place: 'Paris', zoom3: 1 })).toMatch(/map\.city does not know zoom3/);
});
test('the credit names whose houses they are', () => { expect(buildingCredits([])).toEqual([]); expect(buildingCredits(['Google Open Buildings'])[0]).toMatch(/Overture Maps Foundation.*Google Open Buildings/); });
test('the flight hands over to the 3D city while it still moves, and lands softly everywhere else', () => {
  const key = (t, zoom, more = {}) => ({ t, zoom, center: [77.2, 28.6], pitch: 0, bearing: 0, ...more }), speed = (keys, t) => (flightAt(keys, t).zoom - flightAt(keys, t - 0.05).zoom) / 0.05;
  const on = [key(0, 5), key(3.5, 14.6, { flow: 2.3 })], stop = [key(0, 5), key(3.5, 14.6)];
  expect(flightAt(on, 3.5).zoom).toBeCloseTo(14.6, 3); expect(Math.abs(speed(on, 3.5) - 2.3)).toBeLessThan(0.15); expect(Math.abs(speed(on, 3.8) - 2.3)).toBeLessThan(0.05); expect(speed(stop, 3.5)).toBeLessThan(0.15); expect(speed(stop, 3.8)).toBe(0);
  for (let t = 0.1; t < 3.5; t += 0.1) expect(speed(on, t)).toBeLessThan(4.3);
});
test('from a far map the flight goes on from the camera there, from above another city it begins anew', () => {
  const keys = [{ t: 0, zoom: 5.5, center: [-74, 40.7] }, { t: 3.5, zoom: 14.6, center: [-74, 40.7], flow: 2.3 }], far = { t: 0, zoom: 4, center: [20, 30] };
  expect(joinFlight(far, keys)).toEqual([far, keys[1]]); expect(joinFlight({ t: 0, zoom: 15, center: [77.2, 28.6] }, keys)).toEqual(keys); expect(joinFlight({ t: 0, zoom: 15, center: [-73.9, 40.7] }, keys)[0].zoom).toBe(15);
});
test('the houses reach under the camera that looks from the side, the town itself stays the goal', () => {
  const start = { center: [77.22, 28.65], zoom: 14.8, pitch: 46, bearing: 20 }, one = (more) => expandShot({ use: 'shot.city', place: 'Delhi', houses: 'all', end: 'air', start, ...more }, 3.5).spec.objects[0], a = one({ flows: true }), b = one({});
  expect(a.city.point).toEqual(b.center); expect(a.center[1]).toBeLessThan(b.center[1]); expect(a.center[1]).toBeGreaterThan(28.65); expect(a.sat).toBe(1); expect(b.city.point).toBeUndefined();
  expect(expandShot({ use: 'shot.city', place: 'Delhi' }, 5).spec.objects[0].sat).toBeUndefined();   // old stories keep their colours
});
test('the way down into a city has no turns and no blur of its own, also in a story with a living camera', () => {
  const down = splitCities([{ use: 'map.city', place: 'Delhi', duration: 6.5 }]).find((s) => s.use === 'map.flight');
  expect(down.natural).toBe(false); expect(down.cameraRhythm).toBe('off');
});
