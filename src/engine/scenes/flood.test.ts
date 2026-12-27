import assert from 'node:assert/strict';
import test from 'node:test';
import { damBreak, drainage, riverReach, seaReach, shrink, waveTime } from './flood';

const make = (w: number, f: (x: number, y: number) => number) => Float32Array.from({ length: w * w }, (_, i) => f(i % w, (i / w) | 0));
test('a higher sea stops at a ridge until it is over it', () => {
  const w = 20, h = make(w, (x) => (x < 4 ? -30 : x === 10 ? 25 : x > 10 ? 5 : 10)), F = seaReach(h, w, Uint8Array.from(h, (v) => (v < 0 ? 1 : 0)));
  assert.equal(F[5 * w + 7], 10); assert.equal(F[5 * w + 15], 25, 'low land behind the ridge only after 25 m'); assert.ok(F[5 * w + 2] <= 0);
});
test('water runs down to the edge, the river rises only in its own valley', () => {
  // two valleys that run south, a ridge between them
  const w = 60, h = make(w, (x, y) => 100 - y + Math.min(Math.abs(x - 15), Math.abs(x - 45)) * 3), { to, many } = drainage(h, w); assert.ok(many[57 * w + 15] > 1000); let i = 5 * w + 20; while (to[i] >= 0) i = to[i]; assert.equal((i / w) | 0, w - 1);
  const ref = riverReach(h, w, 30 * w + 16); const under = (x: number, y: number, rise: number) => ref[y * w + x] + rise > h[y * w + x]; assert.ok(under(16, 30, 6)); assert.ok(!under(20, 30, 6)); assert.ok(under(20, 30, 25)); assert.ok(!under(45, 30, 25), 'the other valley stays dry');
});
test('a tsunami needs distance / root(g depth), and goes around land', () => {
  const w = 80, cell = 10000, h = make(w, () => -4000), T = waveTime(h, w, () => cell, 40 * w + 10), v = Math.sqrt(9.81 * 4000) * 3.6;
  assert.ok(Math.abs(T[40 * w + 70] - 600 / v) < 0.03, `${T[40 * w + 70]} h`); const diag = T[(40 + 30) * w + 40]; assert.ok(Math.abs(diag - (Math.hypot(30, 30) * 10) / v) < 0.05, 'round, not a diamond');
  const wall = make(w, (x, y) => (x === 40 && y > 5 ? 100 : -4000)), U = waveTime(wall, w, () => cell, 40 * w + 10); assert.ok(U[40 * w + 70] > T[40 * w + 70] * 1.3); assert.equal(U[40 * w + 40], 1e6);
  const R = waveTime(h, w, () => cell, 40 * w + 2, true); assert.ok(R[40 * w + 78] < 0.1, 'around the Earth');
});
test('a broken dam: the lake lies behind it, the water comes later the farther away, none is invented', () => {
  const w = 96, cell = 100, h = make(w, (x, y) => 200 - y * 0.8 + Math.max(0, Math.abs(x - 48) - 3) * 12), r = damBreak(h, w, cell, 40 * w + 48, 40, 1);
  assert.equal(r.come[38 * w + 48], 0, 'lake'); const a = r.come[55 * w + 48], b = r.come[80 * w + 48]; assert.ok(a > 0 && a < b && b < 1, `${a} ${b}`); assert.equal(r.come[70 * w + 80], 1e6, 'the hills stay dry');
  assert.ok(r.level[55 * w + 48] - h[55 * w + 48] < 40); assert.deepEqual(damBreak(h, w, cell, 40 * w + 48, 40, 1).come, r.come);
});
test('a smaller grid keeps the valley', () => { const h = make(8, (x) => (x === 3 ? 0 : 100)); assert.equal(shrink(h, 8, 4, true)[1], 0); assert.equal(shrink(h, 8, 4, false)[1], 50); });
