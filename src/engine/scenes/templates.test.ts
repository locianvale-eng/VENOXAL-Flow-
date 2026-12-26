import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { buildRecipe } from './presets';
import { choices, structureNotes, TEMPLATES } from './templates';

const story = (n: string) => JSON.parse(fs.readFileSync(`examples/story-${n}.json`, 'utf8'));
test('the four templates: their own examples and the example stories become checked scenes', () => {
  for (const [name, t] of Object.entries(TEMPLATES)) {
    const a = buildRecipe(name, t.example); assert.ok(a.scenes.length >= 4, name); assert.ok(a.scenes.every((s) => s.say));
    const s = story(name), b = buildRecipe(name, s.data); assert.equal(s.recipe, name); assert.deepEqual(b.notes, [], `${name}: ${b.notes.join(' ')}`); assert.equal(b.scenes.filter((x) => Array.isArray(x.sfx)).length, 1); assert.ok(b.music.length > 1);
  }
});
test('the same story gives the same scenes, another seed other pictures with the same words', () => {
  for (const name of Object.keys(TEMPLATES)) {
    const d = story(name).data, looks = [1, 2, 3, 4, 5, 6].map((seed) => buildRecipe(name, { ...d, seed }).scenes); assert.deepEqual(buildRecipe(name, d).scenes, buildRecipe(name, d).scenes);
    assert.ok(new Set(looks.map((x) => JSON.stringify(x))).size >= 5, name); for (const x of looks) assert.deepEqual(x.map((s) => s.say), looks[0].map((s) => s.say));
  }
  const p = choices(3); for (let i = 0; i < 8; i++) assert.notDeepEqual(p.camera('India', i), p.camera('India', i + 1));
});
test('the shape of the story is checked', () => {
  const s = (say: string, more: any = {}) => ({ use: 'map', say, ...more }), words = (n: number) => Array(n).fill('word').join(' ');
  const bad = structureNotes([s(`${words(25)}.`), s(words(20), { sfx: [] }), s(words(80)), s('Subscribe now')]).join('\n');
  for (const x of [/last answer is over at/, /0 turns/, /first sentence is long/, /does not lead back/, /likes or subscriptions/]) assert.match(bad, x);
});
test('what is missing is said in words', () => {
  assert.throws(() => buildRecipe('reasons', { place: 'India', hook: { say: 'a' }, reasons: [{ say: 'b' }] }), /at least two/);
  assert.throws(() => buildRecipe('journey', { who: 'A', start: 'Rome', hook: { say: 'a' }, stops: [{ say: 'b' }] }), /needs "to"/);
  assert.throws(() => buildRecipe('conquest', { realm: 'Prussia', from: 1800, hook: { say: 'a' }, steps: [{ say: 'b' }] }), /needs "year"/);
  assert.throws(() => buildRecipe('reasons', { place: 'India', hook: { say: 'a' }, reasons: [{ say: 'b', sticker: 'unicornzz' }, { say: 'c' }] }), /unicornzz/);
});
