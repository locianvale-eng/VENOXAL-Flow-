// B11: OpenFreeMap vector tiles, with a tile made here (the encoder follows the Mapbox vector tile 2.1 layout)
import { test, expect } from 'bun:test';
import zlib from 'node:zlib';
import { cropToBox, readTile, tilesToGeoJSON, estimateHeight, fetchVector, tilesOf } from './lib/vectortiles.mjs';
import { fetchOSM } from './lib/osm.mjs';

const vi = (n) => { const o = []; do { o.push((n % 128) | (n > 127 ? 128 : 0)); n = Math.floor(n / 128); } while (n); return o; };
const len = (f, b) => [...vi(f * 8 + 2), ...vi(b.length), ...b], num = (f, n) => [...vi(f * 8), ...vi(n)], str = (f, s) => len(f, [...Buffer.from(s)]), zz = (n) => (n < 0 ? -2 * n - 1 : 2 * n);
function layer(name, features) {
  const keys = [], vals = [], idx = (a, v) => { let i = a.indexOf(v); if (i < 0) i = a.push(v) - 1; return i; };
  const fs = features.map(({ type, tags = {}, parts }) => {
    const t = Object.entries(tags).flatMap(([k, v]) => [...vi(idx(keys, k)), ...vi(idx(vals, v))]); let x = 0, y = 0; const g = [];
    for (const p of parts) { p.forEach(([a, b], i) => { if (i === 0) g.push(9); if (i === 1) g.push(((p.length - 1) << 3) | 2); g.push(zz(a - x), zz(b - y)); x = a; y = b; }); if (type === 3) g.push(15); }
    return len(2, [...len(2, t), ...num(3, type), ...len(4, g.flatMap(vi))]);
  });
  return len(3, [...num(15, 2), ...str(1, name), ...fs.flat(), ...keys.flatMap((k) => str(3, k)), ...vals.flatMap((v) => len(4, typeof v === 'string' ? str(1, v) : typeof v === 'boolean' ? num(7, +v) : num(5, v))), ...num(5, 4096)]);
}
const sq = (x, y, s) => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]], hole = (x, y, s) => sq(x, y, s).reverse();
export const TILE = Buffer.from([
  ...layer('building', [{ type: 3, tags: { render_height: 42, render_min_height: 0 }, parts: [sq(100, 100, 60), hole(120, 120, 10)] }, { type: 3, tags: { render_height: 0 }, parts: [sq(500, 500, 20)] },
    { type: 3, tags: { render_height: 9 }, parts: [sq(4090, 300, 40)] }, { type: 3, tags: { hide_3d: true }, parts: [sq(900, 900, 40)] }]),
  ...layer('transportation', [{ type: 2, tags: { class: 'primary' }, parts: [[[0, 0], [300, 40], [4096, 80]]] }, { type: 2, tags: { class: 'rail' }, parts: [[[0, 9], [30, 40]]] }, { type: 2, tags: { class: 'primary', brunnel: 'tunnel' }, parts: [[[0, 9], [30, 40]]] }]),
  ...layer('water', [{ type: 3, tags: { class: 'lake' }, parts: [sq(2000, 2000, 500)] }]), ...layer('landcover', [{ type: 3, tags: { class: 'grass' }, parts: [sq(3000, 100, 200)] }]),
]);
const FIVE = (h) => Buffer.from(layer('building', [{ type: 3, tags: { render_height: h }, parts: [sq(500, 500, 60)] }]));
const [T] = tilesOf([77.23, 28.65, 77.231, 28.651]);

