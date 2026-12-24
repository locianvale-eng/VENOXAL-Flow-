import assert from 'node:assert/strict';
import test from 'node:test';
import { checkTheme, THEMES, expandScene, LOOK_LIST, MAP_STYLE_LIST } from './presets';
import { LOOKS } from './kit';
import { MAP_STYLES } from './mapStyles';
import { nearPart } from './mapScene';

test('a theme sets everything and refuses what belongs to the other one', () => {
  assert.equal(checkTheme('ggt', [{ use: 'cut.dam' }, { use: 'map.country', place: 'India', style: 'night' }]), '');
  const bad = checkTheme('knowledgia', [{ use: 'cut.dam' }, { use: 'map.country', place: 'India', style: 'neon' }, { use: 'map.place', place: 'Paris', close: 'city' }, { use: 'map.border', a: 'Spain', b: 'Portugal', transition: 'glitch' }], { look: 'earth' });
  assert.equal(bad.split('\n').length, 5); assert.match(checkTheme('xx', []), /ggt, knowledgia/);
  for (const t of Object.values(THEMES)) { assert.ok(LOOKS[t.look]); assert.ok(t.maps.every((m) => MAP_STYLES[m])); assert.equal(LOOKS[t.look].map, t.maps[0]); }
  assert.deepEqual(Object.keys(LOOK_LIST).sort(), Object.keys(LOOKS).sort()); assert.deepEqual([...MAP_STYLE_LIST].sort(), Object.keys(MAP_STYLES).sort());
});
test('a seed changes speed and moves, the same seed repeats them', () => {
  const o = { use: 'map.country', place: 'India' }, f = (seed: number) => JSON.stringify(expandScene(o, 6, { seed }));
  assert.equal(f(3), f(3)); assert.notEqual(f(3), f(4));
});
test('a giant beside small countries does not zoom the camera out to the whole world', () => {
  const germany: [number, number][] = [[6, 47], [15, 47], [15, 55]], russia: [number, number][] = [[28, 56], [30, 60], [34, 52], [60, 55], [100, 60], [178, 68]];
  assert.equal(Math.max(...nearPart([germany, russia]).map((p) => p[0])), 34); assert.equal(nearPart([russia]).length, 6);
});
