import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { checkBuild, COVERS, DOES, FROMS, PLACES, planBuild } from './build';
import { checkOrder, expandShot, SCENES } from './presets';
import { SHOTS } from './shots';

const size = () => 12, thing = (b: any, n: string) => b.build.things.find((x: any) => x.name === n);
const order = { place: 'arctic', objects: [{ name: 'island', model: 'island', size: [30, 60], cover: 'dirt' }, { name: 'heli', model: 'helicopter' }], actions: [{ who: 'heli', do: 'land', on: 'island', t: 2 }], camera: [{ look: 'heli', from: 'low' }, { look: 'island', from: 'top', t: 4 }] };

test('the example of the catalogue is right and becomes a Blender scene', () => {
  const ex = SHOTS['shot.build'].example; assert.ok(SCENES['shot.build'].what.length > 20); assert.equal(checkOrder({ use: 'shot.build', ...ex }), '');
  const t = (l: any) => l.map((x: any, i: number) => ({ t: i + 1, ...x, word: undefined })), v = expandShot({ use: 'shot.build', ...ex, actions: t(ex.actions), camera: t(ex.camera) }, 8), o = v.spec.objects[0];
  assert.equal(o.kind, 'shot'); assert.equal(o.model, 'build'); assert.ok(o.build.things.length >= 2); assert.equal(v.spec.camera.at(-1).t, 8); assert.equal(v.spec.objects.length, 1);
});
test('the helicopter lands on the island at the spoken word, on level ground', () => {
  const b = planBuild(order, 8, size), h = thing(b, 'heli'), i = thing(b, 'island'), p = h.path[0];
  assert.equal(p.do, 'land'); assert.equal(p.t1, 2); assert.equal(p.toOn, 'island'); assert.ok(p.from[2] >= 24 && p.to[2] === 0); assert.ok(Math.abs(p.to[0]) < 15 && Math.abs(p.to[1]) < 30, 'inside the island');
  assert.ok(i.flat.some((f: number[]) => f[0] === p.to[0] && f[1] === p.to[1])); assert.deepEqual(i.size.slice(0, 2), [30, 60]); assert.equal(i.inside, 'ice'); assert.equal(b.still, false);
});
test('the camera looks from where it was told, and shows the whole island', () => {
  const b = planBuild(order, 8, size), top = b.camera.filter((k: any) => k.t > 4); assert.ok(b.camera.filter((k: any) => k.t <= 4).every((k: any) => k.orbit.elevation < 10 && k.orbit.target.follow === 'heli')); assert.ok(top.every((k: any) => k.orbit.elevation > 80 && k.orbit.target.follow === 'island'));
  assert.ok(2 * top[0].orbit.radius * Math.tan((25 * Math.PI) / 180) > 60 * 1.4, 'taller than the island, with room for a ruler');
  for (let k = 1; k < b.camera.length; k++) assert.ok(b.camera[k].t > b.camera[k - 1].t);
  const far = planBuild({ objects: [...order.objects, { name: 'coast', model: 'island', size: [200, 80], at: [0, 700] }], camera: [{ look: 'island', from: 'away', with: 'coast' }] }, 5, size); assert.ok(far.camera[0].orbit.radius > 700);
});
test('a cut-away brings its own camera and closes when the camera leaves', () => {
  const b = planBuild({ ...order, actions: [{ who: 'island', do: 'cut', t: 2 }, { who: 'island', do: 'drill', t: 3 }], camera: [{ look: 'island' }, { look: 'island', from: 'top', t: 6 }] }, 8, size);
  assert.equal(b.build.cut.who, 'island'); assert.equal(b.build.cut.close, 6); assert.ok(b.camera.some((k: any) => k.orbit.elevation === 4)); const rig = thing(b, 'island drill'); assert.equal(rig.on, 'island'); assert.equal(rig.drills[0].t0, 3); assert.ok(rig.drills[0].depth > 10);
});
test('every action and camera word works, one after the other', () => {
  const acts = [{ who: 'heli', do: 'takeoff', t: 3 }, { who: 'heli', do: 'move', to: [40, 40], t: 7 }, { who: 'heli', do: 'disappear', t: 9 }, { who: 'heli', do: 'appear', t: 9.5 }, { who: 'island', do: 'dissolve', t: 1 }, { who: 'island', do: 'scan', t: 1 }];
  const o = { ...order, actions: [...order.actions, ...acts] }; assert.equal(checkBuild(o), ''); const b = planBuild(o, 12, size), p = thing(b, 'heli').path;
  assert.deepEqual(p.map((q: any) => q.do), ['land', 'takeoff', 'move']); for (let i = 1; i < p.length; i++) { assert.ok(p[i].t0 >= p[i - 1].t1); assert.deepEqual(p[i].from, p[i - 1].to); } assert.deepEqual(thing(b, 'heli').show, [[9, 0], [9.5, 1]]); assert.ok(thing(b, 'island').dissolve && thing(b, 'island').scans.length === 1);
  for (const from of FROMS) { const c = planBuild({ ...order, objects: [...order.objects, { name: 'b', model: 'iceberg', at: [0, 300] }], camera: [{ look: 'island', from, with: 'b' }] }, 5, size).camera; assert.ok(c.length >= 2 && c.every((k: any) => Number.isFinite(k.orbit.radius) && k.orbit.radius > 5), from); }
});
test('wrong orders are explained', () => {
  const bad = (x: object, re: RegExp) => assert.match(checkBuild({ ...order, ...x }), re);
  bad({ objects: [] }, /"objects" is a list/); bad({ place: 'moon' }, /arctic, sea/); bad({ objects: [{ name: 'a' }] }, /needs "model"/); bad({ objects: [{ model: 'island', cover: 'lava' }] }, /cover/); bad({ objects: [{ model: 'ship' }, { model: 'ship' }] }, /two objects/);
  bad({ actions: [{ who: 'heli', do: 'land', on: 'island' }] }, /needs "word"/); bad({ actions: [{ who: 'heli', do: 'dance', t: 1 }] }, /move, land/); bad({ actions: [{ who: 'boat', do: 'move', to: [1, 1], t: 1 }] }, /The objects are: island, heli/); bad({ actions: [{ who: 'heli', do: 'land', t: 1 }] }, /landing needs "on"/); bad({ actions: [{ who: 'heli', do: 'cut', t: 1 }] }, /only an island/);
  bad({ camera: [{ look: 'island' }, { look: 'island', from: 'top' }] }, /needs "word" or "t"/); bad({ camera: [{ look: 'island', from: 'under' }] }, /low, side, top/); bad({ camera: [{ look: 'island', from: 'away' }] }, /add "with"/); bad({ camera: [{ look: 'island', zoom: 2 }] }, /does not know zoom/);
});
test('the Blender side knows every place, cover and action', () => {
  const py = readFileSync('scripts/blender/build.py', 'utf8') + readFileSync('scripts/blender/shots.py', 'utf8'), ts = readFileSync('src/engine/scenes/build.ts', 'utf8');
  for (const w of [...PLACES, ...COVERS]) assert.match(py, new RegExp(`['"]${w}['"]`), w); for (const d of DOES) assert.match(ts, new RegExp(`a\\.do === '${d}'`), d); for (const k of ['path', 'show', 'dissolve', 'scans', 'drills', 'cut', 'flat']) assert.match(py, new RegExp(`['"]${k}['"]`), k);
});
