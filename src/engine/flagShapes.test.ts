import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FLAG_WAYS, flagRect, poleFlagBox, standApart } from './flagShapes';
import { expandScene } from './scenes/presets';

const lie = (a: any, b: any) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0;
test('the flag covers the country, keeps its proportions and shows its cross', () => {
  for (const [box, a2, e] of [[{ x: 100, y: 200, w: 300, h: 380 }, 'DK', [0.37, 0.5]], [{ x: 0, y: 0, w: 500, h: 250 }, 'CH', [0.5, 0.5]], [{ x: 0, y: 0, w: 90, h: 900 }, 'NO', [0.37, 0.5]]] as const) {
    const r = flagRect(box, 4 / 3, a2); assert.ok(Math.abs(r.w / r.h - 4 / 3) < 1e-9);
    assert.ok(r.x <= box.x + 1e-9 && r.y <= box.y + 1e-9 && r.x + r.w >= box.x + box.w - 1e-9 && r.y + r.h >= box.y + box.h - 1e-9, 'covers');
    const x = r.x + r.w * e[0], y = r.y + r.h * e[1]; assert.ok(x > box.x && x < box.x + box.w && y > box.y && y < box.y + box.h, `${a2}: the middle of the cross is in the country`);
  }
});
test('islands far off to one side do not push the cross into the sea', () => {
  const box = { x: 0, y: 0, w: 240, h: 185 }, aim = { x: 0, y: 0, w: 80, h: 185 }, r = flagRect(box, 4 / 3, 'DK', aim), x = r.x + r.w * 0.37; assert.ok(x > 20 && x < 60, String(x)); assert.ok(r.x <= 0 && r.x + r.w >= 240 && r.y <= 0 && r.y + r.h >= 185);
});
test('pole flags close together never lie on each other and stay in the picture', () => {
  for (const feet of [[[500, 900], [530, 910]], [[500, 900], [505, 900], [560, 870]], [[1060, 900], [1040, 950]], [[20, 900], [60, 930]]] as [number, number][][]) {
    const s = 110, ways = standApart(feet.map((p) => [p]), s, 1080, 1920), b = feet.map((p, i) => poleFlagBox(p[0], p[1], s, ways[i]));
    b.forEach((x, i) => { b.slice(i + 1).forEach((y) => assert.ok(!lie(x, y), JSON.stringify([feet, ways]))); assert.ok(x.x >= -8 && x.x + x.w <= 1088, 'in the picture'); });
  }
  assert.deepEqual(standApart([[[500, 900]]], 110, 1080, 1920)[0], FLAG_WAYS[0]);
});
test('countries with fill "flag" work on every map scene', () => {
  const s = expandScene({ use: 'map.country', place: 'Denmark', countries: [{ name: 'Denmark', fill: 'flag', enter: 'wipe' }] } as any, 4);
  assert.equal(s.highlights.length, 1); assert.equal(s.highlights[0].look, 'flag'); assert.equal(s.highlights[0].enter, 'wipe'); assert.equal(s.countries, undefined);
  const m = expandScene({ use: 'map', countries: ['Denmark', { name: 'Switzerland', fill: '#ff0000' }] } as any, 4); assert.deepEqual(m.camera[0].fit, ['Denmark', 'Switzerland']); assert.equal(m.highlights[1].color, '#ff0000');
  assert.equal(expandScene({ use: 'map.flags', countries: ['Switzerland', 'Denmark'] } as any, 4).highlights.length, 2);
  assert.throws(() => expandScene({ use: 'map', countries: [{ name: 'Denmark', fill: 'stripes' }] } as any, 4), /Denmark.*stripes.*flag/s);
});
