import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRecipe, expandCut, isCut, checkOrder, checkScenes, expandScene, chainMaps, syncLabels, OVERLAYS, RECIPES, sceneSounds, SCENES, ELEMENTS } from './presets';

test('every scene in the catalogue has an example that works', () => {
  for (const [use, e] of Object.entries(SCENES)) { const o = { use, ...e.example }; if (/^(cut|shot|film)\./.test(use)) continue; // Blender: cuts.test.ts, shots.test.ts
    assert.equal(checkOrder(o) || '', '', use); const spec = expandScene(o, 5) as { scene: string }; assert.ok(spec.scene, use); for (const s of sceneSounds(spec, 5)) assert.ok(s.t >= 0 && s.t < 5, use); }
});
test('missing and unknown fields are named in one message', () => {
  assert.match(checkOrder({ use: 'map.route', from: 'India' }) || '', /to/); assert.match(checkOrder({ use: 'map.nowhere' }) || '', /map\.nowhere/);
  assert.throws(() => checkScenes([{ use: 'map.route' }, { use: 'nope' }]), /Scene 1[\s\S]*Scene 2/);
});
test('every recipe builds a narrated video from its example', () => {
  for (const [k, r] of Object.entries(RECIPES)) { const v = buildRecipe(k, r.example); assert.ok(v.scenes.length >= 2, k); assert.ok(v.scenes.every((s) => s.say), k); for (const s of v.scenes) isCut(s.use) ? expandCut(s, 4) : expandScene(s, 4, { look: v.look }); }
  assert.throws(() => buildRecipe('top5', {}), /needs/); assert.ok(Object.keys(OVERLAYS).length > 5);
});
test('two text scenes cut, a map dissolves', () => {
  const s = buildRecipe('history', RECIPES.history.example).scenes; s.slice(1).forEach((x, i) => assert.equal(x.transition, x.use.startsWith('map') || s[i].use.startsWith('map') ? 'dissolve' : 'none'));
});

test('B5: map after map is one flight, a text or an own transition stops it', () => {
  const mk = (o: any) => ({ spec: expandScene(o, 4) as any, dur: 4, order: o, transition: o.transition });
  const l = [mk({ use: 'map.country', place: 'India' }), mk({ use: 'map.route', from: 'Mumbai', to: 'Dubai' }), mk({ use: 'map.country', place: 'Iran' }), mk({ use: 'text.title', text: 'x' }), mk({ use: 'map.place', place: 'Rome' }), mk({ use: 'map.place', place: 'Paris', transition: 'none' })];
  assert.deepEqual(chainMaps(l), [false, true, true, false, false, false]);
  assert.equal(l[1].spec.after.dur, 4); assert.equal(l[2].spec.after.spec.after.spec, null); assert.equal(l[2].spec.view, 'flat'); assert.equal(l[4].spec.after, undefined);
  const s = buildRecipe('country', RECIPES.country.example).scenes, i = s.findIndex((x, k) => k > 0 && x.use.startsWith('map') && s[k - 1].use.startsWith('map')); if (i > 0) assert.equal(s[i].transition, undefined);
});

test('B6: a name on the map waits for its spoken word', () => {
  const spec: any = expandScene({ use: 'map.route', from: 'Mumbai', to: 'Dubai' }, 5); syncLabels(spec, 'A plane from Mumbai flies to Dubai now'.split(' ').map((text, i) => ({ text, start: i * 0.4 })));
  const said = Object.fromEntries((spec.pins ?? []).map((p: any) => [p.label && p.label !== true ? p.label : p.at, p.said])); assert.equal(said.Mumbai, 1.2); assert.equal(said.Dubai, 2.4);
});
test('elements of a map are checked and explained', () => {
  for (const [type, e] of Object.entries(ELEMENTS)) assert.equal(checkOrder({ use: 'map.country', place: 'India', elements: [{ type, ...e.example }] }), '', type);
  assert.match(checkOrder({ use: 'map.country', place: 'India', elements: [{ type: 'arow' }] }), /unknown element "arow".*arrow/);
  assert.match(checkOrder({ use: 'map.country', place: 'India', elements: [{ type: 'ruler', from: 'Delhi' }] }), /needs to\. Example/);
  assert.match(checkOrder({ use: 'map.country', place: 'India', elements: [{ type: 'flag', at: 'India', colour: 'red' }] }), /does not know colour/);
});
test('map.loop goes back to the first camera of the video', () => {
  const list = [{ use: 'map.country', place: 'India' }, { use: 'text.title', text: 'x' }, { use: 'map.loop' }].map((order) => ({ order, dur: 4, spec: expandScene(order, 4) })); chainMaps(list);
  assert.deepEqual([list[2].spec.camera[0].fit, list[2].spec.view], ['world', 'dive']); assert.ok(list[2].spec.camera[0].t < 4);
});
test('no subscribe scene unless it is asked for', () => {
  for (const [k, r] of Object.entries(RECIPES)) assert.ok(!buildRecipe(k, r.example).scenes.some((s) => s.use === 'text.outro'), k);
  assert.equal(buildRecipe('quiz', { ...RECIPES.quiz.example, outro: 'Follow for more.' }).scenes.at(-1)!.use, 'text.outro');
});
test('story recipes: hook first, reveal and ending last, the answer is not given away, questions keep coming', () => {
  const d = { a: 'Spain', b: 'Portugal', hook: { say: 'Why is this border here?' }, beats: [{ say: 'It is long.', places: ['Spain', 'Portugal'] }], reveal: { say: 'It is a river.', answer: 'river', river: 'Tagus' }, end: { say: 'Would you cross it?', text: 'Would you?' } }, v = buildRecipe('border', d);
  assert.deepEqual(v.scenes.map((s) => s.use), ['hook.border', 'map', 'map.river', 'end.question']); assert.deepEqual(v.notes, []);
  assert.throws(() => buildRecipe('border', { ...d, hook: { say: 'It is a river.' } }), /already said in the hook/); assert.throws(() => buildRecipe('island', { place: 'Malta', hook: { say: 'x' }, beats: [{ q: 'no words' }] }), /beats\[0\]/);
  assert.match(buildRecipe('border', { ...d, beats: Array.from({ length: 4 }, () => ({ say: 'word '.repeat(20), places: ['Spain'] })) }).notes[0], /without a new question/);
});

