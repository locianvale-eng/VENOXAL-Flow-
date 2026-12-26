import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { CURVES, curveAt, curvePath, curveRef, isCurve } from '../curves';
import { fillOwn, ownArea, ownLine, readOwn, thin } from '../geoFiles';
import { cameraAtKeys } from '../mapCamera';
import { evaluateClipTransform } from '../timelineEngine';
import { TRANS_DEFAULT_DUR, TRANS_TYPES } from '../transitions';
import { cardOf, cardProblem, sheetRing } from './mapCard';
import { away, repeated, repeatProblem, zoneReach } from './mapExtras';
import { mapView } from './mapView';
import { groupAt, loadHd, readMapsWith, resolvePlace } from './places';
import { chainMaps, checkOrder, expandScene, sceneSounds, SCENES } from './presets';
import { fillAfterTrace, morphRing, reached, ringsOf, traceAt } from './shapeFx';

const root = new URL('../../../', import.meta.url), file = (f: string) => fs.readFileSync(new URL(f, root), 'utf8');
readMapsWith(async (r) => JSON.parse(file(`public/maps/${r}`)));
const near = (a: number, b: number, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
const order = (o: any, dur = 5, base: any = {}) => { assert.equal(checkOrder(o), ''); return expandScene(o, dur, base) as any; };

test('trace2: two tips meet, islands follow 80 ms apart, the colour waits', async () => {
  await loadHd(); const r = ringsOf(resolvePlace('Italy').feature!); assert.ok(r.length > 2 && r[0].len > r[1].len);
  near(traceAt(r, 0, 0), 0); near(traceAt(r, 0, 2), 1); near(traceAt(r, 0, 1), 0.5); assert.ok(traceAt(r, 1, 0.07) <= 0 && traceAt(r, 1, 0.2) > 0);
  let last = 0; for (let t = 0; t < 2.2; t += 0.05) { const k = traceAt(r, 0, t); assert.ok(k >= last); last = k; } r.forEach((_, i) => near(traceAt(r, i, 3), 1));
  assert.equal(fillAfterTrace(1), 0); assert.equal(fillAfterTrace(2.2), 1);
});
test('grow and wipe show a part first and then everything', () => {
  const b = { x: 0, y: 0, w: 100, h: 50 }; assert.equal(reached('grow', 1, b, null), null); assert.equal(reached('pop', 0.5, b, null), null); assert.equal(typeof reached('wipe', 0.5, b, null), 'function');
});
test('a shape turns into another one: starts as the first, ends as the second', async () => {
  await loadHd(); const a = resolvePlace('Kenya').feature!, b = resolvePlace('Ethiopia').feature!, mid = (l: [number, number][]) => [0, 1].map((i) => (Math.min(...l.map((p) => p[i])) + Math.max(...l.map((p) => p[i]))) / 2);
  const from = mid(morphRing(a, b, 0)), to = mid(morphRing(a, b, 1)), half = mid(morphRing(a, b, 0.5)); near(from[1], mid(ringsOf(a)[0].pts)[1], 0.3); near(to[1], mid(ringsOf(b)[0].pts)[1], 0.3); assert.ok(half[1] > from[1] && half[1] < to[1]);
});
test('a group is one area with one outline', async () => {
  await loadHd(); const g = resolvePlace('France + Spain'), f = groupAt(g, 'mid')!; assert.deepEqual(g.members?.length, 2);
  const alone = ringsOf(resolvePlace('France').feature!)[0].len + ringsOf(resolvePlace('Spain').feature!)[0].len; assert.ok(ringsOf(f)[0].len < alone * 0.95, 'the shared border is gone'); assert.throws(() => resolvePlace('France + Nowhereland'));
  const s = order({ use: 'map.flags', countries: [{ group: ['France', 'Spain'], enter: 'trace2' }] }); assert.equal(s.highlights[0].place, 'France + Spain'); assert.equal(s.highlights[0].label, false); assert.throws(() => expandScene({ use: 'map.flags', countries: [{ group: ['France'] }] } as any, 5), /two or more/);
});
test('highlights may be written like countries', () => {
  const s = order({ use: 'map', camera: [{ t: 0, fit: 'Italy' }], highlights: ['Spain', { name: 'Italy', fill: 'lines', enter: 'grow' }, { place: 'France', look: 'fill' }] }); assert.deepEqual(s.highlights.map((h: any) => [h.place, h.look]), [['Spain', 'glow'], ['Italy', 'lines'], ['France', 'fill']]);
  assert.throws(() => expandScene({ use: 'map', highlights: [{ name: 'Italy', fill: 'stripes' }] } as any, 5), /lines, dots, grid/);
});
test('map card: short forms, clear errors, a sheet that stands still on the ground', () => {
  assert.deepEqual(cardOf('navy'), { ground: 'navy' }); assert.deepEqual(cardOf(true), {}); assert.equal(cardOf(undefined), null); assert.equal(cardProblem({ ground: 'paper', cut: 'land' }), ''); assert.match(cardProblem('wood'), /blueprint, paper, navy/); assert.match(cardProblem({ color: 1 }), /does not know color/);
  const box = { x: 60, y: 200, w: 960, h: 1300 }, v = mapView('flat', { lon: 10, lat: 45, zoom: 5, pitch: 0, bearing: 0 }, 1080, 1920, box), r = sheetRing([v], box), q = r.map((p) => v.at(p)!); assert.ok(Math.min(...q.map((p) => p[0])) > 20 && Math.max(...q.map((p) => p[0])) < 1060);
});
test('zone: grows to its size, uneven, closed, the same every time', () => {
  near(zoneReach(3, 0.2, 0, 0, 1), 0); near(zoneReach(3, 0, 1, 0, 1), zoneReach(3, 1, 1, 0, 1), 0.03); const e = Array.from({ length: 40 }, (_, i) => zoneReach(3, i / 40, 1, 1, 1)); assert.ok(Math.max(...e) - Math.min(...e) > 0.15 && Math.max(...e) < 1.45 && Math.min(...e) > 0.55); assert.equal(zoneReach(3, 0.4, 0.5, 2, 1), zoneReach(3, 0.4, 0.5, 2, 1));
  const p = away([0, 0], 111.195, 90); near(p[0], 1, 1e-3); near(p[1], 0, 1e-6); assert.match(checkOrder({ use: 'map', elements: [{ type: 'zone', km: 100 }] } as any), /from/);
});
test('repeat: rows, circles and lines of copies by one rule', () => {
  const find = (p: any) => (Array.isArray(p) ? p : [0, 0]) as [number, number], ships = repeated({ type: 'badge', at: [0, 0], text: 'x', t: 1, repeat: { count: 5, rows: 2, step: [100, 0], delay: 0.1 } }, find);
  assert.equal(ships.length, 10); assert.ok(ships[4].at[0] > 3.5 && ships[5].at[1] < 0); assert.ok(ships.every((s, i) => !i || s.t > ships[i - 1].t)); assert.equal(repeated({ at: [0, 0] }, find).length, 1);
  const ring = repeated({ type: 'ring', at: [0, 0], repeat: { count: 4, ring: 111.195 } }, find); near(ring[0].at[1], 1, 1e-3); near(ring[2].at[1], -1, 1e-3); assert.match(repeatProblem({ count: 3 }), /needs one of/); assert.match(repeatProblem({ count: 900, step: [1, 1] }), /at most 300/); assert.match(repeatProblem({ count: 2, gap: 3 }), /does not know gap/);
  assert.deepEqual(repeated({ at: [0, 0], repeat: { count: 9, step: [10, 0], jitter: 0.5 } }, find), repeated({ at: [0, 0], repeat: { count: 9, step: [10, 0], jitter: 0.5 } }, find));
});
test('own files: GeoJSON, KML and GPX, chosen by property', () => {
  const g = file('examples/areas.geojson'); assert.equal(readOwn(g).areas.length, 2); assert.equal(ownArea(g, { zone: '+5:30' }).coordinates.length, 1); assert.equal(ownArea(g).coordinates.length, 2); assert.throws(() => ownArea(g, { zone: '+9' }), /can be \+5:30, \+6/); assert.throws(() => ownArea(g, { hour: 1 }), /not in the file/);
  assert.equal(ownLine(file('examples/trip.gpx')).length, 5); assert.throws(() => readOwn('hello'), /not a GeoJSON/);
  const kml = '<kml><Placemark><name>A &amp; B</name><Polygon><outerBoundaryIs><LinearRing><coordinates>0,0 1,0 1,1 0,1 0,0</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark><Placemark><LineString><coordinates>0,0,5 1,1,5 2,0,5</coordinates></LineString></Placemark></kml>'; assert.equal(readOwn(kml).areas[0].props.name, 'A & B'); assert.equal(ownLine(kml).length, 3);
  assert.equal(thin([[0, 0], [1, 0.0001], [2, 0]], 0.01).length, 2);
  const s = order({ use: 'map', elements: [{ type: 'area', file: 'a.geojson', only: { zone: '+6' }, fill: 'dots' }, { type: 'line', file: 'b.gpx' }] }); fillOwn(s, (f) => file(f === 'a.geojson' ? 'examples/areas.geojson' : 'examples/trip.gpx')); assert.equal(s.highlights[0].place, '+6'); assert.equal(s.shapes['+6'].type, 'MultiPolygon'); assert.equal(s.elements[0].points.length, 5); assert.throws(() => fillOwn({ shapes: { a: { file: 'no.kml' } } }, () => { throw new Error('file not found'); }), /no\.kml: file not found/);
});
test('morphFrom "previous" takes the country of the scene before', () => {
  const a = { use: 'map.country', place: 'Kenya' }, b = { use: 'map.country', place: 'Ethiopia', morphFrom: 'previous' }, list = [a, b].map((o) => ({ order: o, spec: order(o), dur: 5 })) as any; chainMaps(list); assert.equal(list[1].spec.highlights[0].morphFrom, 'Kenya');
});
test('named curves: start at 0, end at 1, stronger is stronger, clear errors', () => {
  for (const c of Object.keys(CURVES)) for (const s of [0, 0.5, 1]) { const ref = `${c}@${s}`; assert.equal(curveAt(ref, 0), 0); assert.equal(curveAt(ref, 1), 1); if (c !== 'overshoot') { let last = 0; for (let u = 0; u <= 1; u += 0.02) { const k = curveAt(ref, u); assert.ok(k >= last - 1e-9 && k <= 1); last = k; } } }
  assert.ok(Math.max(...Array.from({ length: 50 }, (_, i) => curveAt('overshoot', i / 49))) > 1.02); assert.ok(curveAt('snap@1', 0.4) > curveAt('snap@0.2', 0.4)); assert.equal(curveRef({ name: 'snap', strength: 0.8 }), 'snap@0.8'); assert.ok(!isCurve('inOut') && !isCurve('constructor')); assert.throws(() => curveRef('bounce'), /steady, smooth/); assert.throws(() => curveRef({ name: 'snap', strength: 5 }), /0 to 1/); assert.match(curvePath('snap', 48, 32), /^M/);
  const s = order({ use: 'map.country', place: 'India', curve: 'snap@0.9' }, 5, { cameraRhythm: 'kick' }); assert.equal(s.cameraRhythm, undefined); assert.equal(s.camera[1].ease, 'snap@0.9'); assert.equal('curve' in s, false); assert.match(checkOrder({ use: 'map.country', place: 'India', curve: 'x' }), /curve is one of/); assert.equal(order({ use: 'map.country', place: 'India' }, 5, { curve: 'settle' }).camera[1].ease, 'settle');
  near(cameraAtKeys([{ t: 0, center: [0, 0], zoom: 2 }, { t: 1, center: [0, 0], zoom: 4, ease: 'steady' }], 0.5).zoom, 3, 0.01);
  const kf = (time: number, x: number, ease?: any) => ({ id: `${time}`, time, x, y: 0, scale: 1, rotation: 0, opacity: 1, ease }), clipX = (ease: any, t: number) => evaluateClipTransform({ keyframes: [kf(0, 0, ease), kf(1, 10)], opacity: 1 } as any, t).x; near(clipX('steady', 0.25), 2.5); near(clipX(undefined, 0.5), 5);
});
test('every new thing has its sound, long rows do not', () => {
  const k = (o: any) => sceneSounds(order(o), 5).map((s) => s.kind); assert.ok(k({ use: 'map.country', place: 'Italy', highlights: [{ place: 'Italy', enter: 'trace2', t: 1 }] }).includes('draw'));
  const n = k({ use: 'map', camera: [{ t: 0, fit: 'India' }], elements: [{ type: 'ring', at: 'Delhi', repeat: { count: 30, step: [50, 0], delay: 0.01 } }] }).filter((x) => x === 'thud').length; assert.ok(n > 0 && n <= 7, `${n}`); assert.ok(k({ use: 'map', camera: [{ t: 0, fit: 'India' }], elements: [{ type: 'zone', from: 'Delhi', km: 90 }, { type: 'card', at: 'Delhi', text: 'Delhi' }] }).length >= 2);
});
test('the ink transition is known and fits both themes; old scenes stay as they were', () => {
  assert.ok((TRANS_TYPES as readonly string[]).includes('ink')); assert.ok(TRANS_DEFAULT_DUR.ink > 0);
  for (const [use, e] of Object.entries(SCENES)) if (use.startsWith('map')) { const s = expandScene({ use, ...e.example } as any, 5) as any; for (const f of ['mapCard', 'glow', 'shapes', 'curve', 'morphFrom']) assert.equal(f in s && s[f] !== undefined, false, `${use} got ${f}`); }
});
