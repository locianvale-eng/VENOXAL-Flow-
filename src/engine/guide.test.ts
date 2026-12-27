import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { badGuide, busiest, comfortWarp, continentOf, guideOn, readSeconds, steps, turnsBack, warped, wordsFor } from './guide';
import { guideScene } from './guidePlan';
import { readMapsWith } from './scenes/places';
import { expandScene } from './scenes/presets';

const cam = (z: (t: number) => number) => (t: number) => ({ lon: 0, lat: 0, zoom: z(t), pitch: 0, bearing: 0 });
readMapsWith(async (rel) => JSON.parse(fs.readFileSync(`public/maps/${rel}`, 'utf8')));

test('the field: true, false or parts; anything else is named', () => {
  assert.equal(badGuide(undefined) + badGuide(true) + badGuide({ star: false }), ''); assert.match(badGuide({ stars: false }), /"stars"/); assert.match(badGuide('yes'), /true, false/);
  assert.equal(guideOn({ star: false }, 'star'), false); assert.equal(guideOn({ star: false }, 'read'), true); assert.equal(guideOn(undefined, 'read'), false);
});
test('comfort: too much in 2 s is spread out, start and end stay', () => {
  const z = (t: number) => 2 + 9 * Math.max(0, Math.min(1, (t - 1) / 1.6)), s = steps(cam(z), 8), before = busiest(s).load; assert.ok(before > 8.5);
  const w = comfortWarp(s, { dur: 8 })!; assert.ok(w); assert.deepEqual([w[0], w.at(-1)], [[0, 0], [8, 8]]); for (let i = 1; i < w.length; i++) assert.ok(w[i][0] >= w[i - 1][0] && w[i][1] >= w[i - 1][1]);
  const after = busiest(steps(cam((t) => z(warped(w, t))), 8)).load; assert.ok(after < before * 0.85, `${before} -> ${after}`);
});
test('comfort: a calm camera is left alone, moving parts keep their time', () => {
  assert.equal(comfortWarp(steps(cam((t) => 3 + t * 0.2), 6), { dur: 6 }), null);
  const s = steps(cam((t) => (t < 4 ? 3 : 3 + 9 * Math.min(1, (t - 4) / 1.5))), 8), w = comfortWarp(s, { dur: 8, fixed: [[0, 3]] })!; for (const t of [0.5, 1.5, 2.9]) assert.ok(Math.abs(warped(w, t) - t) < 0.02);
});
test('a sudden turn back gets a rest', () => {
  const z = (t: number) => (t < 2 ? 4 + 2 * t : 8 - 2 * (t - 2)), s = steps(cam(z), 6); assert.equal(turnsBack(s).length, 1); assert.ok(Math.abs(turnsBack(s)[0] - 2) < 0.15);
  const w = comfortWarp(s, { dur: 6 })!, near = Array.from({ length: 60 }, (_, i) => i / 10).filter((t) => Math.abs(z(warped(w, t)) - 8) < 0.7).length / 10; assert.ok(near > 0.9, String(near));
});
test('reading time, continents', () => { assert.equal(readSeconds('one two three'), 1.1); assert.equal(readSeconds('—'), 0); assert.equal(wordsFor(1.1), 3); assert.deepEqual(['PE', 'CH', 'IN', 'XX'].map(continentOf), ['South America', 'Europe', 'Asia', undefined]); });

const scene = (o: any, dur: number, guide: any = true) => expandScene(o, dur, { seed: 3, natural: true, guide }) as any;
test('dive: ring on the target, a sign where nothing known is in view, a small globe on another continent; same plan every time', async () => {
  const o = { use: 'map.flight', keys: [{ place: 'Switzerland', width: 12000000 }, { place: [7.7491, 46.0207], width: 12000, pitch: 50 }] }, a = await guideScene(scene(o, 8), 1080, 1920, 8, { a2: 'PE', at: [-75, -9] }), b = await guideScene(scene(o, 8), 1080, 1920, 8, { a2: 'PE', at: [-75, -9] });
  assert.deepEqual(a.guided, b.guided); assert.equal(a.guided.rings?.length, 1); assert.ok(a.guided.rings![0].until - a.guided.rings![0].t >= 0.3); assert.equal(a.guided.signs?.[0].text, 'Switzerland'); assert.equal(a.guided.mini?.length, 1); assert.equal(Math.round((a.guided.mini![0].until - a.guided.mini![0].t) * 10), 15);
  const wide = await guideScene(scene(o, 8), 1920, 1080, 8); assert.equal(wide.guided.rings?.length, 1); assert.equal(wide.guided.mini, undefined);
});
test('path and star: far apart = a light leads; the newest thing is the star; parts can be off', async () => {
  const o = () => ({ use: 'map.world', places: ['Spain'], view: 'flat', motion: 'still', camera: [{ t: 0, at: [10, 48], zoom: 4.8 }], highlights: [], pins: [{ at: 'Lisbon', t: 1 }, { at: 'Kyiv', t: 3 }] }), a = await guideScene(scene(o(), 8), 1920, 1080, 8), b = await guideScene(scene(o(), 8, { path: false, star: false }), 1920, 1080, 8);
  assert.equal(a.guided.leads?.length, 1); assert.ok(Math.abs(a.guided.leads![0].until - 3.05) < 1e-6); assert.deepEqual(a.guided.stars?.map((s) => s.items), [['p0'], ['p1']]); assert.equal(b.guided.leads ?? b.guided.stars, undefined); assert.deepEqual(a.path.map((p) => p.name), ['Lisbon', 'Kyiv']);
});
test('read: a text stays until it is read, a second line goes before the pace does', async () => {
  const s = scene({ use: 'map.world', places: ['Spain'], view: 'flat', motion: 'still', camera: [{ t: 0, at: [10, 48], zoom: 4 }], highlights: [], pins: [{ at: 'Rome', t: 1, until: 1.4 }, { at: 'Paris', t: 4.4, label: 'Paris', sub: 'the capital of France since a very long time' }] }, 6), r = await guideScene(s, 1080, 1920, 6);
  assert.ok(s.pins[0].until >= 1.9); assert.equal(s.pins[1].sub, undefined); assert.equal(r.notes.filter((n) => n.part === 'read' && n.level === 'bad').length, 0);
});
test('without the field a scene is exactly as before', () => { const o = { use: 'map.country', place: 'Peru' }; assert.equal(JSON.stringify(expandScene(o, 5, { seed: 3 })), JSON.stringify(expandScene(o, 5, { seed: 3, guide: undefined }))); assert.equal('guide' in (expandScene(o, 5, { seed: 3 }) as any), false); });
