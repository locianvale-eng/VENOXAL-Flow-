import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findEmpty, gaps, ideas, reportEmpty, sceneContent } from './lib/empty.mjs';
import { spokenWords } from './empty.mjs';

const map = (spec, start, dur, x = {}) => ({ n: x.n ?? 1, use: 'map', start, dur, joined: true, rows: [], kind: 'procedural-scene', spec: { scene: 'map', ...spec }, ...x });
const card = (t, until) => ({ type: 'card', text: 'x', t, ...(until ? { until } : {}) });
test('a stretch with only the map and the caption is found, also over the border between two scenes', () => {
  const g = findEmpty([map({ elements: [card(0, 4.5)] }, 0, 6), map({ elements: [card(1)] }, 6, 4, { n: 2 })]); expect(g).toHaveLength(1); expect(g[0]).toMatchObject({ kind: 'bare', from: 4.5, to: 7, scenes: [1, 2] });
  expect(findEmpty([map({ elements: [card(0)] }, 0, 3), map({ elements: [card(1)] }, 3, 3, { n: 2 })])).toEqual([]);   // one second is fine
});
test('something is there, but nothing new comes', () => {
  const g = findEmpty([map({ elements: [card(0)] }, 0, 9)]); expect(g).toHaveLength(1); expect(g[0]).toMatchObject({ kind: 'stale', from: 0, to: 9 });
  expect(findEmpty([map({ elements: [card(0), card(3.5), card(7)] }, 0, 9)])).toEqual([]);
  expect(findEmpty([map({ elements: [{ type: 'flood', t: 0.4 }] }, 0, 9)])).toEqual([]);   // goes on moving
  expect(findEmpty([map({ elements: [card(0)] }, 0, 5.5)], [], { wide: true })).toEqual([]);   // 16:9 may be calmer
});
test('overlays, routes, a dive from space, charts and films count; a small camera move and a map without anything do not', () => {
  expect(findEmpty([map({}, 0, 5)], [[0, 5, 'number'], [2.5, 5, 'text']])).toEqual([]);
  expect(findEmpty([map({ routes: [{ points: ['A', 'B'], t: 0.5, dur: 5 }] }, 0, 6)])).toEqual([]);
  const dive = (dz) => Array.from({ length: 90 }, (_, i) => ({ t: (i + 1) / 30, zoom: 2 + (dz * (i + 1)) / 90, px: 99 })); expect(findEmpty([map({}, 0, 3, { rows: dive(5) })])).toEqual([]); expect(findEmpty([map({}, 0, 3, { rows: dive(1) })])[0].kind).toBe('bare');
  expect(sceneContent({ scene: 'chart.bars', items: [{ t: 6 }] }, 8).fresh).toContainEqual([6, 6]); expect(findEmpty([{ n: 1, start: 0, dur: 5, kind: 'video', spec: undefined }])).toEqual([]);
  expect(gaps([[1, 2], [1.5, 3]], 4)).toEqual([[0, 1], [3, 4]]);
});
test('the words of the gap give ideas: numbers first, then places, then stickers', () => {
  const o = { sticker: (w) => ({ ships: 'ship' })[w] ?? null, place: (w) => w === 'Malta', at: 'Italy' }, got = ideas('In 1812 the ships left Malta with fifteen hundred people.'.split(' '), o);
  expect(got.map((x) => x.add)).toEqual([{ type: 'card', at: 'Italy', text: '1812', word: '1812' }, { type: 'card', at: 'Italy', text: 'fifteen hundred people', word: 'fifteen' }, { type: 'ring', at: 'Malta', word: 'Malta' }, { type: 'sticker', name: 'ship', at: 'Italy', word: 'ships' }]);
  const t = reportEmpty([{ kind: 'bare', from: 1, to: 4, scene: 1, said: 'the ships', ideas: got }], 10); expect(t).toMatch(/1 empty place, 3.0 of 10.0 s/); expect(t).toMatch(/✖ 1.0 to 4.0 s \(scene 1\): only the map and the caption for 3.0 s while "the ships"/); expect(reportEmpty([], 10)).toMatch(/something new comes all the time/);
});
test('a whole job: the camera, the words and a suggestion that fits', () => {
  const cap = { id: 'cap_0', name: 'cap 1', startTime: 2, duration: 2, textStyle: { words: [{ text: 'The', start: 2 }, { text: 'train', start: 2.5 }] } }, job = { project: { duration: 6, exportSettings: { aspectRatio: '9:16' }, tracks: [{ id: 'track_video_main', clips: [{ assetId: 's', startTime: 0, duration: 6 }] }, { id: 'track_text_subtitles', clips: [cap] }] }, scenes: [{ use: 'map', start: 0, narration: 'The train' }], assets: { s: { kind: 'procedural-scene', spec: { scene: 'map', camera: [{ t: 0, at: [10, 45], zoom: 5 }], elements: [card(0, 1.2)] } } } };
  expect(spokenWords(job)).toEqual([{ text: 'The', t: 2 }, { text: 'train', t: 2.5 }]); const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'empty-')), 'job.json'); fs.writeFileSync(f, JSON.stringify(job)); const r = JSON.parse(spawnSync('node', [path.join(import.meta.dirname, 'empty.mjs'), f, '--json'], { encoding: 'utf8' }).stdout); expect(r.empty).toHaveLength(1); expect(r.empty[0].ideas[0].add).toEqual({ type: 'sticker', name: 'train', at: [10, 45], word: 'train' });
});

