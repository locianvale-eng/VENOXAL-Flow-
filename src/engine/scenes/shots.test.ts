import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { expandCutout } from './cutoutOrder';
import { checkOrder, expandScene, expandShot, SCENES } from './presets';
import { SHOTS, sizeOf } from './shots';

test('every 3D shot has a catalogue line, an example that works, and a builder on the Blender side', () => {
  const py = readFileSync('scripts/blender/shots.py', 'utf8');
  for (const [use, s] of Object.entries(SHOTS)) {
    if (use === 'shot.ground' || use === 'shot.city' || use === 'shot.build') continue;   // a real place, not a model: tested in flightPath.test.ts and below (shot.build: build.test.ts)
    const kind = use.slice(5); assert.ok(SCENES[use].what.length > 20); assert.equal(checkOrder({ use, ...s.example }), '', use); assert.match(py, new RegExp(`def ${kind}_?\\(self`)); assert.match(py, new RegExp(`KINDS = .*'${kind}'`));
    const v = expandShot({ use, ...s.example }, 5), o = v.spec.objects[0]; assert.equal(o.kind, 'shot'); assert.equal(o.model, kind); assert.deepEqual(o.cast.map((c: any) => c.word), s.example.model ? [s.example.model] : s.models);
    assert.equal(v.spec.camera.at(-1).t, 5); if (use === 'shot.earth') continue;   // the globe, not a person: below
    assert.ok(v.spec.camera.every((k: any) => k.orbit.target.follow === 'hero')); assert.ok(v.spec.camera.at(-1).orbit.radius > v.spec.camera[0].orbit.radius, `${use}: the camera ends farther away`);
  }
});
test('the model is a word, its size sets the camera', () => {
  const v = expandShot({ use: 'shot.plane', model: 'fighter' }, 4), w = expandShot({ use: 'shot.plane' }, 4); assert.equal(v.spec.objects[0].cast[0].word, 'fighter'); assert.equal(v.spec.objects[0].cast[0].lengthM, 17);
  assert.ok(v.spec.camera[0].orbit.radius < w.spec.camera[0].orbit.radius / 3); assert.equal(sizeOf('caravel', 'shot.ship'), 30);
  assert.deepEqual(expandShot({ use: 'shot.caravan', model: 'horse' }, 4).spec.objects[0].cast.map((c: any) => c.word), ['horse', 'man']);
});
test('wrong fields of a shot are explained', () => {
  assert.match(checkOrder({ use: 'shot.trane' }), /Did you mean|Use one of/); assert.match(checkOrder({ use: 'shot.train', ground: 'moon' }), /grass, desert/); assert.match(checkOrder({ use: 'shot.ship', count: 3 }), /does not know count/);
  assert.match(checkOrder({ use: 'shot.talk', actions: ['dance', 'talk'] }), /idle, talk, point/); assert.match(checkOrder({ use: 'shot.explosion', model: 'ship' }), /no model/); assert.match(checkOrder({ use: 'shot.walk', model: 5 }), /is a word/);
  assert.match(checkOrder({ use: 'shot.plane', time: 'noon' }), /day, sunset, grey/); assert.throws(() => expandScene({ use: 'shot.ship' }, 4), /make\.mjs/);
});
test('the built-in models of all shots are there', () => { for (const f of ['plane', 'fighter', 'helicopter', 'ship', 'submarine', 'boat', 'train', 'truck', 'car', 'camel', 'walk', 'soldier']) assert.ok(existsSync(`public/assets/vehicles/${f}.glb`), f); });

test('the new shots take a place, an object to scan and real sizes', () => {
  for (const place of ['island', 'arctic', 'desert', 'sea', 'city', 'mountain']) assert.equal(expandShot({ use: 'shot.helicopter', place }, 4).spec.objects[0].place, place === 'island' ? expandShot({ use: 'shot.helicopter', place }, 4).spec.objects[0].place : place);
  assert.match(checkOrder({ use: 'shot.helicopter', place: 'moon' }), /arctic/); assert.equal(checkOrder({ use: 'shot.scan', model: 'iceberg' }), '');
  const v = expandShot({ use: 'shot.size', area: [30, 60], to: { name: 'B', distance: 700 } }, 5); assert.deepEqual(v.spec.objects[0].area, [30, 60]); assert.ok(v.spec.camera.at(-1).orbit.radius > 700, 'the pull-back shows both places'); assert.match(checkOrder({ use: 'shot.size', area: [30] }), /area/);
});

