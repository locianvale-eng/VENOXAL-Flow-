import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { measurePose } from './modelMeasure';

/** a simple aeroplane: long body, wings forward of the middle, tail fin and tail wings at the back, nose along `front` */
function plane(turn: number): THREE.Group {
  const g = new THREE.Group(), box = (sx: number, sy: number, sz: number, x: number, y: number, z: number) => { const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz, 6, 6, 6)); m.position.set(x, y, z); g.add(m); };
  box(1, 1, 10, 0, 0, 0); box(10, 0.15, 1.4, 0, 0, 0.8); box(3, 0.12, 0.8, 0, 0.2, -4.6); box(0.15, 2, 1, 0, 1.2, -4.5);
  g.rotation.y = turn; const out = new THREE.Group(); out.add(g); return out;
}
test('the nose of an unchecked plane file is found, whichever way it was saved', () => {
  assert.equal(measurePose(plane(0), 'jet plane').front, '+z'); assert.equal(measurePose(plane(Math.PI / 2), 'jet plane').front, '+x'); assert.equal(measurePose(plane(Math.PI), 'jet plane').front, '-z');
});
