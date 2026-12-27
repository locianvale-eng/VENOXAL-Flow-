import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { checkOrder, expandScene, sceneSounds, syncLabels } from './presets';
import { DO, facesRight, findSticker, poseOf, searchStickers, STICKER_NAMES, stickerProblem, stickerSound } from './stickers';

test('every sticker has its picture, and every picture a name', () => {
  const files = fs.readdirSync('public/stickers').filter((f) => f.endsWith('.svg')).map((f) => f.slice(0, -4)).sort();
  assert.deepEqual(STICKER_NAMES.filter((n) => n !== 'knight').sort(), files); /* the knight is only a realistic picture */ assert.ok(files.length > 200); assert.ok(fs.existsSync('public/stickers/LICENSE.txt'));
});
test('stickers are found by other words, and a wrong name says what is near', () => {
  assert.equal(findSticker('Lorry'), 'truck'); assert.equal(findSticker('unicornzz'), null); assert.match(stickerProblem('unicornzz'), /stickers/); assert.equal(stickerProblem('crown'), '');
  assert.ok(searchStickers('ship').length >= 2); assert.ok(facesRight('tank') && facesRight('truck') && !facesRight('truck', true)); assert.equal(stickerSound('cannon'), 'boom');
});
test('the four states: comes, lives, answers a word, goes; the same every time', () => {
  assert.ok(poseOf({ t: -0.1 }).a === 0); assert.ok(poseOf({ t: 2, seed: 4 }).a === 1); assert.ok(poseOf({ t: 5, gone: 1 }).a === 0);
  assert.deepEqual(poseOf({ t: 2.3, seed: 7 }), poseOf({ t: 2.3, seed: 7 }));
  for (const does of DO) assert.notDeepEqual(poseOf({ t: 3, seed: 3, react: 0.25, does }), poseOf({ t: 3, seed: 3, react: -1, does }), does);
  assert.equal(poseOf({ t: 6, react: 3, does: 'ban' }).ban, 1);
});
test('a map element and an overlay: checked by name, on a spoken word, with their own sounds', () => {
  assert.match(checkOrder({ use: 'map.country', place: 'India', elements: [{ type: 'sticker', name: 'unicornzz', at: 'Delhi' }] }), /unicornzz/);
  assert.match(checkOrder({ use: 'text.title', text: 'a', overlay: [{ type: 'sticker', name: 'unicornzz' }] }), /unicornzz/);
  const e = expandScene({ use: 'map.country', place: 'India', elements: [{ type: 'sticker', name: 'cannon', at: 'Delhi', t: 1, ban: 3 }] }, 5), k = sceneSounds(e as any, 5).map((x) => x.kind);
  assert.ok(k.includes('boom') && k.includes('wrong'), k.join());
  const s: any = { scene: 'map', elements: [{ type: 'sticker', name: 'passport', at: 'Delhi', word: 'passport', ban: 'forbidden' }] };
  syncLabels(s, [{ text: 'your', start: 0 }, { text: 'passport', start: 0.5 }, { text: 'forbidden', start: 2 }]);
  assert.equal(typeof s.elements[0].ban, 'number');
});
test('banner, scroll and table: known to every map, wrong ones are named', () => {
  const m = (e: any, o: any = {}) => checkOrder({ use: 'map.country', place: 'India', elements: [e], ...o });
  assert.equal(m({ type: 'banner', name: 'Akbar', sub: 'Emperor', sticker: 'crown', side: 'right' }, { table: true }), ''); assert.match(m({ type: 'banner', name: 'A', sticker: 'unicornzz' }), /unicornzz/); assert.match(m({ type: 'banner', name: 'A', side: 'top' }), /left, right/);
  assert.equal(m({ type: 'scroll', from: 1444, to: 1453 }), ''); assert.match(m({ type: 'scroll' }), /needs text/);
  assert.equal(expandScene({ use: 'map.realms', realms: ['Prussia 1800'], table: true }, 5).table, true);
});
