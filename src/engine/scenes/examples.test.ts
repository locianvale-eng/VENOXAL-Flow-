import assert from 'node:assert/strict';
import test from 'node:test';
import { buildRecipe, ELEMENTS, expandScene, isCut, isFilm, isShot, RECIPES, SCENES } from './presets';
import { resolvePlace } from './places';

/** every place name written in a map order */
const PLACE_KEYS = ['place', 'at', 'from', 'to', 'points', 'fit', 'a', 'b', 'of'];
function placesIn(x: any, key = ''): string[] {
  if (typeof x === 'string') return PLACE_KEYS.includes(key) ? [x] : [];
  if (Array.isArray(x)) return x.flatMap((y) => placesIn(y, key));
  if (x?.type === 'realm') return [];   // a realm has its years: realms.test.ts
  return x && typeof x === 'object' ? Object.entries(x).flatMap(([k, y]) => placesIn(y, k)) : [];
}
const known = (name: string, order: any) => { const specs: any[] = []; JSON.stringify(order, (_, v) => { if (v && typeof v === 'object' && v.scene === 'map') specs.push(v); return v; });
  for (const s of specs) for (const p of placesIn(s)) assert.doesNotThrow(() => ['world', 'ride'].includes(p) || resolvePlace(p), `${name}: ${p}`); return specs.length; };

test('every place in the examples of the catalogue is known', () => {
  let maps = 0;
  for (const [use, s] of Object.entries(SCENES)) if (!isCut(use) && !isShot(use) && !isFilm(use)) maps += known(use, expandScene({ use, ...s.example }, 5, { people: true }));
  for (const [name, r] of Object.entries(RECIPES)) for (const s of (buildRecipe(name, r.example as any) as any).scenes) { const o = s.scene ?? s; if (o.use && !isCut(o.use) && !isShot(o.use)) maps += known(name, expandScene(o, 5)); }
  for (const [name, e] of Object.entries(ELEMENTS)) maps += known(name, { scene: 'map', elements: [{ type: name, ...(e as any).example }] });
  assert.ok(maps > 60, `only ${maps} maps looked at`);
});
