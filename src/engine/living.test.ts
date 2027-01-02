import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseKicks, planKicks } from './kick';
import { TURN_MAX, livingTurn, livingTurns, runOn, shiftOf, speedAt } from './living';
import { despike } from './mapTerrain';

const plan = (seed: number, living = true) => chooseKicks(planKicks([], 20, { seed }), { seed, tilt: true, living, pitch: () => 0, safe: () => true });
const turnOf = (seed: number) => { const m = plan(seed), t = livingTurns(m, 20, { seed }); return (x: number) => livingTurn(t, x); };

test('the map turns nearly all the time, to and fro, and never far from its heading', () => {
  let moving = 0, all = 0, way = 0; for (let seed = 1; seed <= 12; seed++) { const b = turnOf(seed); for (let t = 0; t < 20; t += 0.05) { const v = (b(t + 0.05) - b(t)) / 0.05; all++; if (Math.abs(v) > 0.5) moving++; way += Math.abs(v) * 0.05; assert.ok(Math.abs(b(t)) <= TURN_MAX + 1.5, `seed ${seed}, ${t}: ${b(t)}`); } }
  assert.ok(moving / all > 0.8, `turning ${moving / all}`); const perMinute = way / 12 / 20 * 60; assert.ok(perMinute > 200 && perMinute < 480, `${perMinute} degrees a minute`);
});
test('the turning is smooth: no jump of the speed', () => {
  for (let seed = 1; seed <= 8; seed++) { const b = turnOf(seed), d = 1 / 30; let last = 0; for (let t = d; t < 20; t += d) { const v = (b(t) - b(t - d)) / d; assert.ok(Math.abs(v - last) < 2.6, `seed ${seed} at ${t.toFixed(2)}: ${last} -> ${v}`); last = v; } assert.equal(b(0), 0); }
});
test('what is spoken about wins: no turn that would push it out', () => {
  const m = plan(3), t = livingTurns(m, 20, { seed: 3, safe: (b) => Math.abs(b) < 4 }); for (let x = 0; x < 20; x += 0.1) assert.ok(Math.abs(livingTurn(t, x)) < 5.5, `${x}: ${livingTurn(t, x)}`);
});
test('living scenes zoom more often, old ones move as before', () => {
  const n = (living: boolean) => { let k = 0; for (let s = 1; s <= 20; s++) k += plan(s, living).filter((m) => m.kind === 'push' || m.kind === 'pull').length; return k; }; assert.ok(n(true) > n(false) * 1.2, `${n(true)} against ${n(false)}`);
  assert.deepEqual(plan(5, false), chooseKicks(planKicks([], 20, { seed: 5 }), { seed: 5, tilt: true, pitch: () => 0, safe: () => true }));
});
test('the speed of the scene before runs on and fades', () => {
  const cam = (t: number) => ({ lon: 10 + t, lat: 5, zoom: 6 + 0.5 * t, pitch: 20, bearing: -3 * t }), v = speedAt(cam, 4); assert.ok(Math.abs(v.zoom - 0.5) < 1e-6 && Math.abs(v.bearing + 3) < 1e-6);
  const c = cam(4), a = runOn(c, v, 0.01); assert.ok(Math.abs((a.zoom - c.zoom) / 0.01 - 0.5) < 0.01); assert.deepEqual(runOn(c, v, 1.3), c); assert.deepEqual(runOn(c, undefined, 0.2), c);
});
test('the blur matrix takes every corner to its place', () => {
  const from: [number, number][] = [[0, 0], [100, 0], [0, 100], [100, 100]], to: [number, number][] = [[5, 2], [110, 4], [-3, 96], [104, 109]], m = shiftOf(from, to)!; from.forEach(([x, y], i) => { const w = m[6] * x + m[7] * y + m[8]; assert.ok(Math.hypot((m[0] * x + m[1] * y + m[2]) / w - to[i][0], (m[3] * x + m[4] * y + m[5]) / w - to[i][1]) < 1e-6); });
});
test('heights: a single wrong dot goes, a steep real mountain stays', () => {
  const size = 32, flat = new Float32Array(size * size).fill(4); flat[16 * size + 16] = 1575; flat[16 * size + 14] = 1277; despike(flat, size, 152); assert.ok(Math.max(...flat) < 10);
  const hill = new Float32Array(size * size).map((_, i) => Math.max(0, 2000 - 130 * Math.hypot((i % size) - 16, Math.floor(i / size) - 16))), same = hill.slice(); despike(hill, size, 152); assert.deepEqual(hill, same);
});
