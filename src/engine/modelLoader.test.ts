import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { zipSync } from 'three/examples/jsm/libs/fflate.module.js';
import { instantiateModel, isModelSet, normalizeModel, packModelFiles, parseModel } from './modelLoader';

// Node has no ProgressEvent, which three.js needs to load the .bin
(globalThis as any).ProgressEvent ??= class extends Event { constructor(t: string, o: object) { super(t); Object.assign(this, o); } };
const fixture = (n: string) => new Blob([fs.readFileSync(new URL(`../../tests/fixtures/models/${n}`, import.meta.url))]);
const boxOf = (o: THREE.Object3D) => new THREE.Box3().setFromObject(o, true);
const near = (a: number, b: number, d = 0.02) => assert.ok(Math.abs(a - b) < d, `${a} is not near ${b}`);
const split = async (name: string) => {
  const b = new Uint8Array(await fixture(name).arrayBuffer()), dv = new DataView(b.buffer), n = dv.getUint32(12, true), json = JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + n)));
  json.buffers[0].uri = 'my model.bin';
  return { gltf: new File([JSON.stringify(json)], 'car.gltf'), bin: new File([b.subarray(28 + n)], 'my model.bin') };
};

test('a model far from its own pivot stands in the middle, on the ground, 2.4 units big', async () => {
  const m = await parseModel(fixture('offcentre.glb'), 'offcentre.glb'), b = boxOf(m.object), c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
  near(c.x, 0); near(c.z, 0); near(b.min.y, 0); near(Math.max(s.x, s.y, s.z), 2.4);
});
test('the root transform of a file is kept (a turned or scaled root)', () => {
  const root = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 4)); root.rotation.y = Math.PI / 2; root.scale.setScalar(3); root.position.set(50, 9, -7);
  const s = boxOf(normalizeModel(root)).getSize(new THREE.Vector3());
  near(s.x, 2.4); near(s.z, 0.6);
});
test('GLB and FBX animations play, and each copy of a rigged model has its own pose', async () => {
  for (const f of ['animated.glb', 'animated.fbx']) {
    const m = await parseModel(fixture(f), f);
    assert.ok(m.animations.length > 0, `${f} has an animation`);
    const a = instantiateModel(m), b = instantiateModel(m), pa = a.play()!, d = m.animations[0].duration;
    const top = (o: THREE.Object3D) => { o.updateMatrixWorld(true); let bone!: THREE.Object3D; o.traverse((x) => { if (x.name === 'Top') bone = x; }); return bone.getWorldQuaternion(new THREE.Quaternion()); };
    pa(0); const q0 = top(a.object), rest = top(b.object); pa(d / 2); const q1 = top(a.object);
    assert.ok(q0.angleTo(q1) > 1, `${f} moves (${q0.angleTo(q1)})`);
    near(top(b.object).angleTo(rest), 0);
    pa(0); near(top(a.object).angleTo(q0), 0, 0.001);   // going back in time gives the same pose again
  }
});
test('a GLTF needs its .bin: both together or zipped work, alone it says which file is missing', async () => {
  const { gltf, bin } = await split('offcentre.glb');
  await assert.rejects(parseModel(gltf, 'car.gltf'), /my model\.bin.*Pick all the files together/);
  assert.ok(isModelSet(['car.gltf', 'my model.bin', 'x.png']) && !isModelSet(['a.mp3', 'car.gltf']));
  const zip = await packModelFiles([gltf, bin]);
  assert.equal(zip.name, 'car.zip');
  near(boxOf((await parseModel(zip, zip.name)).object).min.y, 0);
  const nested = zipSync({ 'car/scene.gltf': new Uint8Array(await gltf.arrayBuffer()), 'car/my model.bin': new Uint8Array(await bin.arrayBuffer()), '__MACOSX/car/._scene.gltf': new Uint8Array(4) });
  assert.ok((await parseModel(new Blob([nested as BlobPart]), 'x.zip')).object);
});
test('bad files give a real reason', async () => {
  await assert.rejects(parseModel(new Blob(['nonsense']), 'a.glb'), /a\.glb.*damaged/);
  await assert.rejects(parseModel(new Blob(['x']), 'a.zip'), /not a readable ZIP/);
  await assert.rejects(parseModel(new Blob(['# nothing']), 'a.obj'), /a\.obj.*no visible 3D shape/);
  await assert.rejects(parseModel(new Blob(['x']), 'a.pdf'), /not a 3D model/);
});
