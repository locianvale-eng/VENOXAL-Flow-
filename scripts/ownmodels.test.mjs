import { expect, test } from 'bun:test';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { bodyOf } from './lib/body.mjs';
import { cityHint } from './lib/cityview.mjs';
import { findAll } from './lib/find.mjs';
import { writeGlb } from './lib/glb.mjs';
import { Library, resolveCast } from './lib/library.mjs';
import { LANDMARKS, checkLandmarks, cityOrder } from '../src/engine/scenes/landmarks.ts';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'own-')), BONES = ['hips', 'upperarm_l', 'upperarm_r', 'thigh_l', 'thigh_r'];
const glb = (bones) => writeGlb({ json: { asset: { version: '2.0' }, nodes: [{ name: 'body' }, ...bones.map((name) => ({ name }))], ...(bones.length ? { skins: [{ joints: bones.map((_, i) => i + 1) }] } : {}) }, bin: Buffer.alloc(4) });
/** a computer with the man, the young man and the old man in the 3D library, and own files beside it */
function place() { const dir = tmp(), lib3d = path.join(dir, 'lib'), put = (f, b) => { const p = path.join(dir, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, b); return p; }; for (const n of ['man', 'youngman', 'oldman', 'youngwoman', 'youngindianman']) put(`lib/assets/models/person-${n}.glb`, glb(BONES)); const lib = new Library(path.join(dir, 'library')); return { dir, lib3d, put, lib, cast: (word, model = 'walk') => { const c = { word }; resolveCast({ objects: [{ kind: 'shot', model, cast: [c] }] }, lib, dir, [lib3d], () => {}); return c.file; } }; }

test('an own model file is used as it is, whatever words stand in its name; a missing one stops', () => {
  const { dir, put, cast } = place(), a = put('own-person.glb', glb(BONES)), b = put('ravi.glb', glb(BONES)); expect(cast(a)).toBe(a); expect(cast(b)).toBe(b); expect(cast('ravi.glb')).toBe(b); expect(bodyOf(a)).toMatchObject({ person: true, statue: false });
  expect(() => cast(path.join(dir, 'person-man.glb'))).toThrow(/person-man\.glb is not there.*no other model is taken instead/);
});
test('a statue does not slide along the road: the error names the nearest person who can move', () => {
  const { put, cast } = place(), s = put('young-woman-statue.glb', glb([])); expect(bodyOf(s).statue).toBe(true); for (const shot of ['walk', 'fall']) expect(() => cast(s, shot)).toThrow(new RegExp(`shot.${shot}: .*this model is a statue and cannot move.*"model": "young woman"`)); expect(cast(s, 'person')).toBe(s);
});
test('search: "young man" gives the young man first, the old man and the others stay', async () => {
  const { lib, lib3d } = place(), was = process.env.VENOXAL_3D_LIBRARY, first = async (q) => (await findAll(q, { lib, lists: async () => [] })).found[0]?.key;
  process.env.VENOXAL_3D_LIBRARY = lib3d;
  try { for (const [q, want] of [['young man', 'young man'], ['young woman', 'young woman'], ['old man', 'old man'], ['young indian man', 'young indian man'], ['man', 'man'], ['young man running', 'young man']]) expect(`${q}: ${await first(q)}`).toBe(`${q}: person:${want}`); } finally { if (was === undefined) delete process.env.VENOXAL_3D_LIBRARY; else process.env.VENOXAL_3D_LIBRARY = was; }
});
test('verify: what is only not loaded yet stands apart from what is broken, and a story loads it by itself', () => {
  const dir = tmp(), l3 = path.join(dir, 'lib3d'), put = (f, t) => { fs.mkdirSync(path.dirname(path.join(l3, f)), { recursive: true }); fs.writeFileSync(path.join(l3, f), t); }; const lib = new Library(path.join(dir, 'library')), item = (id) => ({ id, type: 'model3d', title: id, file: `media/${id}.glb`, license: 'cc0', source: 't', tags: [id], pose: { front: '+z', up: '+y', lengthM: 9, sure: 1 } });
  for (const id of ['v3d-dhow', 'v3d-gone', 'mine']) lib.add(item(id), Buffer.from(id)); put('assets/index.json', JSON.stringify({ items: [{ id: 'v3d-dhow', file: 'models/dhow.glb' }] })); put('assets/models/dhow.glb', 'v3d-dhow'); for (const id of ['v3d-dhow', 'v3d-gone']) fs.rmSync(path.join(lib.root, `media/${id}.glb`)); fs.writeFileSync(path.join(lib.root, 'media/mine.glb'), 'changed');
  const waiting = [], bad = lib.verify(waiting, [l3]); expect(waiting).toEqual(['v3d-dhow']); expect(bad.join('|')).toMatch(/v3d-gone: file missing.*mine: file changed/); const was = process.env.VENOXAL_3D_LIBRARY; process.env.VENOXAL_3D_LIBRARY = l3;
  try { const c = { word: 'v3d-dhow' }; resolveCast({ objects: [{ kind: 'shot', model: 'ship', cast: [c] }] }, lib, dir, [l3], () => {}); expect(c.file).toBe(path.join(lib.root, 'media/v3d-dhow.glb')); expect(fs.readFileSync(c.file, 'utf8')).toBe('v3d-dhow'); } finally { if (was === undefined) delete process.env.VENOXAL_3D_LIBRARY; else process.env.VENOXAL_3D_LIBRARY = was; }
});
test('shot.city: landmarks by name get model, place and size; two that are far apart do not go together; a thin city says so', () => {
  const o = cityOrder({ use: 'shot.city', place: 'Delhi', landmarks: ['Red Fort'], street: 'india' }); expect(o.landmarks[0]).toMatchObject({ model: 'got-mint-red-fort', high: 33 }); expect(o.street.look).toBe('india'); expect(cityOrder(o)).toEqual(o); expect(cityOrder({ use: 'shot.city', place: 'Qutub Minar' }).landmarks[0].high).toBe(72.5); expect(cityOrder({ use: 'shot.city', place: 'Delhi' })).toEqual({ use: 'shot.city', place: 'Delhi' });
  const bad = (x) => checkLandmarks({ use: 'shot.city', place: 'Delhi', ...x }); expect(bad({ landmarks: ['Red Fort', 'Jama Masjid'] })).toBe(''); expect(bad({ landmarks: ['Red Fort', 'Qutub Minar'] })).toMatch(/Qutub Minar stands 15\.\d km from Red Fort/); expect(bad({ landmarks: ['Blue Tower'] })).toMatch(new RegExp(`"Blue Tower" is not ready-made.*${LANDMARKS[0]}`)); expect(bad({ street: 'wide' })).toMatch(/street is "india"/);
  const house = (x, y) => ({ properties: { kind: 'building' }, geometry: { type: 'Polygon', coordinates: [[[77 + x / 97700, 28.6 + y / 110574]]] } }), few = Array.from({ length: 30 }, (_, i) => house(i * 10, 0)), many = Array.from({ length: 300 }, (_, i) => house(900 + (i % 20) * 5, 600 + i)); expect(cityHint({ features: [...few, ...many] }, [77, 28.6], 3000)).toMatch(/only 30 of them.*Fuller is "place": \[77\.0\d+, 28\.60\d+\]/); expect(cityHint({ features: many.map((_, i) => house(i % 30, i)) }, [77, 28.6], 3000)).toBe('');
});
