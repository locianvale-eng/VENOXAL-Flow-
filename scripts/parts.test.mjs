// Rotors, propellers and wheels are cut out of one-piece models and turn; whatever is not clearly one stays whole.
import assert from 'node:assert/strict';
import { test } from 'bun:test';
import { meshes, readGlb, slice, triangles, writeGlb } from './lib/glb.mjs';
import { letTurn } from './lib/parts.mjs';

/** one mesh from triangles [[p, p, p], ...] */
function glbOf(tris) {
  const at = new Map(), P = [], I = []; for (const t of tris) for (const p of t) { const k = p.map((v) => v.toFixed(5)).join(); if (!at.has(k)) { at.set(k, P.length); P.push(p); } I.push(at.get(k)); }
  const pos = Buffer.from(Float32Array.from(P.flat()).buffer), idx = Buffer.from(Uint32Array.from(I).buffer), lo = [0, 1, 2].map((k) => Math.min(...P.map((p) => p[k]))), hi = [0, 1, 2].map((k) => Math.max(...P.map((p) => p[k])));
  return readGlb(writeGlb({ json: { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }], buffers: [{ byteLength: pos.length + idx.length }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: pos.length }, { buffer: 0, byteOffset: pos.length, byteLength: idx.length }], accessors: [{ bufferView: 0, componentType: 5126, count: P.length, type: 'VEC3', min: lo, max: hi }, { bufferView: 1, componentType: 5125, count: I.length, type: 'SCALAR' }] }, bin: Buffer.concat([pos, idx]) }));
}
const quad = (a, b, c, d) => [[a, b, c], [a, c, d]], grid = (n, m, f) => Array.from({ length: n * m }, (_, q) => { const i = q % n, j = Math.floor(q / n); return quad(f(i / n, j / m), f((i + 1) / n, j / m), f((i + 1) / n, (j + 1) / m), f(i / n, (j + 1) / m)); }).flat();
/** a box with n x n fields on each side */
const box = ([x0, y0, z0], [x1, y1, z1], n = 6) => { const l = (a, b, t) => a + (b - a) * t; return [x0, x1].flatMap((x) => grid(n, n, (u, v) => [x, l(y0, y1, u), l(z0, z1, v)])).concat([y0, y1].flatMap((y) => grid(n, n, (u, v) => [l(x0, x1, u), y, l(z0, z1, v)])), [z0, z1].flatMap((z) => grid(n, n, (u, v) => [l(x0, x1, u), l(y0, y1, v), z]))); };
const wheel = (x0, x1, y, z, r) => { const p = (x, a, k) => [x, y + Math.cos(a * Math.PI * 2) * r * k, z + Math.sin(a * Math.PI * 2) * r * k]; return [...grid(64, 10, (u, v) => p(x0 + (x1 - x0) * v, u, 1)), ...[x0, x1].flatMap((x) => grid(64, 8, (u, v) => p(x, u, 1 - v * 0.999)))]; };
const wheels = (r = [0.5, 0.5]) => [-1.4, 1.4].flatMap((z, i) => [[-1, -0.7], [0.7, 1]].flatMap(([a, b]) => wheel(a, b, r[i], z, r[i]))), body = box([-1, 0.7, -2.5], [1, 2, 2.5]);
/** joins each wheel to the body, as in a model that is one single piece */
const glue = [-1.4, 1.4].flatMap((z) => [-0.7, 0.7].map((x) => [[x, 1, z], [x * 0.99, 0.7, z], [x, 1, z + 0.049]]));

test('loose wheels turn forward about their own middle, and the clip is called Move', () => {
  const r = letTurn(glbOf([...body, ...wheels()]), { kind: 'car' }); assert.deepEqual(r.parts, ['wheel', 'wheel', 'wheel', 'wheel']);
  const g = readGlb(writeGlb(r.glb)), [a] = g.json.animations, nodes = a.channels.map((c) => g.json.nodes[c.target.node]); assert.equal(a.name, 'Move'); assert.equal(nodes.length, 4);
  for (const n of nodes) { assert.match(n.name, /^wheel \d$/); assert.ok(Math.abs(n.translation[1] - 0.5) < 0.02 && Math.abs(Math.abs(n.translation[2]) - 1.4) < 0.02, n.translation.join()); assert.ok(Math.abs(n.extras.radius - 0.5) < 0.03); }
  const s = a.samplers[0], v = g.json.accessors[s.output], view = g.json.bufferViews[v.bufferView], q = g.bin.readFloatLE((view.byteOffset ?? 0) + 16); assert.ok(q > 0.1, 'top of the wheel goes to the front');
});
test('wheels that are one piece with the body are cut out as a round disc, nothing gets lost', () => {
  const glb = glbOf([...body, ...wheels(), ...glue]), before = triangles(glb), r = letTurn(glb, { kind: 'truck' }); assert.equal(r.parts.length, 4, r.why); assert.ok(triangles(r.glb) >= before);
  for (const p of r.detail) assert.ok(Math.abs(p.radius - 0.5) < 0.03, `${p.radius}`);
});
test('a missing wheel, a boat and a model that moves already stay whole, with the reason', () => {
  const three = letTurn(glbOf([...body, ...wheels().slice(0, -3328)]), { kind: 'car' }); assert.deepEqual(three.parts, []); assert.match(three.why, /wheels/);
  const plain = glbOf(body), heli = letTurn(plain, { kind: 'helicopter' }); assert.equal(heli.glb, plain); assert.match(heli.why, /rotor/);
  assert.deepEqual(letTurn(glbOf(body), { kind: 'ship' }).parts, []); const g = letTurn(glbOf([...body, ...wheels()]), { kind: 'car' }).glb; assert.match(letTurn(g, { kind: 'car' }).why, /moves already/);
});
test('a rotor of four equal blades on a helicopter turns about its mast', () => {
  const blades = [0, 1, 2, 3].flatMap((i) => box([0.1, 2.5, -0.12], [4, 2.54, 0.12], 8).map((t) => t.map(([x, y, z]) => { const a = i * Math.PI / 2 + 0.3; return [x * Math.cos(a) - z * Math.sin(a), y, x * Math.sin(a) + z * Math.cos(a)]; }))), mast = box([-0.15, 1.9, -0.15], [0.15, 2.52, 0.15], 4);
  const r = letTurn(glbOf([...body, ...mast, ...blades]), { kind: 'helicopter', name: 'Test helicopter' }); assert.deepEqual(r.parts, ['rotor'], r.why); const [c] = r.detail.map((p) => p.center); assert.ok(Math.hypot(c[0], c[2]) < 0.15, c.join());
});
test('slice puts new corners exactly on the surface', () => {
  const g = slice(glbOf(quad([0, 0, 0], [2, 0, 0], [2, 2, 0], [0, 2, 0])), [{ near: () => true, d: (p) => p[0] - 1 }]), [m] = meshes(g); for (let i = 0; i < m.index.length; i += 3) { const x = [0, 1, 2].map((c) => m.points[m.index[i + c]][0] - 1); assert.ok(x.every((v) => v >= -1e-6) || x.every((v) => v <= 1e-6)); } assert.ok(triangles(g) > 2);
});
