import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nearLon, type Cam } from '../mapCamera';
import { zoomOfWidth } from './flightPath';
import { groundAt, mapView, type LL } from './mapView';
import { headingOf, moveCam, moveProblem, MOVES, type MoveKey } from './moves';
import { expandScene } from './presets';

const A: LL = [147.18, -9.44], B: LL = [147, -6.73], C: LL = [145.8, -5.22], k = (p: LL, w: number): MoveKey => ({ center: p, zoom: zoomOfWidth(w, p[1]) });
const all: Record<string, { keys: MoveKey[]; path?: (x: number) => LL; more?: object }> = {
  spiral: { keys: [k([115, -6.73], 1.4e7), k(B, 30000)] }, orbit: { keys: [k(B, 24000)] }, slide: { keys: [k(B, 26000)] }, low: { keys: [k(B, 15000)] }, reveal: { keys: [k(B, 12000), k(B, 6e6)] }, tilt: { keys: [k(B, 22000)] },
  hop: { keys: [k(A, 70000), k(B, 70000), k(C, 70000)] }, chase: { keys: [k(A, 120000), k(B, 120000)], path: (x) => [A[0] + (B[0] - A[0]) * x + 0.25 * Math.sin(x * 9), A[1] + (B[1] - A[1]) * x], more: { run: [0.5, 5] } },
};
const near = (c: Cam, p: LL) => Math.hypot(nearLon(c.lon - p[0], 0), c.lat - p[1]);

test('every named move has a formula, and it never stands still or jumps', () => {
  assert.deepEqual(Object.keys(all).sort(), Object.keys(MOVES).sort());
  for (const [kind, m] of Object.entries(all)) for (const side of [1, -1] as const) {
    const cam = moveCam({ kind, side, ...m.more }, m.keys, 7, m.path), d = 1 / 30; let still = 0, last = 0;
    for (let t = d; t <= 7; t += d) {
      const a = cam(t - d), b = cam(t), w = 2 ** ((a.zoom + b.zoom) / 2), px = Math.hypot(nearLon(b.lon - a.lon, 0), b.lat - a.lat) * (256 * w) / 360, zoom = Math.abs(b.zoom - a.zoom) / d, turn = Math.abs(b.bearing - a.bearing) / d;
      assert.ok([b.lon, b.lat, b.zoom, b.pitch, b.bearing].every(Number.isFinite), `${kind} at ${t}`); assert.ok(zoom < 4.5, `${kind} zooms ${zoom.toFixed(1)} steps a second at ${t.toFixed(2)}`); assert.ok(turn < 130, `${kind} turns ${turn.toFixed(0)} degrees a second at ${t.toFixed(2)}`); assert.ok(b.pitch >= 0 && b.pitch <= 80 && Math.abs(b.bank ?? 0) <= 7);
      if (px < 0.15 && zoom < 0.02 && turn < 0.5) still++; const v = px / d; if (t > 3 * d) assert.ok(Math.abs(v - last) < 900, `${kind} jumps at ${t.toFixed(2)}: ${last.toFixed(0)} -> ${v.toFixed(0)} px/s`); last = v;
    }
    assert.ok(still < 21, `${kind} stands still for ${still} frames`);
  }
});
test('spiral and hop are where they should be, in time', () => {
  const s = moveCam({ kind: 'spiral', t: 4 }, all.spiral.keys, 7); assert.ok(near(s(4), B) < 0.01); assert.ok(near(s(0), B) > 20); assert.ok(s(0).zoom < 3.8); assert.ok(Math.abs(s(7).zoom - all.spiral.keys[1].zoom) < 0.02);
  const h = moveCam({ kind: 'hop', at: [{}, { t: 3 }, { t: 6 }] }, all.hop.keys, 7); assert.ok(near(h(3), B) < 0.01 && near(h(6), C) < 0.01); assert.ok(Math.min(...Array.from({ length: 30 }, (_, i) => h(i / 10).zoom)) < all.hop.keys[0].zoom - 0.8);
});
test('chase looks the way the line runs', () => {
  const east = moveCam({ kind: 'chase', run: [0, 6] }, [k([0, 0], 9e4), k([4, 0], 9e4)], 7, (x) => [4 * x, 0]), c = east(4); assert.ok(Math.abs(c.bearing - 90) < 12, `${c.bearing}`); assert.ok(Math.abs(headingOf([0, 0], [0, 1])) < 1e-6);
});
test('a leaning camera: screen to ground and back', () => {
  const v = mapView('flat', { lon: 7, lat: 45, zoom: 9, pitch: 60, bearing: 30, bank: 6 }, 1080, 1920); for (const p of [[300, 900], [800, 1500]] as const) { const q = v.at(groundAt(v, p[0], p[1]))!; assert.ok(Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.01, `${q}`); }
});
test('orders: clear words for what is missing, and full scenes for what is right', () => {
  assert.match(moveProblem({ move: 'loop' }), /spiral, hop, chase/); assert.match(moveProblem({ move: 'hop', places: ['Lae'] }), /two or more/); assert.match(moveProblem({ move: 'orbit' }), /needs a "place"/); assert.equal(moveProblem({ move: 'chase', along: { coast: 'Norway' } }), '');
  const s: any = expandScene({ use: 'map.move', move: 'spiral', place: 'Lae', label: 'Lae', word: 'city' } as any, 6); assert.equal(s.move.kind, 'spiral'); assert.deepEqual(s.move.t, { word: 'city' }); assert.equal(s.living, true); assert.equal(s.cloudDive, true); assert.equal(s.motion, 'still'); assert.equal(s.cameraRhythm, undefined);
  const h: any = expandScene({ use: 'map.move', move: 'hop', places: ['Port Moresby', { place: 'Lae', word: 'Lae' }] } as any, 6); assert.deepEqual(h.move.at, [{}, { t: { word: 'Lae' } }]); assert.equal(h.pins.length, 2);
});
test('a short scene gets a shorter dive, never a faster one', () => {
  for (const kind of ['spiral', 'reveal']) { const c = moveCam({ kind }, all[kind].keys, 2); for (let t = 0.05; t <= 2; t += 0.05) assert.ok(Math.abs(c(t).zoom - c(t - 0.05).zoom) / 0.05 < 4.6, `${kind} at ${t}: ${Math.abs(c(t).zoom - c(t - 0.05).zoom) / 0.05}`); }
});
