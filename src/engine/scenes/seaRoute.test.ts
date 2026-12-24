import test from 'node:test';
import assert from 'node:assert/strict';
import { geoContains } from 'd3-geo';
import { GRID_H, GRID_W, seaGrid, seaRoute, spread, type LL } from './seaRoute';
import { countriesAt } from './places';

/** the same half-degree land grid the browser draws, by scanline over the rings */
function landGrid(): Uint8Array {
  const g = new Uint8Array(GRID_W * GRID_H);
  for (const f of countriesAt('low')) { const m = f.geometry as any, polys = m.type === 'Polygon' ? [m.coordinates] : m.coordinates;
    for (const rings of polys) for (let y = 0; y < GRID_H; y++) { const lat = 90 - (y + 0.5) / 2, xs: number[] = []; for (const r of rings) for (let i = 1; i < r.length; i++) { const [a, b] = [r[i - 1], r[i]]; if (a[1] > lat !== b[1] > lat) xs.push(a[0] + ((lat - a[1]) / (b[1] - a[1])) * (b[0] - a[0])); } xs.sort((a, b) => a - b); for (let i = 0; i + 1 < xs.length; i += 2) for (let x = Math.ceil((xs[i] + 180) * 2 - 0.5); x < (xs[i + 1] + 180) * 2 - 0.5; x++) if (x >= 0 && x < GRID_W) g[y * GRID_W + x] = 1; } }
  return g;
}
const land = landGrid(), overLand = (l: LL[]) => l.slice(3, -3).filter((p) => { const x = ((p[0] + 540) % 360) - 180; return countriesAt('low').some((f) => geoContains(f as never, [x, p[1]])); }).length;

test('ships go round Africa when the Suez canal is closed and through it when open', () => {
  const closed = seaRoute(seaGrid(land, false), [-9.1, 38.7], [75.8, 11.3])!, open = seaRoute(seaGrid(land, true), [-9.1, 38.7], [75.8, 11.3])!;
  assert.ok(Math.min(...closed.map((p) => p[1])) < -33, 'goes below the Cape'); assert.ok(Math.min(...open.map((p) => p[1])) > 0, 'uses Suez');
  assert.deepEqual(closed[0], [-9.1, 38.7]); assert.ok(overLand(spread(closed, 72)) <= 2, 'stays on the sea');
});
test('ships cross the Pacific over the date line, and inland towns give no route', () => {
  const l = seaRoute(seaGrid(land), [139.8, 35.5], [-122.5, 37.7])!; assert.ok(Math.max(...l.map((p) => p[0])) > 180 || Math.min(...l.map((p) => p[0])) < -180);
  assert.equal(seaRoute(seaGrid(land), [77.2, 28.6], [103.8, 1.3]), null); assert.equal(spread(l, 10).length, 11);
});
