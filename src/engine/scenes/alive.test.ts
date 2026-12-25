import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aliveProblem, aliveThing, aliveMap, cellAt, groundCells, leaving, LEAVE, puff, rnd, smoke, snowfall, sway } from './alive';
import { checkOrder } from './presets';

/** writes down what is drawn */
function pen() { const log: string[] = []; const ctx: any = new Proxy({ globalAlpha: 1 } as any, { get: (o, k: string) => (k in o ? o[k] : (...a: any[]) => { log.push(k + a.filter((x) => typeof x === 'number').map((x) => x.toFixed(3)).join()); }), set: (o, k: string, v) => { o[k] = v; return true; } }); return { ctx, log }; }

test('alive: the same moment always looks the same, another seed differently', () => {
  const draw = (seed: number, t: number) => { const { ctx, log } = pen(); puff(ctx, 100, 100, 50, t, true, seed); snowfall(ctx, 1080, 1920, t, 0.5, seed); return log.join('|'); };
  assert.equal(draw(3, 0.4), draw(3, 0.4)); assert.notEqual(draw(3, 0.4), draw(4, 0.4)); assert.notEqual(draw(3, 0.4), draw(3, 0.5));
  assert.deepEqual(sway(2.5, 9), sway(2.5, 9)); const r = Array.from({ length: 2000 }, (_, i) => rnd(i, 3, 5)), m = r.reduce((a, b) => a + b) / r.length; assert.ok(m > 0.47 && m < 0.53 && Math.min(...r) >= 0 && Math.max(...r) < 1);
});
test('alive: the movement is small, never jumps and never stands still for long', () => {
  for (const sea of [false, true]) { let still = 0, longest = 0; for (let i = 1; i < 60 * 20; i++) { const a = sway((i - 1) / 60, 5, 1, sea), b = sway(i / 60, 5, 1, sea), d = Math.abs(b.rot - a.rot); assert.ok(Math.abs(b.rot) < 0.05 && d < 0.004); still = d < 1e-5 ? still + 1 : 0; longest = Math.max(longest, still); } assert.ok(longest < 15); }
});
test('alive: it leaves with a small stretch, then it is gone', () => { assert.deepEqual(leaving(-1), { k: 1, a: 1 }); assert.ok(leaving(LEAVE * 0.25).k > 1.05); assert.equal(leaving(LEAVE).a, 0); });
test('alive: nothing before it touches the ground, nothing after the dust has settled, no smoke before the fire', () => {
  for (const t of [-1, 0, 2]) { const { ctx, log } = pen(); puff(ctx, 0, 0, 10, t, true, 1); assert.equal(log.length, 0); }
  const { ctx, log } = pen(); smoke(ctx, 0, 0, 10, -0.5, 1); assert.ok(!log.some((x) => x.startsWith('drawImage')));
});
test('alive: clouds and waves stay at their place on the ground when the camera comes nearer', () => {
  const at = (ppd: number) => groundCells({ ppd, cam: { lat: 0 } } as any, [0, -5, 10, 5], 100), a = at(100), b = at(104), key = (c: any) => `${c.o},${c.i},${c.j}`, of = new Map(b.map((c) => [key(c), c]));
  for (const c of a) { const d = of.get(key(c)); if (d) { assert.deepEqual(cellAt(c, 0.5, 0.5), cellAt(d, 0.5, 0.5)); assert.ok(Math.abs(c.a - d.a) < 0.15); } } assert.ok(a.length > 10 && a.some((c) => of.has(key(c))));
});
test('alive: options are checked, with words that help', () => {
  assert.equal(aliveProblem(true, true), ''); assert.match(aliveProblem({ rain: 1 }, true), /rain.*clouds/); assert.match(aliveProblem('yes', false), /true, false/); assert.equal(aliveThing(false, 1), null); assert.equal(aliveMap({ snow: 1 })!.snow, 1);
  assert.match(checkOrder({ use: 'map.place', place: 'Paris', alive: { fog: 1 } } as any) ?? '', /fog/);
});