test('close: city and district fly down onto satellite pictures, street is refused with the reason', () => {
  const zoom = (close: string) => { const s = expandScene({ use: 'map.place', place: 'Delhi', close }, 5) as { camera: { zoom?: number }[] }; return Math.max(...s.camera.map((k) => k.zoom ?? 0)); };
  assert.ok(zoom('region') < zoom('city') && zoom('city') < zoom('district')); assert.ok(zoom('city') >= 10);
  assert.match(checkOrder({ use: 'map.place', place: 'Delhi', close: 'street' }) || '', /10 m per pixel/); assert.match(checkOrder({ use: 'map.place', place: 'Delhi', zoom: 17 }) || '', /closer than/);
});

test('B2: near the poles a dive takes Landsat, the globe, and stops where it is still sharp', () => {
  const s: any = expandScene({ use: 'map.skydive', place: [-30.63, 83.665] }, 5), end = s.camera.at(-1);
  assert.equal(s.source, 'landsat'); assert.equal(s.view, 'dive'); assert.equal(s.style, 'satellite'); assert.ok(end.zoom <= 10.2 && end.zoom > 9.5, String(end.zoom)); assert.match(s.note, /Landsat/);
  const south: any = expandScene({ use: 'map.skydive', place: [0, -84] }, 5); assert.equal(south.source, 'landsat');
  const p: any = expandScene({ use: 'map.skydive', place: 'Paris' }, 5); assert.notEqual(p.source, 'landsat'); assert.equal(p.note, undefined);
});

test('pins turn into another colour and label on a spoken word', () => {
  const pins = [1978, 1995, 2003, 2008, 2021].map((y, i) => ({ at: [-30 - i, 83] as [number, number], label: String(y), color: 'brown' })), o = { use: 'map.country', place: 'Greenland', pins, change: { word: 'ICE', color: 'blue', label: 'ice' } };
  assert.equal(checkOrder(o), ''); const spec = expandScene(o, 6); syncLabels(spec, [{ text: 'All', start: 1 }, { text: 'were', start: 1.4 }, { text: 'ice.', start: 2 }]);
  assert.deepEqual(spec.pins.map((p: any) => p.change.t), [2, 2.09, 2.18, 2.27, 2.36]); assert.equal(spec.pins[0].change.color, 'blue'); assert.equal(spec.change, undefined); assert.equal(sceneSounds(spec, 6).filter((e) => e.kind === 'pop' && e.t >= 2 && e.t < 2.4).length, 5);
  assert.throws(() => syncLabels(expandScene(o, 6), [{ text: 'rock', start: 1 }]), /"ICE" is not spoken/); assert.match(checkOrder({ ...o, change: { colour: 'blue', t: 1 } }), /does not know colour/); assert.match(checkOrder({ ...o, pins: undefined }), /no "pins"/);
  assert.equal(expandScene({ ...o, change: { t: 3, color: 'blue' } }, 6).pins[1].change.t, 3.09);
});
test('B1: a flag without its own time comes in when its country is named', () => {
  const s: any = expandScene({ use: 'map.flags', countries: ['Switzerland', { name: 'Denmark', t: 0.9 }] } as any, 5); syncLabels(s, [{ text: 'A', start: 0 }, { text: 'Switzerland', start: 2 }, { text: 'Denmark', start: 3 }]);
  assert.equal(s.highlights[0].t, 1.75); assert.equal(s.highlights[1].t, 0.9); assert.ok(s.highlights.every((h: any) => !('onName' in h)));
});
test('B2: a scene on the ground near a pole is not melted into the next map', () => {
  const pole: any = expandScene({ use: 'map.skydive', place: [-30.63, 83.665] }, 5), eu = (): any => expandScene({ use: 'map.country', place: 'Denmark' }, 4), low: any = expandScene({ use: 'map.skydive', place: 'Paris' }, 5);
  assert.deepEqual(chainMaps([{ spec: pole, dur: 5 }, { spec: eu(), dur: 4 }]), [false, false]); assert.deepEqual(chainMaps([{ spec: low, dur: 5 }, { spec: eu(), dur: 4 }]), [false, true]);
});
test('one flight: the map after a 3D ground starts from the last camera of that ground', () => {
  const f = expandScene({ use: 'map.flight', keys: [{ place: 'Rome', width: 9000 }, { fit: 'Italy' }] } as any, 4) as any, list: any[] = [{ order: { use: 'shot.ground' }, shot: { camera: [{ map: { center: [12.5, 41.9], zoom: 14, pitch: 40, bearing: 0 } }, { map: { center: [12.49, 41.89], zoom: 15, pitch: 60, bearing: 20 } }] }, dur: 4 }, { order: { use: 'map.flight' }, spec: f, dur: 4 }];
  chainMaps(list); assert.deepEqual(f.from?.center, [12.49, 41.89]); assert.equal(f.from.pitch, 60);
});
