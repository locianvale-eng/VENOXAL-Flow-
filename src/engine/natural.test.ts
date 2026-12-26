import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { kick, KICK_LEN } from './kick';
import { breathing, gapOf, naturalKeys, naturalSpec, stagger, TOP_SPEED, zoomSeconds } from './natural';
import { planMap } from './scenes/mapScene';
import { readMapsWith } from './scenes/places';
import { checkOrder, expandScene } from './scenes/presets';

readMapsWith(async (r) => JSON.parse(fs.readFileSync(new URL(`../../public/maps/${r}`, import.meta.url), 'utf8')));
const path = async (o: any, dur: number, base: any) => { const p = await planMap(expandScene(o, dur, { seed: 3, ...base }), 1080, 1920, dur), z: number[] = []; for (let t = 0; t <= dur; t += 1 / 30) z.push(p.cam(t).zoom); return { top: Math.max(...z.slice(1).map((v, i) => Math.abs(v - z[i]) * 30)), end: z.at(-1)! }; };

test('a zoom takes as long as its size asks for', () => {
  assert.equal(zoomSeconds(1), 0.85); assert.ok(Math.abs(zoomSeconds(3) - 1.55) < 1e-9); assert.ok(zoomSeconds(8) > zoomSeconds(3) + 1.5);
  const k = naturalKeys([{ t: 0, center: [0, 0], zoom: 2 }, { t: 1, center: [0, 0], zoom: 8 }, { t: 6, center: [0, 0], zoom: 8.2 }] as any, 8);
  assert.ok(k[1].t > 2.5 && k[1].dur === k[1].t, 'a big zoom arrives later'); assert.ok(k[2].t === 6 && k[2].dur! < 0.8, 'a small one is short');
});
test('no move is faster than the limit, and every camera still arrives', async () => {
  for (const o of [{ use: 'map.country', place: 'Luxembourg' }, { use: 'map.place', place: 'Istanbul', close: 'city' }, { use: 'map.skydive', place: 'Paris' }, { use: 'map.flight', keys: [{ place: 'Mumbai', width: 2e5 }, { place: 'Dubai', width: 2e5 }] }]) {
    const old = await path(o, 8, {}), now = await path(o, 8, { natural: true }), slow = await path(o, 8, { natural: true, motion: 'calm' });
    assert.ok(now.top <= TOP_SPEED * 1.03, `${o.use}: ${now.top}`); assert.ok(slow.top <= TOP_SPEED * 1.03, `${o.use} calm: ${slow.top}`); assert.ok(Math.abs(now.end - old.end) < 0.9, `${o.use} ends at ${now.end}, before ${old.end}`);
  }
});
test('a kick with its own length starts at 0, never turns back and ends at 1', () => {
  for (const len of [0.6, 1.2, 3.4]) for (const gap of [0.8, 2, 5]) { let last = 0; for (let t = 0; t < 8; t += 0.02) { const k = kick(t, gap, false, len); assert.ok(k >= last - 1e-9); last = k; } assert.equal(last, 1); }
  assert.equal(kick(0.7, 2), kick(0.7, 2, false, KICK_LEN));
});
test('things that came together come 90 to 220 ms apart, unevenly, the same way every time', () => {
  const make = () => ({ scene: 'map', natural: true, seed: 5, highlights: ['Spain', 'France', 'Italy', 'Austria'].map((place) => ({ place, t: 1 })), pins: [{ at: 'Rome', t: 3 }] }), a = naturalSpec(make()), t = a.highlights.map((h: any) => h.t), g = t.slice(1).map((x: number, i: number) => x - t[i]);
  assert.equal(t[0], 1); assert.ok(g.every((x: number) => x >= 0.09 && x <= 0.22)); assert.ok(new Set(g.map((x: number) => x.toFixed(3))).size > 1); assert.equal(a.pins[0].t, 3);
  assert.deepEqual(naturalSpec(make()), a); assert.equal(stagger(a), 0); assert.ok(new Set(a.highlights.map((h: any) => h.enter)).size > 1); assert.ok(gapOf(1, 1) > 0.1);
});
test('without the field nothing changes', () => {
  const o = { use: 'map.country', place: 'India' }; assert.equal('natural' in expandScene(o, 5), false); assert.equal(expandScene(o, 5, { natural: true }).cameraRhythm, 'kick'); assert.equal(expandScene({ ...o, natural: false }, 5, { natural: true }).cameraRhythm, undefined);
  const s = { scene: 'map', highlights: [{ place: 'Spain', t: 1 }, { place: 'France', t: 1 }] }; assert.deepEqual(naturalSpec(structuredClone(s)), s); assert.match(checkOrder({ ...o, natural: 'yes' }), /true or false/);
  assert.deepEqual(breathing(0, 4), { z: 0, x: 0, y: 0, b: 0, p: 0 });
});
