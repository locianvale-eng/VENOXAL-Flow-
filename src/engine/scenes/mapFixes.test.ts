/** Faults that were seen in finished videos and must not come back. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { afterFlight } from '../kick';
import { guideScene } from '../guidePlan';
import { veilAt, VEIL } from './guideDraw';
import { closeSource, planMap, startsAt } from './mapScene';
import { byCode, countriesAt, loadHd, readMapsWith } from './places';
import { chainMaps, expandScene, SCENES } from './presets';

readMapsWith(async (rel) => JSON.parse(fs.readFileSync(`public/maps/${rel}`, 'utf8')));
const alps = { use: 'map.flight', keys: [{ place: 'Switzerland', width: 12e6 }, { place: [7.7491, 46.0207], width: 12000, pitch: 50 }] };
/** scenes one after the other, as in a story */
const chain = (orders: any[], dur: number, more: any = {}): any[] => { const l = orders.map((o) => ({ order: o, spec: expandScene(o, dur, more) as any, transition: undefined })); chainMaps(l as any); for (let i = 1; i < l.length; i++) if (l[i].spec.after && !l[i].spec.after.spec) l[i].spec.after = { spec: l[i - 1].spec, t: dur }; return l.map((x) => x.spec); };
test('a country map after a close flight keeps the satellite pictures of that flight until the camera is high', async () => {
  const [a, b] = chain([alps, { use: 'map.country', place: 'Peru' }], 6); const first = await planMap(a, 1080, 1920, 6), z = first.cam(6).zoom; assert.ok(z > 11);
  const next = { ...b, view: 'dive', style: 'satellite', after: { spec: a, t: 6 } }; startsAt(next, z); assert.equal(closeSource(next), closeSource(a)); const alone = { ...b }; delete alone.after; assert.equal(closeSource(alone), null);
});
test('a flight after another map is at its first point at once and at a word point on the word', async () => {
  const keys = afterFlight([{ t: 0 }, { t: 1.2 }, { t: 5 }], { t: 0 }); assert.ok(keys.length >= 3 && keys[0].t === 0 && keys[1].t <= 1.5, JSON.stringify(keys));
  const s = expandScene({ use: 'map.flight', keys: [{ place: 'Peru', width: 3e6 }, { place: 'Malta', width: 3e5, on: { t: 5 } }] } as any, 9) as any, [w] = chain([{ use: 'map.country', place: 'Japan' }], 5), p = await planMap({ ...s, after: { spec: w, t: 5 } }, 1080, 1920, 9, { cam: (await planMap(w, 1080, 1920, 5)).cam(5) });
  const at15 = p.cam(1.9), at5 = p.cam(5.05); assert.ok(Math.abs((((at15.lon + 75 + 540) % 360) + 360) % 360 - 180) < 12 && Math.abs(at15.lat + 9) < 12, JSON.stringify(at15)); assert.ok(Math.abs((((at5.lon - 14.4 + 540) % 360) + 360) % 360 - 180) < 1 && Math.abs(at5.lat - 35.9) < 1, JSON.stringify(at5));
});
test('"guide": the rest of the picture gets at most 15 % darker, once', async () => {
  assert.equal(VEIL, 0.15); const s = expandScene({ use: 'map.country', place: 'Peru', pins: [{ at: 'Lima', t: 3 }, { at: 'Cusco', t: 5 }, { at: 'Arequipa', t: 7 }] } as any, 11, { guide: true } as any) as any, G = (await guideScene({ ...s, guide: true }, 1080, 1920, 11, {}, [6, 10.8])).guided; assert.ok(G.veil !== undefined, JSON.stringify(G)); let last = 0; for (let t = 0; t < 11; t += 0.1) { const v = veilAt(G, t); assert.ok(v >= last - 1e-9 && v <= 1, 'never back and forth'); last = v; } assert.equal(veilAt({ veil: -1 } as any, 0), 1);
});
test('knowledgia: map.flight is a relief map by itself', () => {
  assert.equal((expandScene(alps as any, 6, { look: 'knowledgia' } as any) as any).style, 'relief'); assert.equal((expandScene(alps as any, 6, {} as any) as any).style, 'satellite');
});
test('flat map of the world: nothing above or below its edge is in the picture', async () => {
  const s = expandScene({ use: 'map', view: 'flat', camera: [{ t: 0, fit: 'Argentina' }, { t: 3, at: 'Antarctica', zoom: 3.4 }] } as any, 4) as any, p = await planMap(s, 1080, 1920, 4);
  for (let t = 0; t <= 4; t += 0.5) assert.ok(p.view(t).ground(540, 1919)[1] > -85.2, `${t}: ${p.view(t).ground(540, 1919)}`);
});
test('a small island: map.place, hook.zoom and "flyTo" end on the satellite picture', () => {
  for (const o of [{ use: 'map.place', place: 'Bouvet Island' }, { use: 'hook.zoom', place: 'Bouvet Island' }, { use: 'map', camera: [{ t: 0, fit: 'Norway' }, { t: 1, at: 'Bouvet Island', zoom: 4 }], flyTo: 'Bouvet Island' }]) { const s = expandScene(o as any, 6) as any, k = s.camera.at(-1); assert.ok(k.zoom > 10, JSON.stringify(s.camera)); assert.equal(s.style, 'satellite'); assert.equal(s.flyTo, undefined); }
  assert.equal((expandScene({ use: 'map.place', place: 'Bouvet Island', zoom: 5 } as any, 6) as any).camera.at(-1).zoom, 5); assert.ok((expandScene({ use: 'map.place', place: 'Bouvet Island', look: 'knowledgia' } as any, 6) as any).camera.at(-1).zoom < 9.5); assert.match(SCENES['map.flight'].what, /arrives on that spoken word/);
});

test('close view: France, Brazil and Australia are the countries, not a far island with the same code', async () => {
  await loadHd(); const m = byCode(countriesAt('hd')); for (const [a2, name] of [['FR', 'France'], ['BR', 'Brazil'], ['AU', 'Australia']]) assert.equal(m.get(a2)?.properties.name, name);
});
