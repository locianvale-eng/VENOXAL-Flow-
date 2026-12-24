import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expandScene } from './presets';
import { exampleValues, fieldsOf, placeField, SCENE_CHOICES, toOrder } from './sceneForm';
import { overlaySpec } from './sceneClips';

test('the example of every scene survives the form and can be drawn', () => {
  for (const c of SCENE_CHOICES.filter((x) => !x.computer)) {
    const v = exampleValues(c.use); if ('image' in v && c.use === 'text.picture') v.image = 'data:image/png;base64,x';
    const o = toOrder(c.use, v);
    if (o.use === 'overlay') assert.ok(overlaySpec(o), c.use); else assert.ok(expandScene(o, 5), c.use);
  }
});
test('typed lines become the right fields', () => {
  assert.deepEqual(toOrder('chart.bars', { title: 'Size', items: 'India = 3,287\nNepal: 147' }).items, [{ label: 'India', value: 3287, flag: 'India' }, { label: 'Nepal', value: 147, flag: 'Nepal' }]);
  assert.deepEqual(toOrder('map.values', { data: 'India = 5\nChina = 4' }).data, { India: 5, China: 4 });
  assert.deepEqual(toOrder('map.place', { place: '28.61, 77.21' }).place, [77.21, 28.61]);
  assert.equal(toOrder('map.place', { place: 'Leh' }, { mapStyle: 'relief', look: 'earth' }).style, 'relief');
  assert.equal(toOrder('text.title', { text: 'Hi' }, { mapStyle: 'relief' }).style, undefined);
  assert.equal(toOrder('text.question', { text: 'Which?', options: 'A\nB', answer: '2' }).answer, 1);
  assert.deepEqual(toOrder('text.compare', { left: 'India', right: 'My town', rows: 'People = 1.4B = 900' }).rows, [{ label: 'People', left: '1.4B', right: '900' }]);
  assert.deepEqual(toOrder('hook.beforeafter', { before: '1914: Austria, Hungary', after: '1920: Austria' }).before, { year: 1914, places: ['Austria', 'Hungary'] });
});
test('mistakes come back as one plain sentence', () => {
  assert.throws(() => toOrder('chart.bars', { items: 'India = many' }), /India: "many" is not a number/);
  assert.throws(() => toOrder('map.route', { from: 'Delhi' }), /Still needed: to/);
  assert.throws(() => toOrder('map.place', { place: '120, 20' }), /latitude first/);
});
test('a searched place knows its field', () => { assert.equal(placeField('map.place'), 'place'); assert.equal(placeField('map.versus'), 'a'); assert.equal(placeField('chart.bars'), null); assert.ok(fieldsOf('map.route').find((f) => f.key === 'vehicle')?.options); });
