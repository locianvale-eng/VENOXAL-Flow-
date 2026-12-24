import assert from 'node:assert/strict';
import { unknownPlaces } from './mapNames';
import test from 'node:test';
import { resolvePlace } from './places';
import { REGIONS } from './regions';

const near = (name: string, lon: number, lat: number, label = name) => {
  const p = resolvePlace(name, 'point'); assert.equal(p.name, label);
  if (p.lonLat[0] || p.lonLat[1]) assert.ok(Math.abs(p.lonLat[0] - lon) < 8 && Math.abs(p.lonLat[1] - lat) < 8, `${name} is at ${p.lonLat}`);
  return p;
};
test('names a video needs are known and written the way they were asked for', () => {
  near('Copenhagen', 12.6, 55.7); near('Nuuk', -51.7, 64.2); near('Longyearbyen', 15.6, 78.2); near('Mecca', 39.8, 21.4); near('Leh', 77.6, 34.2);
  assert.equal(near('Mount Everest', 86.9, 28).kind, 'point'); assert.equal(near('Sahara', 12, 23).kind, 'region'); assert.equal(near('Himalaya', 84, 30).kind, 'region');
  assert.equal(near('Tibet', 88, 31).kind, 'state'); assert.equal(near('arctic ocean', 0, 84, 'Arctic Ocean').water, true);
});
test('small towns never take the name of a country or a big city', () => {
  assert.equal(resolvePlace('Georgia').kind, 'country'); near('Paris', 2.35, 48.86); near('London', -0.12, 51.5); near('Cairo', 31.2, 30); near('Moscow', 37.6, 55.75); near('Athens', 23.7, 38); near('Leh', 77.6, 34.2);
});
test('every region has a place and a usable outline', () => {
  for (const g of REGIONS) { const p = resolvePlace(g.name); assert.ok(Math.abs(g.at[1]) <= 90, g.name); if (g.ring) assert.ok(p.feature, `${g.name} -> ${p.kind}`); }
});
test('small countries and islands the border file leaves out are known', () => {
  near('Maldives', 73.3, 3.2); near('Tuvalu', 178.7, -7.9); near('Tahiti', -149.4, -17.7); near('Java', 110, -7.3); near('Falkland Islands', -59, -52); near('Socotra', 53.9, 12.5); assert.equal(resolvePlace('Hawaii').kind, 'state');
});

test('continents are places; wrong names of a scene are listed all at once', () => {
  assert.equal(resolvePlace('Africa').kind, 'region'); assert.equal(resolvePlace('Europe').kind, 'region'); assert.equal(resolvePlace('South Africa').kind, 'country');
  const bad = unknownPlaces({ scene: 'map', camera: [{ t: 0, fit: 'Afrika Land' }, { t: 1, fit: 'India' }], pins: [{ at: 'Qwertyville' }] } as never); assert.equal(bad.length, 2); assert.match(bad[0], /Afrika Land/);
});
