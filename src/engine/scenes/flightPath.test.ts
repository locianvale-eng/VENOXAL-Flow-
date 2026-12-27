import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkOrder, expandScene } from './presets';
import { diveZoom, flightAt, flightEnd, globeExtra, kmBetween, widthAt, zoomOfWidth } from './flightPath';
import { expandShot } from './shots';
import { closeSource } from './mapScene';
import { metresPerPixel, type CamKey } from '../mapCamera';

const path = (keys: unknown[], dur = 6) => { const s: any = expandScene({ use: 'map.flight', keys } as any, dur); return { s, keys: s.camera.map((k: any) => ({ t: k.t, center: k.at, zoom: k.zoom, pitch: k.pitch, bearing: k.bearing })) as CamKey[] }; };
test('D3: width in metres is what the picture shows, near and far, at every latitude', () => {
  for (const lat of [0, 41, -60, 83.665]) for (const w of [4000, 90000, 3e6, 14e6]) assert.ok(Math.abs(widthAt(zoomOfWidth(w, lat), lat) / w - 1) < 0.001, `${lat} ${w}`);
  assert.ok(Math.abs(metresPerPixel(zoomOfWidth(9000, 46), 46) * 1080 - 9000) < 5);
});
test('D3: the camera never stands still between two points and arrives at the last one', () => {
  const { keys } = path([{ place: 'Istanbul', width: 14e6 }, { place: 'Istanbul', width: 120000 }, { place: 'Istanbul', width: 8000, pitch: 55, heading: 200 }]), end = keys.at(-1)!.t;
  for (let t = 0.3; t < end - 0.4; t += 0.05) assert.ok(flightAt(keys, t + 0.05).zoom - flightAt(keys, t).zoom > 0.004, `stands still at ${t.toFixed(2)}`);
  const c = flightAt(keys, 6); assert.equal(c.pitch, 55); assert.ok(Math.abs(widthAt(c.zoom, c.lat) - 8000) < 20); assert.ok(Math.abs(c.bearing) <= 200);
});
test('D3: between far places the camera rises, over the date line it takes the short way', () => {
  const { keys } = path([{ place: 'Paris', width: 20000 }, { place: 'Rome', width: 20000 }]); const mid = Math.min(...Array.from({ length: 60 }, (_, i) => flightAt(keys, i / 10).zoom)); assert.ok(widthAt(mid, 45) > 1.1e6 * 1.2);
  const d = path([{ place: [178, -18], width: 60000 }, { place: [-178, -18], width: 60000 }]).keys; for (let t = 0; t < 6; t += 0.1) { const c = flightAt(d, t); assert.ok(kmBetween([c.lon, c.lat], [180, -18]) < 260); }
});
test('D3: works at the ends of the Earth and says what it did', () => {
  const g = path([{ place: [-30.63, 83.665], width: 14e6 }, { place: [-30.63, 83.665], width: 3000 }]).s; assert.equal(g.source, 'landsat'); assert.match(g.note, /Landsat/); assert.match(g.note, /camera stops/);
  const p = path([{ place: [0, -90], width: 14e6 }, { place: [0, -90], width: 3000 }]); assert.match(p.s.note, /pole/); for (let t = 0; t < 6; t += 0.2) { const c = flightAt(p.keys, t); assert.ok([c.lon, c.lat, c.zoom].every(Number.isFinite) && Math.abs(c.lat + 90) < 0.01); }
});
test('far north at middle height: Landsat as soon as the ready-made map is too coarse', () => {
  const at: [number, number] = [-30.63, 83.665], go = (width: number, a = at) => path([{ place: a, width: 9e6 }, { place: a, width }]).s;
  for (const w of [40000, 60000, 90000, 200000]) { const s = go(w); assert.equal(s.source, 'landsat', String(w)); assert.equal(closeSource(s), 'landsat', String(w)); }
  assert.equal(closeSource(go(900000)), null); assert.notEqual(go(60000, [2.35, 48.86]).source, 'landsat');
});
test('D3: the 3D ground starts from the last camera of the flight; mistakes are named', () => {
  const { s } = path([{ place: 'Istanbul', width: 14e6 }, { place: 'Istanbul', width: 8000, pitch: 50, heading: 30 }]), e = flightEnd(s, 1080, 1920)!; assert.ok(e && e.pitch === 50 && Math.abs(widthAt(e.zoom, e.center[1]) / 8000 - 1) < 0.35);
  const v = expandShot({ use: 'shot.ground', place: 'Istanbul', start: e }, 4); assert.deepEqual({ ...v.spec.camera[0].map, groundZ: undefined }, { ...e, groundZ: undefined }); assert.ok(v.spec.camera[1].map.zoom > e.zoom);
  assert.match(checkOrder({ use: 'map.flight', keys: [{ place: 'Paris', width: 5000 }] } as any), /at least two/); assert.match(checkOrder({ use: 'map.flight', keys: [{ place: 'Paris', width: 5e6 }, { place: 'Paris', zoom: 5 }] } as any), /point 2 does not know "zoom"/); assert.match(checkOrder({ use: 'map.flight', keys: [{ place: 'Qwxz', width: 5e6 }, { place: 'Paris', width: 9000 }] } as any), /point 1.*Qwxz/);
});
test('B2: a dive starts from the same distance at the pole and at the equator', () => {
  for (const lat of [0, 45, -70, 83.665]) { const z = diveZoom(3.56, lat); assert.ok(Math.abs(z - globeExtra(z, lat) - 3.56) < 0.001, String(lat)); }
});
const river = { type: 'line', points: [[30, 24], [32, 26], [31, 30]], t: 3, dur: 4 }, ferry = { points: ['Port Said', [32.56, 29.95]], t: 14, dur: 4 };
const long = (extra: any = {}, dur = 60) => expandScene({ use: 'map.flight', keys: [{ place: 'Cairo', width: 13e6 }, { fit: 'Egypt', on: { t: 1.5 } }, { follow: 'line', width: 900000, pitch: 40 }, { place: 'Port Said', on: { t: 10 }, width: 220000 }, { follow: 0, width: 160000 }, { fit: ['Egypt', 'Sudan'], on: { t: 30 }, style: 'vintage' }, { place: 'Khartoum', on: { t: 45 }, width: 60000, style: 'satellite' }], elements: [river], routes: [ferry], ...extra } as any, dur) as any;
test('one flight: a point with a word is there on the word', () => {
  const s = long(), keys = s.camera.map((x: any) => ({ t: x.t, center: x.at, zoom: x.zoom, pitch: x.pitch, bearing: x.bearing })) as CamKey[], k = s.camera.find((x: any) => x.onWord && Math.abs(x.t - 30) < 0.01); assert.ok(k && k.dur >= 1.1 && k.dur <= 3.2, JSON.stringify(s.camera));
  const there = flightAt(keys, 30), before = flightAt(keys, 30 - k.dur - 0.3); assert.ok(Math.abs(there.zoom - k.zoom) < 0.02); assert.ok(kmBetween([before.lon, before.lat], k.at) > 200, 'still at the place before');
});
test('one flight: "leave": true leaves on the word and arrives 1.5 to 3.2 s later', () => {
  const s = long({ keys: [{ place: 'Cairo', width: 13e6 }, { place: 'Port Said', width: 220000, t: 10 }, { fit: ['Egypt', 'Sudan'], on: { t: 30 }, leave: true }, { place: 'Khartoum', on: { t: 45 }, width: 60000 }], elements: [], routes: [] }), k = s.camera.find((x: any) => x.dur && Math.abs(x.t - x.dur - 30) < 0.01); assert.ok(k, JSON.stringify(s.camera)); assert.ok(k.dur >= 1.5 && k.dur <= 3.2);
  const keys = s.camera.map((x: any) => ({ t: x.t, center: x.at, zoom: x.zoom, pitch: x.pitch, bearing: x.bearing })) as CamKey[], a = flightAt(keys, 29), b = flightAt(keys, 29.9), c = flightAt(keys, 31.5);
  assert.ok(Math.abs(b.zoom - a.zoom) < 0.15, 'waits for its word'); assert.ok(kmBetween([a.lon, a.lat], [c.lon, c.lat]) > 200, 'and then goes');
  for (let i = 1; i < keys.length; i++) assert.ok(keys[i].t > keys[i - 1].t, `keys in order: ${keys[i - 1].t} ${keys[i].t}`);
});
test('one flight: "fit" shows all the places', () => {
  const k = long().camera.find((x: any) => x.t > 29.9 && x.dur), half = widthAt(k.zoom, k.at[1]) / 2000; for (const p of [[25, 31.5], [36.8, 22], [24, 9]] as [number, number][]) assert.ok(kmBetween([p[0], k.at[1]], k.at) < half * 1.02, String(p));
});
test('one flight: "follow" is there when the thing starts and stops where it stops; the style changes on its word', () => {
  const s = long(); assert.deepEqual(s.track.map((t: any) => [t.t, t.dur, t.route ?? null, t.line ?? null]), [[3, 4, null, 0], [14, 4, 0, null]]); assert.deepEqual(s.styles, [{ t: 30, style: 'vintage' }, { t: 45, style: 'satellite' }]);
  const at18 = s.camera.find((x: any) => Math.abs(x.t - 18) < 0.01); assert.ok(kmBetween(at18.at, [32.56, 29.95]) < 5);
});
test('one flight: the next word pulls the camera away from what it follows; words too close together are said', () => {
  const s = long({ keys: [{ place: 'Cairo', width: 9e6 }, { follow: 0, width: 9e5 }, { place: 'Suez', width: 1e5, on: { t: 16 } }, { fit: 'Egypt', on: { t: 16.5 } }] }); assert.ok(s.track[0].until > 14 && s.track[0].until < 16, 'leaves early enough to be there on the word'); assert.match(s.note, /only 0.5 s apart/); assert.ok(!s.camera.some((k: any) => Math.abs(k.t - 18) < 0.01));
});
test('one flight: a point whose "t" comes before the followed line has ended never sends the camera back', () => {
  const go = (t: number, more: any[] = []) => long({ keys: [{ place: 'Cairo', width: 9e6 }, { follow: 'line', width: 400000 }, { place: 'Suez', width: 60000, t }, ...more] }, 12);   // the line runs from 3 to 7 s
  for (const t of [5.2, 6, 6.9]) {
    const s = go(t), keys = s.camera.map((x: any) => ({ t: x.t, center: x.at, zoom: x.zoom, pitch: x.pitch, bearing: x.bearing })) as CamKey[]; assert.ok(s.track[0].until < t && s.track[0].until > 3, JSON.stringify(s.track)); assert.match(s.note, /leaves the line at/);
    const end = flightAt(keys, t); assert.ok(kmBetween([end.lon, end.lat], [32.55, 29.97]) < 20); for (let q = t; q < 12; q += 0.2) { const c = flightAt(keys, q); assert.ok(kmBetween([c.lon, c.lat], [end.lon, end.lat]) < 5 && Math.abs(c.zoom - end.zoom) < 0.3, `wide again at ${q.toFixed(1)}`); }
  }
  assert.equal(go(8.5).track[0].until, undefined); assert.throws(() => go(3.4), /point 3 is to be reached at 3.4 s.*follows the line.*3.0 to 7.0 s/); assert.throws(() => go(8.5, [{ place: 'Cairo', width: 9e5, t: 7.5 }]), /times must rise/);
  const later = long({ keys: [{ place: 'Cairo', width: 9e6 }, { follow: 'line', width: 400000 }, { place: 'Suez', width: 60000 }, { fit: 'Egypt', t: 6 }] }, 12); assert.ok(later.track[0].until < 6); for (let i = 1; i < later.camera.length; i++) assert.ok(later.camera[i].t > later.camera[i - 1].t);
});
test('one flight: mistakes name the point', () => {
  const bad = (k: any, more = {}) => checkOrder({ use: 'map.flight', keys: [{ place: 'Paris', width: 5e6 }, k], ...more } as any);
  assert.match(bad({ follow: 0 }), /point 2: follow 0 needs route number 0/); assert.match(bad({ follow: 'line' }), /element of type "line"/); assert.match(bad({ place: 'Rome', width: 9000, style: 'crayon' }), /unknown map style "crayon"/); assert.match(bad({ fit: 'Qwxz' }), /point 2.*Qwxz/);
  assert.match(checkOrder({ use: 'map.flight', keys: [{ follow: 0 }, { place: 'Rome', width: 9000 }], routes: [ferry] } as any), /first point/);
});
