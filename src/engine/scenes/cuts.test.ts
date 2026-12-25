import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CUTS } from './cuts';
import { checkOrder, expandCut, expandScene, SCENES, syncLabels } from './presets';

test('every cut-away has a catalogue line and an example that works', () => {
  for (const [use, c] of Object.entries(CUTS)) {
    assert.ok(SCENES[use].what.length > 20); assert.equal(checkOrder({ use, ...c.example }), '');
    const v = expandCut({ use, ...c.example }, 5); assert.equal(v.type, 'blender'); assert.equal(v.spec.camera.at(-1).t, 5); assert.ok(v.spec.camera.every((k: any, i: number, a: any[]) => !i || k.t > a[i - 1].t));
  }
});
test('the names of models and parts are the ones the Blender side knows', () => {
  const py = readFileSync('scripts/blender/cutaway.py', 'utf8');
  for (const [use, c] of Object.entries(CUTS)) { const at = py.indexOf(`def ${use.slice(4)}(self)`), def = (n: string) => { const i = py.indexOf(`def ${n}(self`); return i < 0 ? '' : py.slice(i, py.indexOf('\n    def ', i + 5)); }, body = def(use.slice(4)) + (use === 'cut.iceberg' ? def('dirtberg') + def('bergshape') + def('counter') : ''); assert.ok(at > 0, use); for (const p of c.parts) assert.ok(body.includes(`'${p}'`), `${use}: ${p}`); for (const m of c.may ?? []) assert.ok(body.includes(`'${m}'`), `${use}: ${m}`); }
});
test('wrong fields are explained', () => {
  assert.match(checkOrder({ use: 'cut.icebreg' }), /Did you mean|Use one of/);
  assert.match(checkOrder({ use: 'cut.iceberg', parts: { top: 'x' } }), /has no part top.*above, below/);
  assert.match(checkOrder({ use: 'cut.mountain', inside: 'lift' }), /cave, bunker, tunnel/);
  assert.match(checkOrder({ use: 'cut.trench', marks: ['deep'] }), /list of depths/);
  assert.match(checkOrder({ use: 'cut.trench', marks: [6000], deepest: 4000 }), /less than/);
  assert.throws(() => expandScene({ use: 'cut.dam' }, 4), /make\.mjs/);
});
test('words appear when they are spoken, marks get their unit', () => {
  const v = expandCut({ use: 'cut.trench', marks: [2000], parts: { bottom: 'Deepest point' } }, 6), cut = v.spec.objects[0];
  syncLabels(v.spec, [{ text: 'the', start: 3 }, { text: 'deepest', start: 3.4 }, { text: 'point.', start: 3.8 }]);
  assert.equal(cut.parts.bottom.t, 3.4); assert.equal(cut.parts.bottom.auto, undefined); assert.equal(cut.marks[0].label, '2,000 m');
});

test('an iceberg under dirt: sizes in metres, the ice comes out on its word', () => {
  const o = { use: 'cut.iceberg', cover: 'dirt', size: [30, 60], depth: 26, grounded: true, parts: { ice: 'Ice' } }; assert.equal(checkOrder(o), ''); const v = expandCut(o, 7), cut = v.spec.objects[0]; assert.deepEqual(cut.size, [30, 60]); assert.equal(cut.depth, 26);
  syncLabels(v.spec, [{ text: 'solid', start: 3 }, { text: 'ice', start: 4.2 }]); assert.equal(cut.reveal, 4.2); assert.equal(cut._revealAuto, undefined); assert.match(checkOrder({ ...o, cover: 'mud' }), /dirt/); assert.match(checkOrder({ ...o, size: 30 }), /size/);
});
