import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyWords } from './lib/patchwords.mjs';
import { clipWords, early, groups, numberIn, planStory, yearIn } from './lib/plan.mjs';
import { shorten } from './lib/brief.mjs';
import { formatStory, lost, tidy } from './lib/storyfile.mjs';
import { fill, template } from './lib/ownscenes.mjs';
import { rank, stock } from './lib/stock.mjs';
import { withLines } from './lib/where.mjs';

const find = (n) => { const k = { Jamaica: 'country', France: 'country', Germany: 'country', Russia: 'country', Mumbai: 'city', Dubai: 'city' }[n]; if (!k) throw new Error('unknown'); return { kind: k, pop: 5e6 }; };
const uses = (t, o) => planStory(t, { find, ...o }).scenes.map((s) => s.use);

test('plan: every sentence keeps its words and gets a fitting scene', () => {
  const t = 'This is Jamaica, an island in the sea. The sand of the beach was gone. Up to 500 truckloads of it were taken. Ships leave Mumbai for Dubai every day. France and Germany share a long border.', s = planStory(t, { find });
  assert.deepEqual(s.scenes.map((x) => x.use), ['film.flight', 'film.beach', 'film.count', 'map.route', 'map.border']);
  assert.equal(s.scenes.map((x) => x.say).join(' '), t); assert.equal(s.scenes[2].value, 500); assert.equal(s.scenes[3].vehicle, 'ship');
  assert.ok(!uses(t, { aspect: '16:9' }).some((u) => /^film\.(beach|count)/.test(u))); assert.equal(uses('Russia is the largest country of the world.')[0], 'map.country');
});
test('plan: numbers, years, places and words', () => {
  assert.equal(yearIn('In 2008, a resort'), '2008'); assert.equal(yearIn('It cost 2008 million dollars'), undefined); assert.equal(numberIn('In 1995 nothing'), null);
  assert.equal(numberIn('sold 35 million tons').value, 35); assert.equal(numberIn('five hundred trucks came').value, 500); assert.equal(early('The sand was gone', 'gone'), 'sand'); assert.equal(early('gone is the sand', 'gone'), 'gone');
  assert.deepEqual(groups('Not a towel. Not a boat, the beach. The end of this is a longer sentence.').length, 2); assert.ok(!/never|the/.test(clipWords('The police never found it')));
});
test('patch: words change exactly the fields they mean', () => {
  const s = { scenes: [{ use: 'film.beach', say: 'A' }, { visual: { type: 'video', file: 'a.mp4' }, say: 'B' }], music: [{ mood: 'epic' }] }, go = (w, x = s) => applyWords(structuredClone(x), w).story ?? applyWords(structuredClone(x), w);
  const m = go(['music quieter']); assert.equal((m.music[0] ?? m.music).level, 18);   // dB under the voice: more = quieter
  assert.equal(go(['scene 1 quieter']).scenes[0].sfxVolume < 1, true); assert.ok(Array.isArray(go(['scene 2 slower']).scenes[1].speedRamp ?? go(['scene 2 slower']).scenes[1].visual.speedRamp));
  assert.throws(() => go(['scene 9 slower']));
});
test('short output: at most 15 lines, the log is named', () => { const l = shorten(Array.from({ length: 80 }, (_, i) => `l${i}`), 'x.log'); assert.equal(l.length, 15); assert.match(l.join(), /x\.log/); assert.equal(l.at(-1), 'l79'); });
test('errors name the line of the story file', () => { const t = formatStory({ title: 'x', scenes: [{ use: 'text.title', text: 'a' }, { use: 'map.route', from: 'Atlantis', to: 'B' }] }); assert.match(withLines('Scene 2: place "Atlantis" is unknown.', t), /line 5/); assert.deepEqual(JSON.parse(t).scenes.length, 2); assert.equal(tidy({ a: undefined, b: [1] }), '{ "b": [1] }'); });
test('a file with another ending or in another folder is found', () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'lost-')); fs.mkdirSync(path.join(d, 'a')); fs.writeFileSync(path.join(d, 'a/Voice.mp3'), 'x'); assert.equal(lost('voice.wav', d, () => {}), path.join(d, 'a/Voice.mp3')); fs.rmSync(d, { recursive: true }); });
test('clips: long upright ones first, fewer words when nothing is found', async () => {
  assert.equal(rank([{ id: 1, width: 1920, height: 1080, duration: 2 }, { id: 2, width: 1080, height: 1920, duration: 9 }])[0].id, 2);
  const asked = [], d = fs.mkdtempSync(path.join(os.tmpdir(), 'st-')), lib = { root: d, items: [], get: () => null, add: (x) => x, filePath: (i) => path.join(d, i.file) };
  const it = await stock(lib, 'police steal sand', { from: { pixabay: async ({ query }) => { asked.push(query); return query === 'sand' ? [{ id: 'p1', width: 1080, height: 1920, duration: 8, download_url: 'x' }] : []; } }, get: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) }) });
  assert.deepEqual(asked, ['police steal sand', 'steal sand', 'sand']); assert.equal(it.id, 'p1'); fs.rmSync(d, { recursive: true });
});
test('own scenes: a saved scene is filled with new values', () => { const t = template({ use: 'chart.counter', value: 500, label: 'trucks' }, { n: 500 }); assert.deepEqual(fill(t.scene ?? t, { n: 7 }).value, 7); });
test('renders of changed scenes are stopped, those still used go on', async () => {
  const { stopUnneeded } = await import('./lib/blenderjobs.mjs'), { spawn } = await import('node:child_process'), d = fs.mkdtempSync(path.join(os.tmpdir(), 'bj-')); fs.mkdirSync(path.join(d, 'blender'));
  const f = ['aaaaaaaaaaaa', 'bbbbbbbbbbbb'].map((h) => path.join(d, `blender/${h}.mp4`)), c = f.map(() => spawn('sleep', ['20'], { detached: true, stdio: 'ignore' })); f.forEach((x, i) => fs.writeFileSync(`${x}.lock`, String(c[i].pid)));
  const ended = new Promise((r) => c[0].on('exit', () => r(true))); assert.deepEqual(stopUnneeded({ a: f }, { a: [f[1]] }), ['aaaaaaaaaaaa.mp4']); assert.equal(await ended, true); assert.equal(c[1].exitCode, null); process.kill(-c[1].pid); fs.rmSync(d, { recursive: true });
});
