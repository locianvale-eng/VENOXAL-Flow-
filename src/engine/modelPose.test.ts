import test from 'node:test';
import assert from 'node:assert/strict';
import { detectPose, frontFromBones, kindOf, poseBasis, type Axis } from './modelPose';

/** points of simple shapes looking along +Z, then turned so that they look along another axis */
const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, n = 6) => { const o: number[][] = []; for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) for (let k = 0; k <= n; k++) o.push([x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * j) / n, z0 + ((z1 - z0) * k) / n]); return o; };
const plane = [...box(-2, 2, 0, 4, -42, 42, 24), ...box(-44, 44, 1, 2, -6, 6, 20), ...box(-14, 14, 4, 5, -42, -36), ...box(-15, -13, 4, 14, -42, -36), ...box(13, 15, 4, 14, -42, -36)];
const ship = Array.from({ length: 41 }, (_, i) => { const z = -100 + i * 5, w = z > 50 ? 15 * (1 - (z - 50) / 52) : 15; return box(-w, w, 0, 14, z, z, 3); }).flat().concat(box(-12, 12, 14, 40, -90, -75));
const man = [...box(-0.25, 0.25, 0.8, 1.5, -0.12, 0.12), ...box(-0.1, 0.1, 1.5, 1.75, -0.1, 0.1), ...box(-0.2, -0.05, 0.05, 0.8, -0.07, 0.07), ...box(0.05, 0.2, 0.05, 0.8, -0.07, 0.07), ...box(-0.2, 0.2, 0, 0.05, -0.08, 0.2)];
const turn = (p: number[][], f: (v: number[]) => number[]) => p.flatMap(f);
const views: [Axis, (v: number[]) => number[]][] = [['+z', (v) => v], ['-z', ([x, y, z]) => [-x, y, -z]], ['+x', ([x, y, z]) => [z, y, -x]], ['-x', ([x, y, z]) => [-z, y, x]]];
test('B8: planes, ships and people are found the right way round whatever the file does', () => {
  for (const [front, f] of views) { assert.equal(detectPose(turn(plane, f), 'plane').front, front, `plane ${front}`); assert.equal(detectPose(turn(ship, f), 'ship').front, front, `ship ${front}`); assert.equal(detectPose(turn(man, f), 'person').front, front, `man ${front}`); }
});
test('B8: Z-up files, real size, correction by hand', () => {
  const z = detectPose(turn(ship, ([x, y, z0]) => [x, -z0, y]), 'ship'); assert.equal(z.up, '+z'); assert.equal(z.front, '-y');
  assert.equal(detectPose(turn(plane, (v) => v), 'plane').lengthM, 88); assert.equal(detectPose(turn(plane, (v) => v.map((x) => x / 40)), 'plane').lengthM, 40);
  const own = detectPose(turn(plane, (v) => v), 'plane', { front: '-x', lengthM: 73 }); assert.deepEqual([own.front, own.lengthM, own.sure], ['-x', 73, 1]);
  assert.deepEqual(poseBasis({ front: '+z', up: '+y' }), [[1, 0, 0], [0, 1, 0], [0, 0, 1]]); assert.throws(() => poseBasis({ front: '+y', up: '-y' }));
  assert.equal(kindOf('antonov_an-225_mriya.glb'), 'plane'); assert.equal(kindOf('Cargo ship low poly'), 'ship'); assert.equal(kindOf('walking man'), 'person');
});
test('C4: a skeleton tells the front, whatever its bones are called', () => {
  const at = (l: string, r: string, x: number, z = 0) => [{ name: l, at: [x, 1, z] }, { name: r, at: [-x, 1, -z] }];
  assert.equal(frontFromBones([...at('Fist.L', 'Fist.R', 0.4), ...at('Foot.L', 'Foot.R', 0.1), { name: 'Hips', at: [0, 1, 0] }]), '+z');
  assert.equal(frontFromBones([...at('mixamorigLeftHand', 'mixamorigRightHand', -0.4), ...at('mixamorigLeftFoot', 'mixamorigRightFoot', -0.1)]), '-z');
  assert.equal(frontFromBones([...at('hand_l', 'hand_r', 0, 0.4), ...at('foot_l', 'foot_r', 0, 0.1)]), '-x');
  assert.equal(frontFromBones([{ name: 'Skull', at: [0, 1, 0] }, { name: 'Roll', at: [0, 0, 0] }]), null);
});
test('C4: more names are understood', () => { for (const [n, k] of [['C17 Globemaster III', 'plane'], ['Miljet', 'plane'], ['Trawler', 'ship'], ['quaternius__characters__Suit_Male', 'person'], ['NormalCar1', 'car'], ['Farmer', 'person'], ['White Eagle', 'animal']]) assert.equal(kindOf(n), k, n); });
