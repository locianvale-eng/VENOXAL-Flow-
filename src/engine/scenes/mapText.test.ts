import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkElements } from './elementList';
import { along, fromMerc, layoutText, leanOf, letters, toMerc, type TextSpec } from './mapText';
import { mapView, type LL } from './mapView';

const pic = (text: string) => ({ pic: null as never, adv: letters(text).map(() => 0.7), at: letters(text).map((_, i, a) => i / a.length) }), box = { x: 60, y: 200, w: 960, h: 1100 };
const view = (zoom = 5, at: LL = [80, 25], pitch = 0, bearing = 0) => mapView('flat', { lon: at[0], lat: at[1], zoom, pitch, bearing }, 1080, 1920, box), lay = (s: Partial<TextSpec>, v = view()) => layoutText({ text: 'GANGES', family: 'x', ...s }, v, box, pic as never);
const river: LL[] = Array.from({ length: 240 }, (_, i) => [74 + i * 0.05, 26 + 1.6 * Math.sin(i / 32) + 0.12 * Math.sin(i * 1.7)]);

test('map text: place -> map units and back', () => { for (const p of [[80, 25], [-120, -60], [179, 70]] as LL[]) { const q = fromMerc(...toMerc(p)); assert.ok(Math.abs(q[0] - p[0]) < 1e-9 && Math.abs(q[1] - p[1]) < 1e-9); } });
test('map text: straight text is centred on its place, fits the picture and is the same size on the ground at every resolution', () => {
  const a = lay({ at: [80, 25] }), xs = a.glyphs.map((g) => g.x), mid = (xs[0] + xs.at(-1)!) / 2; assert.ok(Math.abs(mid - toMerc([80, 25])[0]) < 1e-6);
  const v = view(), l = v.at(fromMerc(xs[0], a.glyphs[0].y))!, r = v.at(fromMerc(xs.at(-1)!, a.glyphs[0].y))!; assert.ok(l[0] > 0 && r[0] < 1080 && r[0] - l[0] > 300);
  const small = layoutText({ text: 'GANGES', family: 'x', at: [80, 25] }, mapView('flat', { lon: 80, lat: 25, zoom: 5, pitch: 0, bearing: 0 }, 540, 960, { x: 30, y: 100, w: 480, h: 550 }), { x: 30, y: 100, w: 480, h: 550 }, pic as never); assert.ok(Math.abs(small.em / a.em - 1) < 0.01);
});
test('map text: km is the length on the ground, angle turns it', () => {
  const a = lay({ at: [80, 25], km: 500 }), w = a.glyphs.at(-1)!.x - a.glyphs[0].x + 0.7 * a.em; assert.ok(Math.abs(w * 40075 * Math.cos((25 * Math.PI) / 180) / 500 - 1) < 0.02); const b = lay({ at: [80, 25], angle: 90 }); assert.ok(b.glyphs.at(-1)!.y > b.glyphs[0].y && Math.abs(b.glyphs[0].dx) < 1e-9);
});
test('map text: along a river it reads from left to right, bends softly and its letters keep apart', () => {
  for (const line of [river, [...river].reverse()]) { const a = lay({ line }); for (let i = 1; i < a.glyphs.length; i++) { const p = a.glyphs[i - 1], q = a.glyphs[i], d = Math.hypot(q.x - p.x, q.y - p.y) / a.em; assert.ok(q.x > p.x, 'left to right'); assert.ok(d > 0.7 && d < 1.3, `distance ${d}`); assert.ok(Math.abs(p.dx * q.dy - p.dy * q.dx) < 0.45, 'no jump of direction'); } }
  const y = (side: 'over' | 'under') => { const g = lay({ line: river, side }).glyphs; return g.reduce((s, q) => s + q.y, 0) / g.length; }; assert.ok(y('over') < y('under'));
});
test('map text: a sharp corner in the line is avoided when there is a calmer part', () => {
  const corner: LL[] = [...Array.from({ length: 160 }, (_, i): LL => [75 + i * 0.05, 26]), ...Array.from({ length: 60 }, (_, i): LL => [83, 26 + i * 0.05])], g = lay({ line: corner }, view(6, [80, 27])).glyphs; assert.ok(g.every((x) => Math.abs(x.dy) < 0.4), g.map((x) => x.dy.toFixed(2)).join(' '));
});
test('map text: outside its ends a line goes straight on; letters lean back only when seen from above', () => {
  const w = along([[0, 0], [1, 0], [2, 0]]); assert.equal(w.L, 2); assert.ok(Math.abs(w.at(2.5, 0.1).p[0] - 2.5) < 1e-6); assert.ok(leanOf(0) > 0.8); assert.equal(leanOf(60), 0); assert.equal(letters('नदी').length, 2);
});
test('map text: mistakes are named', () => {
  const c = (e: object) => checkElements('map.country', [{ type: 'name', ...e }]); assert.match(c({}), /needs one of at, river/); assert.match(c({ at: [1, 2] }), /needs text/); assert.match(c({ river: 'Nile', stand: true }), /standing letters need a place/); assert.match(c({ river: 'Nile', side: 'left' }), /over, under or on/); assert.equal(c({ river: 'Nile', side: 'under' }), '');
});