// ---- real sounds by themselves
test('the starter set: real CC0 recordings for every kind, and no stand-in made in code is taken any more', async () => {
  const { Library, classifyLicense } = await import('./lib/library.mjs'), { KIND, chosenSfx, sfxEntries } = await import('./lib/sfx.mjs'), root = path.resolve(import.meta.dirname, '../library'), lib = new Library(root), own = lib.items.filter((i) => i.starter);
  expect(own.length).toBeGreaterThan(300); for (const i of own) { expect(classifyLicense(i.license).risk).toBe('none'); expect(i.source_url).toMatch(/^https:\/\/freesound\.org\//); expect(fs.existsSync(lib.filePath(i))).toBe(true); }
  const files = new Set(own.map((i) => path.basename(i.file))); for (const f of fs.readdirSync(path.join(root, 'starter'))) if (f.endsWith('.ogg')) expect(files.has(f)).toBe(true);
  const none = Object.keys(KIND).filter((k) => !chosenSfx(lib, k).length); expect(none.filter((k) => KIND[k].synth)).toEqual([]);
  const ev = Object.keys(KIND).map((kind, i) => ({ t: i * 3, kind, dur: 2 })), got = sfxEntries(lib, ev); expect(got.length).toBeGreaterThan(60); expect(got.filter((e) => String(e.id).startsWith('sfx-synth-'))).toEqual([]);
  expect(got.filter((e) => e.duration !== undefined && !(e.duration > 0))).toEqual([]);
}, 60000);
test('the starter set is not written into index.json, and packs of the person are still used without it', async () => {
  const { Library } = await import('./lib/library.mjs'), { sfxEntries } = await import('./lib/sfx.mjs'), d = fs.mkdtempSync(path.join(os.tmpdir(), 'starter-')); fs.mkdirSync(path.join(d, 'starter')); const src = path.resolve(import.meta.dirname, '../library/starter'), one = fs.readdirSync(src).find((f) => f.endsWith('.ogg'));
  fs.copyFileSync(path.join(src, one), path.join(d, 'starter/a.ogg')); fs.writeFileSync(path.join(d, 'starter/sounds.json'), JSON.stringify({ items: [{ id: 'real-a', type: 'audio', file: 'starter/a.ogg', license: 'cc0', tags: ['sfx'], kinds: ['pop'], risk: 'none' }] }));
  const lib = new Library(d); lib.add({ id: 'mine', type: 'audio', file: 'media/m.ogg', license: 'cc0', source: 'x', tags: ['sfx', 'thud'] }, fs.readFileSync(path.join(src, one))); expect(JSON.parse(fs.readFileSync(path.join(d, 'index.json'), 'utf8')).items.map((i) => i.id)).toEqual(['mine']); expect(new Library(d).items.map((i) => i.id)).toEqual(['mine', 'real-a']);
  expect(sfxEntries(new Library(d), [{ t: 0, kind: 'pop' }, { t: 9, kind: 'thud' }]).map((e) => e.id)).toEqual(['real-a', 'mine']); fs.rmSync(d, { recursive: true });
});
test('missing music comes from its source; a site that does not answer is said, never silent', async () => {
  const { getMusic, missingMoods } = await import('./lib/getmusic.mjs'), { Library } = await import('./lib/library.mjs'), P = await import('../src/engine/scenes/presets.ts'), lib = new Library(fs.mkdtempSync(path.join(os.tmpdir(), 'mus-')));
  const story = { scenes: [] }; expect(missingMoods(story, P, lib)).toEqual(['cinematic']); expect(missingMoods({ ...story, music: false }, P, lib)).toEqual([]);
  const r = await getMusic(story, P, lib, { f: async () => { throw new Error('offline'); } }); expect(r.got).toEqual([]); expect(r.failed).toMatch(/no music for "cinematic": incompetech.com cannot be reached \(offline\)/);
});