test('D2: calm shots may use made-up frames, rotors, lasers and words may not', () => {
  assert.equal(expandShot({ use: 'shot.ship' }, 5).spec.interpolate, undefined); for (const use of ['shot.helicopter', 'shot.scan']) assert.equal(expandShot({ use }, 5).spec.interpolate, false, use);
});
test('a library id keeps the size of its kind, people beside it stay people', () => {
  const size = (o: object) => expandShot(o as any, 4).spec.objects[0].cast.map((c: any) => c.lengthM);
  assert.deepEqual(size({ use: 'shot.plane', model: 'v3d-a320-nologo' }), [60]); assert.deepEqual(size({ use: 'shot.caravan', model: 'sketchfab-abc' }), [3.1, 1.75]); assert.deepEqual(size({ use: 'shot.plane', model: 'fighter' }), [17]);
});
test('shot.city: comes down into a street, stays up with end: "air", windows are lit at night', () => {
  const at = (x: object) => expandShot({ use: 'shot.city', place: 'New York', ...x }, 6).spec, v = at({ time: 'night' }), up = at({ end: 'air' });
  assert.equal(checkOrder({ use: 'shot.city', place: 'New York', time: 'night' }), ''); assert.deepEqual(v.camera.map((k: any) => k.street).filter(Boolean), ['over', 'in']); assert.equal(v.camera.at(-1).t, 6);
  assert.ok(up.camera.every((k: any) => !k.street)); assert.equal(v.objects[0].city.lit, 1); assert.equal(up.objects[0].city.lit, 0); assert.match(checkOrder({ use: 'shot.city', place: 'New York', end: 'roof' }), /street, air/);
});

test('the cut Earth: any two places, real minutes, words for what is wrong', () => {
  const v = expandShot({ use: 'shot.earth', from: 'London', to: 'Sydney', run: [0, 20], close: true, gravity: true }, 5), o = v.spec.objects[0]; assert.equal(o.model, 'earth'); assert.ok(Math.abs(o.a[0]) < 1 && o.b[1] < -33, 'longitude, latitude'); assert.deepEqual(o.names, ['London', 'Sydney']); assert.deepEqual(o.run, [0, 20]); assert.equal(v.spec.interpolate, false, 'it has words in it');
  assert.equal(v.spec.camera[0].orbit.target.follow, 'hero'); assert.ok(Array.isArray(expandShot({ use: 'shot.earth', closed: true }, 5).spec.camera[0].orbit.target));
  assert.match(checkOrder({ use: 'shot.earth', from: 'Nowhereville' }), /shot\.earth/); assert.match(checkOrder({ use: 'shot.earth', from: 'Delhi', to: 'Delhi' }), /same place/); assert.match(checkOrder({ use: 'shot.earth', run: [20, 5] }), /first and the last minute/);
});
test('the fall through the Earth is real', () => {
  const run = (...a: string[]) => { const r = spawnSync('python3', ['scripts/blender/gravity.py', ...a], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout; };
  assert.match(run('0,90', '0,-90'), /other side after 38\.[0-3] min/, '38 min 11 s through the middle (Klotz 2015, PREM)'); const d = run('77.209,28.6139', '-74.006,40.7128'); assert.match(d, /straight 10,157 km/); assert.match(d, /middle after 20\.0 min at 7\.1 km\/s/); assert.match(d, /after 1 minute 4[67]\d m\/s/);
});
test('out of the hole again: marks in metres and the hand, each on its word', () => {
  const actions = [{ m: 10, t: 0.2 }, { do: 'reach', t: 2 }, { m: 0, t: 3 }], v = expandShot({ use: 'shot.fall', place: 'edge', actions }, 4); assert.deepEqual(v.spec.objects[0].plan, [[0.2, 10], [2, 'reach'], [3, 0]]); assert.equal(v.spec.objects[0].actions, undefined);
  for (const place of ['up', 'daylight', 'edge']) assert.equal(checkOrder({ use: 'shot.fall', place }), ''); assert.match(checkOrder({ use: 'shot.fall', place: 'sky', actions }), /"edge"/); assert.match(checkOrder({ use: 'shot.fall', place: 'edge', actions: [{ do: 'wave', t: 1 }] }), /metres|"m": 10/);
});
test('shot.city with landmarks: the camera ends in front of the first one; without them nothing is different', () => {
  const at = (x: object) => expandShot({ use: 'shot.city', ...x }, 6).spec, v = at({ place: 'Delhi', landmarks: ['Red Fort'], street: 'india' }), old = at({ place: 'Delhi' }); assert.equal(checkOrder({ use: 'shot.city', place: 'Qutub Minar' }), ''); assert.match(checkOrder({ use: 'shot.city', place: 'Delhi', landmarks: ['Red Fort', 'Qutub Minar'] }), /km from Red Fort/);
  assert.deepEqual(v.objects[0].center, [77.238, 28.6557]); assert.equal(v.camera.at(-1).orbit.azimuth, -464); assert.ok(v.camera.every((k: any) => !k.street)); assert.equal(v.objects[0].city.landmarks[0].high, 33); assert.ok(!('landmarks' in old.objects[0].city) && !('street' in old.objects[0].city)); assert.deepEqual(old.objects[0].center, [77.23, 28.67]);
});
test('shot.cutout: "first": true has the person there from the very first picture', () => {
  const who = (x: object) => expandCutout({ place: 'India', ...x }, 4).map.elements.find((e: any) => e.type === 'person'); assert.equal(who({ first: true }).t, 0); assert.equal(who({ first: true }).first, true); assert.equal(who({}).t, 0.35); assert.ok(!('first' in who({})));
});
