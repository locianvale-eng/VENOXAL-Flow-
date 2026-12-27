import assert from 'node:assert/strict';
import test from 'node:test';
import { dateText, dayOf, hourText, sunAt, sunNow, sunOf, sunProblem, underSun } from './sun';
const near = (a: number, b: number, d: number, m?: string) => assert.ok(Math.abs(a - b) <= d, `${m ?? ''} ${a} is not ${b}`);
test('the sun of the solstices and equinoxes', () => { near(sunOf(dayOf('06-21')).lat, 23.44, 0.1); near(sunOf(dayOf('12-21')).lat, -23.44, 0.1); near(sunOf(dayOf('2026-03-20')).lat, 0, 0.5); near(sunOf(dayOf('11-03')).ahead, 16.4, 0.4); near(sunOf(dayOf('02-11')).ahead, -14.2, 0.4); });
test('noon in the south, evening in the west, no night in Tromso in June', () => {
  const noon = sunAt([10, 50], underSun(dayOf('06-21'), 12, 10)); near(noon.up, 63.4, 0.2); near(noon.from, 180, 0.5); const six = sunAt([10, 50], underSun(dayOf('03-20'), 18, 10)); near(six.up, 0, 0.6); near(six.from, 270, 1.5);
  assert.ok(sunAt([19, 69.6], underSun(dayOf('06-21'), 0, 19)).up > 2); assert.ok(sunAt([19, 69.6], underSun(dayOf('12-21'), 12, 19)).up < 0); near(underSun(dayOf('06-21'), 12, 0, true)[0], 0.4, 0.4);
});
test('hours and days run, wrong ones are named', () => { const e = { t: 1, dur: 4, hour: 16, to: 20, date: '12-21', toDate: '01-20' }; assert.equal(sunNow(e, 0, 9).hour, 16); assert.equal(sunNow(e, 3, 9).hour, 18); assert.equal(sunNow(e, 9, 9).day, dayOf('01-20')); assert.equal(dateText(dayOf('12-21')), '21 December'); assert.equal(dateText(dayOf('03-01')), '1 March'); assert.equal(hourText(18.5), '18:30'); assert.match(sunProblem({ date: 'summer' }), /06-21/); assert.equal(sunProblem(e), ''); });
