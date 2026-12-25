// Labels and rulers that hold on to things of a 3D scene.
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPins, checkedText, metres, pinProblems, pinSounds, pointOf, project, written } from './lib/pins3d.mjs';

// a camera 100 m above the ground that looks straight down; picture 9:16; the island is 30 x 60 m
const W = 1080, H = 1920, safe = { x: 60, y: 150, w: 960, h: 1000 }, tan = Math.tan((25 * Math.PI) / 180), at = [0, 0, 0];
const holds = { center: [0, 0, 1], top: [0, 0, 2], left: [-15, 0, 0], right: [15, 0, 0], front: [0, -30, 0], back: [0, 30, 0], bottom: [0, 0, -26], waterline: [0, 0, 0] };
const track = (move = () => at) => ({ fps: 30, frames: 90, aspect: W / H, metres: true, names: { island: { at: Array.from({ length: 90 }, (_, f) => move(f)), turn: [0], holds }, far: { at: [[700, 0, 0]], turn: [0], holds } }, cam: Array.from({ length: 90 }, () => [0, -20, 150, 1, 0, 0, 0, 1, 0, 0, 0, 1, tan]) });
const opts = { W, H, safe };

test('a point of the world lands where the camera sees it', () => {
  const t = track(), p = project(t, 0, [0, -20, 0]); assert.deepEqual(p.map((x) => +x.toFixed(6)), [0.5, 0.5, 150]); assert.ok(project(t, 0, [10, -20, 0])[0] > 0.5 && project(t, 0, [0, 0, 0])[1] < 0.5); assert.ok(Number.isNaN(project(t, 0, [0, 0, 200])[0]), 'behind the camera');
  t.names.island.turn = [Math.PI / 2]; assert.deepEqual(pointOf(t, 'island.right', 0).map((x) => +x.toFixed(6)), [0, 15, 0]); assert.throws(() => pointOf(t, 'island.roof', 0), /It has: center/); assert.throws(() => pointOf(t, 'ship', 0), /The things are: island, far/);
});
test('rulers count true metres and a wrong number stops the video', () => {
  const said = [], [a, b] = buildPins([{ type: 'ruler', from: 'island.left', to: 'island.right', text: '30 m', t: 0 }, { type: 'ruler', from: 'island.front', to: 'island.back', t: 0 }], track(), 3, { ...opts, say: (x) => said.push(x) });
  assert.equal(a.value, 30); assert.equal(b.value, 60); assert.match(said.join('\n'), /= 30 m/); assert.ok(a.a0 && a.a.length === a.b.length); assert.throws(() => buildPins([{ type: 'ruler', from: 'island.left', to: 'island.right', text: '45 m', t: 0 }], track(), 3, { ...opts, where: 'Scene 2' }), /Scene 2.*45 m.*30 m/s);
  const deep = buildPins([{ type: 'ruler', from: 'island.waterline', to: 'island.bottom', t: 0 }], track(), 3, opts)[0]; assert.equal(deep.value, 26);
  assert.equal(written(metres(700)), '700 m'); assert.equal(written(metres(12345)), '12.3 km'); assert.equal(checkedText('about 31 m wide', 30).before, 'about '); assert.equal(checkedText('wide', 30), null);
});
test('a ruler stands beside the thing and moves with it', () => {
  const r = buildPins([{ type: 'ruler', from: 'island.left', to: 'island.right', t: 0 }], track((f) => [f * 0.1, 0, 0]), 3, opts)[0], one = project(track(), 0, [-15, 0, 0]);
  assert.ok(Math.abs(r.a[0][1] - one[1]) > 0.05, 'not across the island'); assert.ok(r.a.at(-1)[0] > r.a[0][0] + 0.04, 'moves with it'); assert.ok(Math.abs((r.b[0][0] - r.a[0][0]) - (r.b.at(-1)[0] - r.a.at(-1)[0])) < 1e-3);
});
test('two rulers and a label keep clear of each other, the captions and the edge', () => {
  const l = buildPins([{ type: 'ruler', from: 'island.left', to: 'island.right', t: 0 }, { type: 'ruler', from: 'island.front', to: 'island.back', t: 0 }, { type: 'label', at: 'island.top', text: 'Dirt island', t: 0 }], track(), 3, opts); assert.equal(l.length, 3);
  for (const p of l) for (const q of [p.a?.[0], p.b?.[0]].filter(Boolean)) assert.ok(q[0] * W > safe.x - 1 && q[0] * W < safe.x + safe.w + 1 && q[1] * H > safe.y - 1 && q[1] * H < safe.y + safe.h + 1, `${p.kind} ${q}`);
});
test('mistakes in labels are explained, sounds follow the labels', () => {
  const bad = (o, re) => assert.match(pinProblems([o], 'Scene 1', ['island']).join('\n'), re); bad({ type: 'star', at: 'island' }, /label, arrow, ring, ruler/); bad({ type: 'ruler', from: 'island.left' }, /needs "from" and "to"/); bad({ at: 'island' }, /needs "text"/); bad({ at: 'ship', text: 'x' }, /there is no "ship"/); bad({ at: 'island', text: 'x', colour: 'red' }, /does not know "colour"/); assert.deepEqual(pinProblems([{ at: 'island.top', text: 'x' }], 'Scene 1', ['island']), []);
  assert.ok(pinSounds(buildPins([{ type: 'ruler', from: 'island.left', to: 'island.right', t: 1 }], track(), 3, opts)).length > 0);
});
