import test from 'node:test';
import assert from 'node:assert/strict';
import { boxAround, pieceKeys, pieceOf, worldPiece } from '../earthData';
import { checkElements } from './elementList';
import { photoYears, seaFallen, yearsAt } from './earthFx';

test('a piece of the web map covers its box with at most 8 x 8 tiles, also over the date line', () => {
  for (const b of [[95, -10, 125, 12], [170, -25, 195, -10], [-190, 40, -150, 60], [7.6, 45.9, 7.9, 46.1]] as [number, number, number, number][]) {
    const p = pieceOf('gebco', b, 8), k = 2 ** p.z; assert.ok(p.n <= 8 && p.x0 / k <= (b[0] + 180) / 360 + 1e-9 && (p.x0 + p.n) / k >= (b[2] + 180) / 360 - 1e-9, String(b));
    for (const key of pieceKeys(p)) { const [, z, x, y] = key.split('/').map(Number); assert.ok(x >= 0 && x < 2 ** z && y >= 0 && y < 2 ** z, key); } }
  assert.equal(new Set(pieceKeys(worldPiece('gebco'))).size, 64);
  const far = boxAround([[-100, -80, 200, 80], [100, -10, 110, 5], [104, -6, 108, 0]]); assert.ok(far[2] - far[0] <= 12.01 && far[0] <= 104 && far[2] >= 108);
});
test('drain: starts full, ends at the asked depth, comes back with until', () => {
  const e = { t: 1, dur: 3, to: 120, until: 6 }; assert.equal(seaFallen(e, 1), 0); assert.ok(Math.abs(seaFallen(e, 4.1) - 120) < 1e-9); assert.equal(seaFallen(e, 7.1), 0);
  assert.ok(seaFallen({ t: 0, dur: 4 }, 1.6) < 1200, 'the shelf first'); assert.equal(seaFallen({ t: 0, dur: 4 }, 5), 11000);
  assert.match(checkElements('map', [{ type: 'drain', to: 20000 }]), /1 to 11000/); assert.equal(checkElements('map', [{ type: 'drain', to: 120 }]), '');
});
test('photos: years share the time, a spoken word fixes one; wrong years are refused', () => {
  const l = photoYears({ t: 1, dur: 6, years: [1986, 2000, 2023] }, 9); assert.deepEqual(l.map((y) => +y.t.toFixed(2)), [1, 3, 5]);
  const w = photoYears({ t: 0, years: [1986, { year: 2000, t: 4 }, 2010, 2020] }, 10); assert.equal(w[1].t, 4); assert.ok(w[2].t > 4 && w[3].t > w[2].t && w[3].t < 10);
  assert.deepEqual(yearsAt(l, 2.9), { a: 0, b: 0, k: 0 }); const mid = yearsAt(l, 3.2); assert.ok(mid.a === 0 && mid.b === 1 && mid.k > 0 && mid.k < 1);
  assert.match(checkElements('map', [{ type: 'photos', years: [1960] }]), /1984/); assert.equal(checkElements('map', [{ type: 'photos', years: [1990, { year: 2020 }] }]), '');
});
