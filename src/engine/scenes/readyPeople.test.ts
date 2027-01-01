import test from 'node:test';
import assert from 'node:assert/strict';
import { checkOrder, expandScene, isShot, SCENES } from './presets';
import { mapView, type LL } from './mapView';
import { planWalk, walkAt } from './personElement';
import { FALL, landed, partsAt, sideOf, standAt, stepOf, walkedOn, type GroundShot, type PersonSheet } from './readyPeople';

const clip = (o: object) => ({ pre: 0, loop: 30, fps: 30, w: 300, h: 700, foot: [150, 680] as [number, number], ...o });
const CLIPS = { walk: { loop: 34, metres: 1.47 }, run: { loop: 22, metres: 2.69 }, idle: { loop: 117 }, wave: { pre: 14, loop: 50 }, fall: { loop: 66 }, talk: { loop: 120 } };
const sheet: PersonSheet = { ppm: 400, tall: 1.75, sides: 16, cams: [10, 50], shadowScale: 4, clips: Object.fromEntries(Object.entries(CLIPS).flatMap(([k, c]) => [10, 50].map((d) => [`${k}-${d}`, clip(c)]))) };
const base = { people: true };

test('a move plays its way in once, then the loop, and goes out the way it came in', () => {
  const acts = [{ t: 0, do: 'idle' }, { t: 1, do: 'wave' }, { t: 4, do: 'idle' }], at = (t: number) => partsAt(sheet, acts, t).at(-1)!;
  assert.equal(at(1.2).i, 6); assert.equal(at(1 + 14 / 30 + 0.01).i, 14); assert.equal(at(1 + 64 / 30 + 0.01).i, 14);
  const out = [4, 4.1, 4.2, 4.3].map((t) => at(t + 0.001)); assert.ok(out.every((p) => p.move === 'wave')); assert.deepEqual(out.map((p) => p.i), [...out.map((p) => p.i)].sort((a, b) => b - a)); assert.equal(at(5).move, 'idle'); assert.equal(at(5).a, 1);
});
test('who falls lands and stands before anything else happens', () => {
  assert.deepEqual(landed([{ t: 1, do: 'fall' }, { t: 1.2, do: 'wave' }]), [{ t: 1, do: 'fall' }, { t: 1 + FALL, do: 'wave' }]); assert.deepEqual(landed([{ t: 0, do: 'fall' }]).at(-1), { t: FALL, do: 'idle' });
});
test('the side follows the way on the picture', () => {
  for (const [sx, sy, side] of [[0, 10, 0], [10, 0, 4], [0, -10, 8], [-10, 0, 12]]) assert.equal(sideOf(sheet, stepOf(sx, sy, 50, 100).deg), side);
});
test('on ready ground the steps are as long as the way walked', () => {
  for (const go of ['right', 'left', 'near', 'away'] as const) for (const plate of [null, { u: 1.1, top: -0.43, bottom: 0.43, high: 1.4 }]) {
    const s: GroundShot = { model: 'man', acts: [{ t: 0, do: 'walk' }], go, plate }, way = walkedOn(s, 6, 9 / 16), z = (t: number) => (plate?.high ?? 1.4) / standAt(s, t, 6, 9 / 16).v, x = (t: number) => standAt(s, t, 6, 9 / 16).u * z(t);
    for (const t of [1, 3, 5]) assert.ok(Math.abs(Math.hypot(x(t + 0.1) - x(t), z(t + 0.1) - z(t)) / way(t, t + 0.1) - 1) < 0.02);
    for (const t of [0, 3, 6]) { const a = standAt(s, t, 6, 9 / 16); assert.ok(a.v > a.win.v - a.win.h / 2 && a.v < a.win.v + a.win.h / 2); if (plate) assert.ok(a.win.u - (a.win.h * 9) / 32 >= -1.1001 && a.win.v + a.win.h / 2 <= 0.4301); }
  }
});
test('on a map the foot stays on its place while the camera turns, zooms and the person walks', () => {
  const W = 360, H = 640, px = 60, P: LL[] = [[10, 45], [30, 40]];
  for (const kind of ['flat', 'globe'] as const) {
    const view = (t: number) => mapView(kind, { lon: 18 + t, lat: 42, zoom: 4 + t * 0.1, pitch: 40, bearing: t * 4 }, W, H), w = planWalk(sheet, { type: 'person', t: 0.4 }, P, view, 8, px);
    for (const t of [1, 2, 3]) { const d = 0.1, a = walkAt(w, t), b = walkAt(w, t + d), v = view(t), p = v.at(w.where(t))!, q = v.at(w.where(t + d))!, m = (b.metres - a.metres) * px, r = (a.deg * Math.PI) / 180;   // what the picture's foot moves against the body = what the place moves
      assert.ok(Math.hypot(m * Math.sin(r) - (q[0] - p[0]), m * Math.cos(r) * Math.sin((w.cam * Math.PI) / 180) - (q[1] - p[1])) < 0.25); }
    assert.equal(w.acts.at(-1)!.do, 'idle'); assert.equal(walkAt(w, 7.9).metres, walkAt(w, 7.5).metres);
  }
});
test('shot.cutout becomes a live scene: map, globe, ground, photo', () => {
  const make = (o: object) => expandScene({ use: 'shot.cutout', ...o }, 6, base); assert.equal(isShot('shot.cutout'), false); assert.ok(SCENES['shot.cutout']);
  const m = make({ from: 'Cairo', to: 'Baghdad', elements: [{ type: 'flag', at: 'Cairo' }] }); assert.equal(m.scene, 'map'); assert.deepEqual(m.elements.map((e: any) => e.type), ['person', 'flag']); assert.equal(m.elements[0].to, 'Baghdad');
  assert.equal(make({ place: 'India', view: 'globe' }).view, 'globe'); const g = make({ go: 'left' }); assert.equal(g.scene, 'cutout'); assert.equal(g.ground, 'grass'); assert.deepEqual(g.acts, [{ t: 0, do: 'walk' }]);
  assert.equal(make({ background: 'waves', action: 'talk' }).ground, undefined); assert.throws(() => expandScene({ use: 'shot.cutout', place: 'India' }, 6), /npm run video/);
});
test('wrong orders are said in words', () => {
  const bad = (o: object) => checkOrder({ use: 'shot.cutout', ...o });
  for (const [o, why] of [[{ action: 'swim' }, /shot\.person/], [{ place: 'India', ground: 'snow' }, /not on a map/], [{ from: 'India' }, /"from" and "to"/], [{ ground: 'lava' }, /grass/], [{ actions: [{ do: 'wave' }] }, /word/]] as [object, RegExp][]) assert.match(bad(o), why);
  assert.equal(bad({ place: 'India', action: 'wave' }), ''); assert.match(checkOrder({ use: 'map.globe', elements: [{ type: 'person' }] }), /needs "at"/);
});
