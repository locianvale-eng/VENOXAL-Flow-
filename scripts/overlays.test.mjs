import { test, expect } from 'bun:test';
import { elastic, backOut, resample, sampleLine, metresPerPixel } from '../src/engine/mapOverlays.ts';

test('elastic/backOut easing: endpoints exact, overshoot present', () => {
  expect(elastic(0)).toBe(0); expect(elastic(1)).toBe(1);
  expect(Math.max(...Array.from({ length: 100 }, (_, i) => elastic(i / 99)))).toBeGreaterThan(1.05);
  expect(backOut(1)).toBeCloseTo(1, 6); expect(Math.max(...Array.from({ length: 100 }, (_, i) => backOut(i / 99)))).toBeGreaterThan(1.1);
});
test('resample keeps endpoints and is evenly spaced', () => {
  const r = resample([[0, 0], [10, 0], [10, 10]], 21);
  expect(r[0]).toEqual([0, 0]); expect(r[20][0]).toBeCloseTo(10); expect(r[20][1]).toBeCloseTo(10);
  const d = r.slice(1).map((p, i) => Math.hypot(p[0] - r[i][0], p[1] - r[i][1]));
  expect(Math.max(...d) - Math.min(...d)).toBeLessThan(1e-6);
});
test('sampleLine covers every vertex; metresPerPixel from a linear projection', () => {
  const s = sampleLine([[0, 0], [5, 5], [10, 0]], true, 4); expect(s.length).toBe(9); expect(s[4]).toEqual([5, 5]);
  const proj = (p) => [p[0] * 100, -p[1] * 100]; // 100 px per degree
  expect(metresPerPixel(proj, [0, 0])).toBeCloseTo(1113.2, 0);
});

import { buildQuery, toGeoJSON, joinRings, ringArea, inRing } from './lib/osm.mjs';
test('osm: query, ring joining, overpass json -> geojson', () => {
  expect(buildQuery([-63.7, 44.6, -63.5, 44.7], ['buildings'])).toContain('way["building"](44.6,-63.7,44.7,-63.5)');
  expect(() => buildQuery([0, 0, 1, 1], ['nope'])).toThrow(/unknown/);
  const rings = joinRings([[[0, 0], [1, 0]], [[1, 1], [1, 0]], [[1, 1], [0, 1]], [[0, 1], [0, 0]]]);
  expect(rings.length).toBe(1); expect(ringArea(rings[0])).toBeCloseTo(1);
  expect(inRing([0.5, 0.5], rings[0])).toBe(true); expect(inRing([2, 2], rings[0])).toBe(false);
  const g = toGeoJSON({ elements: [
    { type: 'way', id: 1, tags: { building: 'yes', 'building:levels': '3' }, geometry: [{ lon: 0, lat: 0 }, { lon: 1, lat: 0 }, { lon: 1, lat: 1 }, { lon: 0, lat: 0 }] },
    { type: 'way', id: 2, tags: { highway: 'primary' }, geometry: [{ lon: 0, lat: 0 }, { lon: 1, lat: 1 }] },
    { type: 'relation', id: 3, tags: { natural: 'water' }, members: [{ role: 'outer', geometry: [{ lon: 0, lat: 0 }, { lon: 2, lat: 0 }, { lon: 2, lat: 2 }] }, { role: 'outer', geometry: [{ lon: 2, lat: 2 }, { lon: 0, lat: 2 }, { lon: 0, lat: 0 }] }] }] });
  expect(g.features.map((f) => `${f.properties.kind}:${f.geometry.type}`)).toEqual(['building:Polygon', 'road:LineString', 'water:MultiPolygon']);
  expect(g.features[0].properties.levels).toBe(3); expect(g.attribution).toContain('ODbL');
});
