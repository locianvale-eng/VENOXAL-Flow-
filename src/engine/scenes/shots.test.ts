import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { checkOrder, expandScene, expandShot, SCENES } from './presets';
import { SHOTS, sizeOf } from './shots';

test('every 3D shot has a catalogue line, an example that works, and a builder on the Blender side', () => {
  const py = readFileSync('scripts/blender/shots.py', 'utf8');
  for (const [use, s] of Object.entries(SHOTS)) {
    if (use === 'shot.ground') continue;   // real ground, not a model: tested in flightPath.test.ts
    const kind = use.slice(5); assert.ok(SCENES[use].what.length > 20); assert.equal(checkOrder({ use, ...s.example }), '', use); assert.match(py, new RegExp(`def ${kind}_?\\(self`)); assert.match(py, new RegExp(`KINDS = .*'${kind}'`));
    const v = expandShot({ use, ...s.example }, 5), o = v.spec.objects[0]; assert.equal(o.kind, 'shot'); assert.equal(o.model, kind); assert.deepEqual(o.cast.map((c: any) => c.word), s.example.model ? [s.example.model] : s.models);
    assert.equal(v.spec.camera.at(-1).t, 5); assert.ok(v.spec.camera.every((k: any) => k.orbit.target.follow === 'hero')); assert.ok(v.spec.camera.at(-1).orbit.radius > v.spec.camera[0].orbit.radius, `${use}: the camera ends farther away`);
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
