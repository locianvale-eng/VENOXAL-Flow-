import { expect, test } from 'bun:test';
import { checkShot, expandShot } from '../src/engine/scenes/shots.ts';
import { checkCutout } from '../src/engine/scenes/cutoutOrder.ts';
import { chainMaps } from '../src/engine/scenes/presets.ts';
import { prepareWalls } from './lib/wall.mjs';

test('shot.walk: open ground, glowing line, ice; wrong words are refused', () => {
  const o = { use: 'shot.walk', road: false, trail: '#ffc814', ground: 'ice' }; expect(checkShot(o)).toBe(''); expect(expandShot(o, 4).spec.objects[0]).toMatchObject({ road: false, trail: '#ffc814', ground: 'ice', model: 'walk' });
  expect(checkShot({ use: 'shot.walk', trail: 'yellow' })).toMatch(/#ffc814/); expect(checkShot({ use: 'shot.walk', road: 'no' })).toMatch(/false/); expect(checkShot({ use: 'shot.walk', action: 'swim', trail: '#ffffff' })).toMatch(/swim/);
  expect(checkCutout({ ground: 'ice' })).toBe(''); expect(JSON.stringify(expandShot({ use: 'shot.walk' }, 4))).not.toMatch(/road|trail/);
});
test('shot.wall: a mountain by name or position, its heights and pictures are fetched', () => {
  expect(checkShot({ use: 'shot.wall' })).toMatch(/place/); expect(checkShot({ use: 'shot.wall', place: 'Mount Nowhere at all' })).toMatch(/shot.wall/); expect(checkShot({ use: 'shot.wall', place: 'Eiger', side: 'up' })).toMatch(/north/);
  const s = expandShot({ use: 'shot.wall', place: 'Nanga Parbat', side: 'south', action: 'look' }, 5).spec, o = s.objects[0]; expect(o.peak).toEqual([74.5892, 35.2375]); expect(o.side).toBe(180); expect(o.place).toBeUndefined();
  const asked = []; prepareWalls(s, () => {}, (t) => { asked.push(...t); return { failed: [] }; }); expect(o.near.bbox[0]).toBeLessThan(74.5); expect(asked.some((t) => t.startsWith('terrarium/13/'))).toBe(true); expect(asked.some((t) => t.startsWith('s2/9/'))).toBe(true);
  expect(() => prepareWalls(s, () => {}, (t) => ({ failed: t }))).toThrow(/height tiles/);
});
test('map.bearing stays a globe also after a flat map', () => {
  const list = [{ spec: { scene: 'map', view: 'flat' }, dur: 4, order: { use: 'map.route' } }, { spec: { scene: 'map', view: 'globe' }, dur: 4, order: { use: 'map.bearing' } }]; chainMaps(list); expect(list[1].spec.view).toBe('globe');
});
