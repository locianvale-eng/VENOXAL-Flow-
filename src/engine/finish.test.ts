import assert from 'node:assert/strict';
import test from 'node:test';
import { FINISHES, finishOf, finishProblem, gainAt, lookColor, parseCube, sceneGain, throughCube, type RGB } from './finish';

const near = (a: number[], b: number[], e = 1e-6) => a.every((x, i) => Math.abs(x - b[i]) <= e);
test('wrong finish values are named', () => {
  for (const ok of [undefined, false, 'cinematic', { name: 'clean', strength: 0.5 }, { lut: 'a.cube' }]) assert.equal(finishProblem(ok), '');
  assert.match(finishProblem('sepia'), /cinematic, clean, documentary/); assert.match(finishProblem({ name: 'clean', glows: 1 }), /glows/); assert.match(finishProblem({ lut: 'a.png' }), /\.cube/); assert.match(finishProblem({ grain: 'much' }), /number/);
});
test('every look keeps black dark and white white, and never turns brightness around', () => {
  for (const f of Object.values(FINISHES)) { let last = -1; for (let i = 0; i <= 32; i++) { const c = lookColor(f, [i / 32, i / 32, i / 32]), l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; assert.ok(l >= last - 1e-9); last = l; } assert.ok(Math.max(...lookColor(f, [0, 0, 0])) < 0.05); assert.ok(Math.min(...lookColor(f, [1, 1, 1])) > 0.97); }
  assert.ok(near(lookColor(finishOf({ name: 'cinematic', strength: 0 }), [0.2, 0.5, 0.7]), [0.2, 0.5, 0.7]));
});
test('scenes come closer to each other, a dark one stays darker', () => {
  const f = FINISHES.cinematic, dark: RGB = [0.1, 0.14, 0.2], light: RGB = [0.75, 0.7, 0.6], a = sceneGain(dark, f).map((g, i) => g * dark[i]), b = sceneGain(light, f).map((g, i) => g * light[i]);
  assert.ok(b[1] - a[1] < light[1] - dark[1]); assert.ok(a[1] < b[1]); assert.ok(b[0] / b[2] < light[0] / light[2]);
});
test('the gain is constant inside a scene and changes only in the transition', () => {
  const s = [{ start: 0, end: 3.4, over: 0, gain: [1, 1, 1] as RGB }, { start: 3, end: 6, over: 0.4, gain: [1.1, 1, 0.9] as RGB }];
  assert.deepEqual(gainAt(s, 2.9), [1, 1, 1]); assert.ok(near(gainAt(s, 3.2), [1.05, 1, 0.95])); assert.deepEqual(gainAt(s, 3.5), gainAt(s, 5.9)); assert.deepEqual(gainAt([], 1), [1, 1, 1]);
});
test('.cube tables are read: 3D, 1D, comments, own range, and mistakes are told', () => {
  const id = ['TITLE "x"', '# note', 'LUT_3D_SIZE 2']; for (let i = 0; i < 8; i++) id.push(`${i & 1} ${(i >> 1) & 1} ${i >> 2}`);
  const c = parseCube(id.join('\n')); assert.ok(near(throughCube(c, [0.2, 0.55, 0.9]), [0.2, 0.55, 0.9]));
  const inv = parseCube('LUT_1D_SIZE 2\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 1 1 1\n1 1 1\n0 0 0'); assert.ok(near(throughCube(inv, [0.25, 0, 1]), [0.75, 1, 0]));
  assert.throws(() => parseCube('LUT_3D_SIZE 2\n0 0 0'), /8 rows expected, 1 found/); assert.throws(() => parseCube('hello'), /SIZE/);
});
