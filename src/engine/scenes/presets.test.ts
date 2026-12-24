import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRecipe, checkOrder, checkScenes, expandScene, OVERLAYS, RECIPES, sceneSounds, SCENES } from './presets';

test('every scene in the catalogue has an example that works', () => {
  for (const [use, e] of Object.entries(SCENES)) { const o = { use, ...e.example }; assert.equal(checkOrder(o) || '', '', use); const spec = expandScene(o, 5) as { scene: string }; assert.ok(spec.scene, use); for (const s of sceneSounds(spec, 5)) assert.ok(s.t >= 0 && s.t < 5, use); }
});
test('missing and unknown fields are named in one message', () => {
  assert.match(checkOrder({ use: 'map.route', from: 'India' }) || '', /to/); assert.match(checkOrder({ use: 'map.nowhere' }) || '', /map\.nowhere/);
  assert.throws(() => checkScenes([{ use: 'map.route' }, { use: 'nope' }]), /Scene 1[\s\S]*Scene 2/);
});
test('every recipe builds a narrated video from its example', () => {
  for (const [k, r] of Object.entries(RECIPES)) { const v = buildRecipe(k, r.example); assert.ok(v.scenes.length >= 3, k); assert.ok(v.scenes.every((s) => s.say), k); for (const s of v.scenes) expandScene(s, 4, { look: v.look }); }
  assert.throws(() => buildRecipe('top5', {}), /needs/); assert.ok(Object.keys(OVERLAYS).length > 5);
});
test('two text scenes cut, a map dissolves', () => {
  const s = buildRecipe('history', RECIPES.history.example).scenes; s.slice(1).forEach((x, i) => assert.equal(x.transition, x.use.startsWith('map') || s[i].use.startsWith('map') ? 'dissolve' : 'none'));
});
