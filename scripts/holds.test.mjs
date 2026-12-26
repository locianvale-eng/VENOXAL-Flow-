import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ask } from './lib/gemini.mjs';
import { openingProblem, openingScene } from './lib/openings.mjs';
import { pinnedQuestion } from './lib/pack.mjs';
import { loopCheck, placeBet, placeHidden, replayProblem } from './lib/replay.mjs';
import { judgeTension, questionsOf } from './lib/tension.mjs';
import { freshSeed, marksOf, noteUsed, others, readUsed, repeats } from './lib/used.mjs';
import { frameTimes, judgeViewer } from './lib/viewer.mjs';

test('questions: always one open, the main one last, a new one every 10 s', () => {
  const s = [[{ text: 'Why?', start: 0, end: 2 }], [{ text: 'Who is it?', start: 2, end: 8 }], [{ text: 'It is me.', start: 8, end: 14 }], [{ text: 'So.', start: 14, end: 20 }]], q = questionsOf([{ opens: 'a' }, { opens: 'b' }, { closes: 'b' }, { closes: 'a' }], [0, 2, 8, 14], [2, 8, 14, 20], s);
  assert.deepEqual(q.bad, []); assert.deepEqual(judgeTension(q.questions, 20), []);
  assert.match(judgeTension([{ name: 'a', from: 1, to: 5 }], 30).join('\n'), /no question is open from 5\.0 s[^]*already answered[^]*without a new question/); assert.match(judgeTension([{ name: 'a', from: 1, to: null }], 8)[0], /never answered/);
  assert.match(questionsOf([{ closes: 'x' }], [0], [2], [[]]).bad[0], /no scene before it opens it/);
});
test('the last line has to lead into the first one', () => {
  assert.equal(loopCheck(['Why does Norway own this island?', 'And because nobody wanted it,']).ok, true); assert.equal(loopCheck(['This border is strange.', 'So the border stays strange.']).ok, true);
  assert.equal(loopCheck(['This border is strange.', 'Thanks for watching, subscribe!']).kind, 'goodbye'); assert.equal(loopCheck(['This border is strange.', 'Bananas grow in Ecuador.']).ok, false);
});
test('bet: offered near 40 %, answered in the last scene', () => {
  const sc = [{}, {}, {}], t = placeBet({ question: 'Q?', a: '1', b: '2', right: 'b' }, sc, [0, 8, 14], [8, 14, 20], [[{ end: 7.5 }], [{ end: 13 }], [{ end: 19 }]]); assert.ok(t > 5 && t < 11); assert.equal(sc.filter((x) => x.overlay).length, 2); assert.equal(sc[2].overlay[0].right, 'b');
  assert.match(replayProblem({ bet: { question: 'x' } }), /bet needs/); assert.match(replayProblem({ hidden: { sticker: 'x' } }), /source/); assert.equal(replayProblem({}), '');
});
test('the hidden detail stands where its place can be seen, and only the pinned comment speaks of it', async () => {
  const spec = { scene: 'map', camera: [{ t: 0, at: 'Iceland', zoom: 5 }] }, job = { project: { duration: 6, exportSettings: { aspectRatio: '9:16' }, tracks: [{ id: 'track_video_main', clips: [{ assetId: 'a', startTime: 0, duration: 6 }] }] }, assets: { a: { spec } } }, h = { sticker: 'penguin', at: 'Iceland', fact: 'F.', source: 'S' };
  assert.equal((await placeHidden(job, h)).ok, true); assert.equal(spec.elements[0].hidden, true); assert.match(pinnedQuestion(job), /^Did you see the penguin\?.*F\./); assert.equal((await placeHidden(job, { ...h, at: 'Australia' })).ok, false);
});
test('what repeats is named, the same video made again is not compared with itself', () => {
  const a = { opening: 'hook.zoom', camera: 'in out', palette: 'ggt', music: 'm', transitions: 'whip', stickers: ['crown', 'ship'], last: 'question' }, f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'used-')), 'used.json');
  noteUsed(f, 'One', { ...a, seed: 5 }); noteUsed(f, 'One', { ...a, seed: 5 }); const l = readUsed(f); assert.equal(l.length, 1); assert.deepEqual(others(l, 'One'), []);
  const r = repeats(a, l); assert.deepEqual(r.map((x) => x.what), ['opening', 'camera', 'palette', 'stickers']); assert.match(r[0].text, /Instead: begin with hook/); assert.deepEqual(repeats({ ...a, opening: 'map', camera: 'along', palette: 'vintage', stickers: ['tank'] }, l), []);
  assert.equal(freshSeed(l, 'One', (s) => [s]), 5); const sig = (s) => [s % 2, s % 3]; assert.notEqual(freshSeed(l, 'Two', sig) % 2, 1);
  const m = marksOf({ scenes: [{ use: 'hook.zoom', narration: 'Why?' }], assets: { a: { spec: { scene: 'map', camera: [{ t: 0, fit: 'x', closer: -2 }, { t: 1, fit: 'x' }] } } }, project: { tracks: [{ id: 'track_video_main', clips: [{ assetId: 'a' }] }] } }); assert.equal(m.camera, 'in'); assert.equal(m.last, 'question');
});
test('test viewer: empty or wrong answers mark a scene', async () => {
  const job = { project: { title: 'Why Bouvet Island is lonely', duration: 20 }, about: { places: ['Bouvet Island', 'Norway'] }, scenes: [{ start: 0, narration: 'A lonely island.' }, { start: 6 }, { start: 12 }] };
  assert.deepEqual(judgeViewer({ about: 'a lonely island', where: 'near Norway', question: 'who lives there', swipe_second: null }, job), []); assert.deepEqual(judgeViewer({ about: '', where: '', question: '', swipe_second: 13, swipe_why: 'slow' }, job).map((x) => x.scene), [1, 1, 1, 3]);
  assert.ok(frameTimes(60).length <= 40); const a = await ask({ text: 'x', json: true }, { env: { GEMINI_API_KEY: 'k' }, f: async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"about":"x"}' }] } }] }) }) }); assert.equal(a.about, 'x');
});
test('three openings, own ones first', () => {
  const s = { scenes: [{ use: 'map.country', place: 'Japan', say: 'Hi.' }], openings: { scale: { use: 'hook.scale', place: 'Japan', over: 'France' } } }; assert.equal(openingScene('scale', s).over, 'France'); assert.equal(openingScene('impossible', s).place, 'Japan'); assert.match(openingProblem({ opening: 'x' }), /one of/); assert.equal(openingProblem(s), '');
});