test('B11: reads a tile, also when it is gzipped, with holes and values of every kind', () => {
  const t = readTile(zlib.gzipSync(TILE)); expect(Object.keys(t)).toEqual(['building', 'transportation', 'water', 'landcover']);
  expect(t.building.features[0].tags.render_height).toBe(42); expect(t.building.features[3].tags.hide_3d).toBe(true); expect(t.building.features[0].parts.length).toBe(2);
  expect(t.building.features[0].parts[0]).toEqual([...sq(100, 100, 60), [100, 100]]);
});
test('B11: buildings get a height, tile-edge copies and tunnels are left out, credit names both sources', () => {
  const g = tilesToGeoJSON([{ ...T, data: TILE }]), of = (k) => g.features.filter((f) => f.properties.kind === k);
  expect(of('building').map((f) => !!f.properties.estimated)).toEqual([false, true]); expect(of('building')[0].properties.height).toBe(42); expect(of('building')[1].properties.height).toBeGreaterThan(2.5);
  expect(of('building')[0].geometry.coordinates.length).toBe(2); expect(of('road')).toHaveLength(1); expect(of('road')[0].properties.highway).toBe('primary'); expect(of('rail')).toHaveLength(1); expect(of('water')).toHaveLength(1); expect(of('park')).toHaveLength(1);
  const [lon, lat] = of('building')[0].geometry.coordinates[0][0]; expect(Math.abs(lon - 77.23)).toBeLessThan(0.03); expect(Math.abs(lat - 28.65)).toBeLessThan(0.03);
  expect(g.attribution).toMatch(/OpenStreetMap contributors.*OpenFreeMap/);
});
test('B11: estimated heights follow the kind and the footprint and stay the same', () => {
  expect(estimateHeight({ type: 'garage', seed: 1 })).toBeLessThan(5); expect(estimateHeight({ type: 'apartments', seed: 1 })).toBeGreaterThan(12); expect(estimateHeight({ areaM2: 20, seed: 3 })).toBeLessThan(estimateHeight({ areaM2: 1000, seed: 3 })); expect(estimateHeight({ areaM2: 90, seed: 5 })).toBe(estimateHeight({ areaM2: 90, seed: 5 }));
});
test('B11: vector tiles come first; Overpass is the fallback; both blocked says what to allow', () => {
  const get = (u) => (u.endsWith('/planet') ? Buffer.from(JSON.stringify({ tiles: ['https://x/{z}/{x}/{y}.pbf'] })) : TILE), box = [77.23, 28.65, 77.231, 28.651], n = 2 ** T.z, lonOf = (x) => (x / n) * 360 - 180, latOf = (y) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI, tileBox = [lonOf(T.x) + 1e-6, latOf(T.y + 1) + 1e-6, lonOf(T.x + 1) - 1e-6, latOf(T.y) - 1e-6], no = () => { throw new Error('403'); }, log = () => {};
  expect(fetchOSM(tileBox, ['buildings'], { vector: (b, l) => fetchVector(b, l, get), overpass: no, log }).features).toHaveLength(2);
  const way = { type: 'way', id: 1, tags: { building: 'yes' }, geometry: [[0, 0], [0, 1e-4], [1e-4, 1e-4], [0, 0]].map(([lon, lat]) => ({ lon, lat })) };
  const f = fetchOSM(box, ['buildings'], { vector: no, overpass: () => ({ elements: [way] }), log }).features[0]; expect(f.properties.estimated).toBe(true); expect(f.properties.height).toBeGreaterThan(2);
  expect(() => fetchOSM(box, ['buildings'], { vector: no, overpass: no, log })).toThrow(/Allow tiles.openfreemap.org/);
  expect(() => fetchVector([0, 0, 5, 5], ['roads'], get)).toThrow(/too large/);
});
test('B11: 5 m is what the tiles say when nobody knows the height, so it is estimated; shapes far outside the box are left out', () => {
  const sq = (h) => tilesToGeoJSON([{ ...T, data: FIVE(h) }]).features[0].properties; expect(sq(5).estimated).toBe(true); expect(sq(6)).toMatchObject({ height: 6 }); expect(sq(6).estimated).toBeUndefined();
  const at = (x) => ({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[x, 0], [x + 0.001, 0], [x, 0.001], [x, 0]]] } }), line = { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[-1, 0.005], [1, 0.005]] } };
  expect(cropToBox({ features: [at(0.005), at(0.0112), at(0.05), line] }, [0, 0, 0.01, 0.01]).features).toHaveLength(3);
});
