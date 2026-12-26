import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { geoArea, geoContains } from 'd3-geo';
import list from '../maps/realms.json';
import { findRealm, loadRealm, REALM_ALIASES, realmProblem, realmsAt, realmShape, realmSpot, realmVersions, searchRealms, splitYear } from './realms';
import { realmPlan, realmYear } from './realmElement';
import { realmCredit, unknownPlaces } from './mapNames';
import { fitInside } from './inside';
import { checkOrder, expandScene } from './presets';

const dir = path.resolve('public/maps'), get = async <T>(f: string): Promise<T> => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
const shape = async (n: string, y: number) => { const h = findRealm(n, y)!; assert.ok(h, `${n} ${y}`); await loadRealm(h.id, get); return { h, f: realmShape(h)! }; };

test('a year behind a name is read in every usual way', () => {
  assert.deepEqual(splitYear('Prussia, 1800'), { name: 'Prussia', year: 1800 }); assert.deepEqual(splitYear('Rome (117 AD)'), { name: 'Rome', year: 117 });
  assert.deepEqual(splitYear('Persia 500 BC'), { name: 'Persia', year: -500 }); assert.equal(splitYear('Paris'), null);
});
test('every realm of the list has its file, every version a shape', () => {
  const rows = Object.entries(list as unknown as Record<string, [string, number, number[]]>); assert.ok(rows.length > 1300);
  for (const [id, [name, , years]] of rows) { assert.ok(fs.existsSync(path.join(dir, 'realms', `${id}.json`)), name); assert.equal(years.length % 2, 0); for (let i = 0; i < years.length; i += 2) assert.ok(years[i] <= years[i + 1], name); }
  for (const [k, l] of Object.entries(REALM_ALIASES)) for (const n of l) assert.ok(rows.some(([, r]) => r[0] === n), `${k}: ${n}`);
});
test('borders are where history puts them', async () => {
  const inside = async (n: string, y: number, at: [number, number]) => geoContains((await shape(n, y)).f as never, at);
  assert.ok(await inside('Ottoman Empire', 1683, [32.86, 39.93])); assert.ok(await inside('Ottoman Empire', 1683, [19.05, 47.5]), 'Buda'); assert.ok(!(await inside('Ottoman Empire', 1400, [28.75, 41.12])), 'Constantinople before 1453'); assert.ok(await inside('Ottoman Empire', 1500, [28.75, 41.12]));
  assert.ok(await inside('Rome', 117, [2.35, 48.85])); assert.ok(!(await inside('Rome', 117, [13.4, 52.5])), 'Berlin was never Roman'); assert.ok(await inside('Prussia', 1800, [21.02, 52.24]), 'Warsaw was Prussian in 1800');
  for (const [n, y] of [['Russia', 1812], ['Mongol Empire', 1279], ['Rome', 117]] as const) { const a = geoArea((await shape(n, y)).f as never); assert.ok(a > 0.05 && a < 2, `${n} is wound the right way (${a})`); }
});
test('a missing year is said, never guessed', () => {
  assert.match(realmProblem('Prussia', 1863), /No borders of "Prussia" are known for 1863\. Known: /); assert.equal(findRealm('Prussia', 1863), null); assert.equal(realmProblem('Paris', 1800), '');
  assert.match(unknownPlaces({ scene: 'map', elements: [{ type: 'realm', place: 'Prussia 1863' }] }).join(), /1863/); assert.match(unknownPlaces({ scene: 'map', camera: [{ t: 0, fit: 'Prussia 1863' }] }).join(), /1863/);
  assert.deepEqual(unknownPlaces({ scene: 'map', elements: [{ type: 'realm', place: 'Ottoman Empire', from: 1400, to: 1683 }] }), []);
});
test('growth: versions in order, the year runs from the first to the last', () => {
  const v = realmVersions('Ottoman Empire', 1400, 1683); assert.ok(v.length > 5); v.reduce((a, b) => { assert.ok(b.year > a.year); return b; });
  const e = { type: 'realm', place: 'Ottoman Empire', from: 1400, to: 1683, t: 0.4 } as never; assert.equal(realmYear(e, 0, 8), 1400); assert.equal(realmYear(e, 20, 8), 1683); let y = 0; for (let t = 0; t < 8; t += 0.1) { const n = realmYear(e, t, 8); assert.ok(n >= y); y = n; }
  assert.equal(realmPlan({ type: 'realm', place: 'Persia 500 BC' } as never).from, -500); assert.ok(realmsAt(1812).length > 80); assert.match(searchRealms('prussia').join('\n'), /Kingdom of Prussia/);
});
test('the name stands inside the land and is as big as it allows', async () => {
  for (const [n, y] of [['Prussia', 1800], ['Ottoman Empire', 1683], ['Rome', 117], ['Mongol Empire', 1279], ['France', 1789]] as const) {
    const { h, f } = await shape(n, y), q = fitInside(f, n.toUpperCase())!; assert.ok(q, n); const mid = q.line.slice(6, 35); assert.ok(mid.filter((p) => geoContains(f as never, p)).length >= mid.length * 0.9, `${n} leaves its land`); assert.ok(geoContains(f as never, realmSpot(h) as never), `${n} spot`);
  }
});
test('scene, element and credit', () => {
  const o = { use: 'map.realms', realms: ['France', { place: 'Prussia', color: '#123456' }], year: 1800 }; assert.equal(checkOrder(o) || '', ''); const s = expandScene(o, 5), e = s.elements; assert.equal(e.length, 2); assert.notEqual(e[0].color, e[1].color); assert.equal(e[1].color, '#123456'); assert.equal(s.realms, undefined);
  assert.match(realmCredit(s)!, /CC BY 4\.0/); assert.equal(realmCredit(expandScene({ use: 'map.country', place: 'India' }, 5)), null); assert.ok(realmCredit({ scene: 'map', era: 1812 }));
  assert.match(checkOrder({ use: 'map.world', places: ['India'], elements: [{ type: 'realm', place: 'Prussia' }] }) || '', /needs a year/); assert.match(checkOrder({ use: 'map.world', places: ['India'], elements: [{ type: 'realm', place: 'Prussia', from: 'soon' }] }) || '', /is a year/);
});

test('no old realm covers the whole Earth by mistake', async () => {
  const { geoArea } = await import('d3-geo'), fs = await import('node:fs'), { loadRealm, realmShape } = await import('./realms');
  for (const id of ['spanish-empire', 'british-empire']) { await loadRealm(id, async (r) => JSON.parse(fs.readFileSync(`public/maps/${r}`, 'utf8'))); for (let v = 0; ; v++) { const s = realmShape({ id, v }); if (!s) break; assert.ok(geoArea(s as never) < 5, `${id} ${v}`); } }
});
test('Prussia of 1812 is Prussia (the source calls that shape Confederation of the Rhine)', () => { assert.equal(findRealm('Prussia', 1812)?.name, 'Kingdom of Prussia'); assert.equal(findRealm('Confederation of the Rhine', 1812), null); });
