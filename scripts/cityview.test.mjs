import { test, expect } from 'bun:test';
import { cityProblem, streetKeys, streetView } from './lib/cityview.mjs';

const C = [10, 50], kx = 111320 * Math.cos((50 * Math.PI) / 180), ll = ([x, y]) => [C[0] + x / kx, C[1] + y / 110574];
const box = (x, y, w, h, height = 15) => ({ properties: { kind: 'building', height }, geometry: { type: 'Polygon', coordinates: [[[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]].map(ll)] } });
const road = (pts, highway = 'residential') => ({ properties: { kind: 'road', highway }, geometry: { type: 'LineString', coordinates: pts.map(ll) } });
// a street from south to north with houses on both sides and a tower at its north end; a second one that a house blocks
const town = { features: [road([[0, -200], [0, 0]]), road([[0, 0], [0, 200]]), road([[300, -200], [300, 200]], 'primary'), box(290, -10, 20, 20), ...Array.from({ length: 20 }, (_, i) => [box(-28, -200 + i * 20, 18, 18), box(10, -200 + i * 20, 18, 18)]).flat(), box(-20, 300, 40, 40, 180)] };

test('the camera finds the free street with houses on both sides and looks at the tower', () => {
  const v = streetView(town, C); expect(v.highway).toBe('residential'); expect(Math.min(v.heading, 360 - v.heading)).toBeLessThan(1); expect(Math.abs((v.at[0] - C[0]) * kx)).toBeLessThan(1); expect(streetView(town, C)).toEqual(v);
});
test('the keys "over" and "in" stand on the axis of the street, higher and then low', () => {
  const spec = { camera: [{ t: 0, map: {} }, { t: 3, street: 'over' }, { t: 6, street: 'in' }] }; streetKeys(spec, town, C); const [, a, b] = spec.camera;
  expect(a.orbit.azimuth).toBe(b.orbit.azimuth); expect(a.orbit.elevation).toBeGreaterThan(20); expect(Math.abs(b.orbit.elevation)).toBeLessThan(5); expect(a.street).toBeUndefined();
  const none = { camera: [{ t: 0, street: 'in' }] }; streetKeys(none, { features: [] }, C); expect(none.camera[0].orbit.elevation).toBeGreaterThan(10);   // no street: stays in the air
});
test('a place without houses gives a clear message', () => { expect(cityProblem({ features: [] })).toMatch(/only 0 buildings/); expect(cityProblem(town)).toBe(''); });
