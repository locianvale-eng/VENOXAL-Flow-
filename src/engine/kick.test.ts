import assert from 'node:assert/strict';
import test from 'node:test';
import { beatsOf, chooseKicks, CREEP, extrasAt, kick, kickReport, planKicks, planOfSpec, windowAt, type KickWindow } from './kick';
import { checkOrder, expandScene, THEMES } from './scenes/presets';

const speed = (gap: number, dt = 0.01) => Array.from({ length: Math.round(gap / dt) }, (_, i) => (kick((i + 1) * dt, gap) - kick(i * dt, gap)) / dt);
test('kick: half speed after 0.27 s, 0.9 s wide, lands softly, creeps on at a tenth of the peak', () => {
  const v = speed(2.6), top = Math.max(...v), on = v.findIndex((x) => x >= top / 2) / 100, off = v.map((x) => x >= top / 2).lastIndexOf(true) / 100, late = v[220] / top;
  assert.ok(Math.abs(on - 0.27) < 0.03, `half speed at ${on}`); assert.ok(Math.abs(off - on - 0.9) < 0.06, `width ${off - on}`);
  assert.ok(Math.abs(late - CREEP) < 0.02, `creep ${late}`); assert.ok(v.every((x, i) => i < 3 || x > top * 0.02), 'never stands still');
  assert.equal(kick(0, 2), 0); assert.equal(kick(9, 2), 1); assert.equal(kick(1.1, 1.1, true), 1);   // exact: there when the time is over
});
const words = (n: number) => Array.from({ length: n }, (_, i) => ({ text: i % 5 === 3 ? 'Portugal' : i % 7 === 2 ? 'mountains' : 'the', start: +(0.31 + i * 0.37).toFixed(2) }));
const safe = { tilt: true, pitch: () => 0, safe: () => true };
test('moves start on spoken words, 1.5 to 3 s apart, and never twice the same', () => {
  for (let seed = 0; seed < 40; seed++) {
    const beats = beatsOf(words(54)), plan = planKicks([], 20, { beats, seed }), at = plan.map((m) => m.t), said = new Set(beats.words!.map((w) => w[0]));
    assert.ok(at.length >= 7, `${at.length} moves`); at.forEach((t, i) => { assert.ok(said.has(t), `${t} is not a word`); if (i) assert.ok(t - at[i - 1] >= 1.49 && t - at[i - 1] <= 3.01, `gap ${t - at[i - 1]}`); });
    const moves = chooseKicks(plan, { ...safe, seed }); moves.forEach((m, i) => { if (i) assert.notEqual(m.kind, moves[i - 1].kind); assert.ok(Math.abs(m.to5.b) <= 10); });
    assert.ok(new Set(moves.map((m) => m.kind)).size >= 3); assert.deepEqual(chooseKicks(planKicks([], 20, { beats, seed }), { ...safe, seed }), moves);
  }
});
test('a long flight is cut into moves and still arrives', () => {
  const w: KickWindow[] = [{ from: 0.2, to: 9, key: -1 }], plan = planKicks(w, 10, { beats: beatsOf(words(27)) }).filter((m) => m.win === 0);
  assert.ok(plan.length >= 3); assert.equal(windowAt(plan, 0, 0), 0); assert.ok(Math.abs(windowAt(plan, 0, 30) - 1) < 1e-6);
  let last = 0; for (let t = 0; t < 12; t += 0.05) { const u = windowAt(plan, 0, t); assert.ok(u >= last - 1e-9); last = u; }
});
test('a scene that has to land exactly has no extras at its end', () => {
  const plan = planKicks([{ from: 0, to: 2, key: 1 }], 2, { still: true }), m = chooseKicks(plan, { ...safe, still: true }); assert.ok(windowAt(plan, 0, 2, true) > 0.999); assert.deepEqual(extrasAt(m, 2, true), { z: 0, x: 0, y: 0, b: 0, p: 0 });
});
test('what is spoken about decides: a move that would push it out is not taken', () => {
  const plan = planKicks([], 20, { beats: beatsOf(words(54)) }), moves = chooseKicks(plan, { ...safe, safe: (o) => o.z <= 0.05 && Math.abs(o.x) < 0.05 }); assert.ok(moves.every((m) => m.to5.z <= 0.11 && Math.abs(m.to5.x) < 0.05), JSON.stringify(moves.map((m) => m.to5)));
});
test('option: on by default in the theme ggt, "off" and an own motion win, a wrong word is refused', () => {
  assert.equal(THEMES.ggt.cameraRhythm, 'kick'); assert.equal(THEMES.knowledgia.cameraRhythm, undefined);
  const o = { use: 'map.country', place: 'India' }, base = { cameraRhythm: 'kick' }; assert.equal(expandScene(o, 5, base).cameraRhythm, 'kick'); assert.equal(expandScene(o, 5).cameraRhythm, undefined);
  assert.notEqual(expandScene({ ...o, cameraRhythm: 'off' }, 5, base).cameraRhythm, 'kick'); assert.notEqual(expandScene({ ...o, motion: 'still' }, 5, base).cameraRhythm, 'kick'); assert.match(checkOrder({ ...o, cameraRhythm: 'fast' }), /"kick" or "off"/);
});
test('report: moves per minute and the longest time without one', () => {
  const spec = expandScene({ use: 'map.country', place: 'India' }, 6, { cameraRhythm: 'kick' }), moves = planOfSpec({ ...spec, beats: beatsOf(words(16)) }, 6), r = kickReport([{ start: 0, dur: 6, moves }]);
  assert.equal(r.moves, new Set(moves.map((m) => m.t)).size); assert.ok(r.perMinute >= 18 && r.perMinute <= 42, `${r.perMinute}`); assert.ok(r.longest <= 3.05, `${r.longest}`);
});
