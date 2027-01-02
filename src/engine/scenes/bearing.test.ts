import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { geoDistance, geoInterpolate } from 'd3-geo';
import { checkBearing, degreesOf, expandBearing, kmToLat, nameOfBearing, rhumb, rhumbLine } from './bearing';
import { expandScene } from './presets';
import type { LL } from './mapView';

const D = Math.PI / 180, heading = (a: LL, b: LL) => { const dl = (b[0] - a[0]) * D, [p, q] = [a[1] * D, b[1] * D]; return (Math.atan2(Math.sin(dl) * Math.cos(q), Math.cos(p) * Math.sin(q) - Math.sin(p) * Math.cos(q) * Math.cos(dl)) / D + 360) % 360; };
test('the direction stays the same all the way, up to the pole', () => {
  for (const b of [30, 60, 85, 120, 200, 300]) {
    const a: LL = [77.2, 28.6], all = kmToLat(a, b); let was = a;
    for (const k of [0.1, 0.5, 0.9, 0.99, 0.9999]) { const p = rhumb(a, b, all * k), q = rhumb(a, b, all * k + 0.0005), h = heading(p, q); assert.ok(Math.abs(((h - b + 540) % 360) - 180) < 0.2, `${b} at ${k}: ${h}`); assert.ok(Math.abs(p[1]) > Math.abs(was[1]) || b > 90); was = p; }
    assert.ok(Math.abs(Math.abs(rhumb(a, b, all)[1]) - 90) < 1e-6); assert.ok(Math.abs(rhumb(a, b, all + 500)[1]) <= 90);
  }
});
test('lengths are right: along the line, due east, and against known figures', () => {
  const l = rhumbLine([0, 0], 45, 9000); let sum = 0; for (let i = 1; i < l.length; i++) sum += geoDistance(l[i - 1], l[i]) * 6371.0088; assert.ok(Math.abs(sum - 9000) < 2, `${sum}`);
  const e = rhumb([10, 60], 90, 1000); assert.equal(e[1], 60); assert.ok(Math.abs(e[0] - 10 - 1000 / (111.195 * 0.5)) < 0.01);
  assert.ok(Math.abs(kmToLat([0, 0], 45) - 10007.557 * Math.SQRT2) < 1);      // equator to pole at 45 degrees
  assert.ok(rhumb([0, 0], 88, kmToLat([0, 0], 88, 80))[0] > 360);             // many turns are counted, not lost
  assert.ok(geoDistance(rhumb([0, 40], 90, 6000), geoInterpolate([0, 40], [90, 40])(0.5)) > 0.05); assert.ok(l.length >= 73);
});
test('directions are numbers or words', () => {
  assert.equal(degreesOf('NE'), 45); assert.equal(degreesOf('north-east'), 45); assert.equal(degreesOf('SSW'), 202.5); assert.equal(degreesOf(360), 0); assert.equal(degreesOf('60'), 60); assert.ok(Number.isNaN(degreesOf('up'))); assert.ok(Number.isNaN(degreesOf(-5))); assert.equal(nameOfBearing(45), '45° NE'); assert.equal(nameOfBearing(60), '60°');
  assert.match(checkBearing({ from: 'Delhi', bearing: 'left' }), /degrees clockwise/); assert.match(checkBearing({ from: [0, 89], bearing: 3 }), /between 84/); assert.match(checkBearing({ from: 'Delhi', bearing: 3, km: 2 }), /km/); assert.equal(checkBearing({ from: 'Delhi', bearing: 3 }), '');
});
test('map.bearing: on the globe to the pole, on the flat map to its edge', () => {
  const g: any = expandScene({ use: 'map.bearing', from: 'Delhi', bearing: 60, label: 'Always 60°' }, 8), f: any = expandScene({ use: 'map.bearing', from: 'Delhi', bearing: 80, view: 'flat', km: 90000 }, 8);
  assert.equal(g.view, 'globe'); assert.ok(Math.abs(g.routes[0].points[1][1] - 90) < 1e-6); assert.ok(g.camera.every((c: any, i: number) => !i || c.t > g.camera[i - 1].t)); assert.equal(g.bearing, undefined);
  assert.equal(f.view, 'flat'); assert.ok(f.routes[0].points[1][1] < 85.01); assert.match(f.note, /flat map ends/); assert.ok(expandBearing({ from: [0, 0], bearing: 90 }, 6).routes[0].km > 40000);
});
