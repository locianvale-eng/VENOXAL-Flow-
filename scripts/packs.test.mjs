import { test, expect } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Library } from './lib/library.mjs';
import { exportPacks, needPacks, readManifest, storyWants } from './lib/packs.mjs';
import { importZip } from './lib/importZip.mjs';
import * as P from '../src/engine/scenes/presets.ts';

const empty = () => new Library(fs.mkdtempSync(path.join(os.tmpdir(), 'lib-')));
const manifest = readManifest({ files: [
  { name: 'venoxal_keys.txt', drive_id: 'secret', folder: 'keys' }, { name: 'venoxal_keys.zip', drive_id: 'secret', folder: 'misc' },
  { name: 'sfx_a.part01of02.zip', drive_id: 'a1', folder: 'sfx', contents: { 'licenses.json': 1, explosion: 3 } }, { name: 'sfx_a.part02of02.zip', drive_id: 'a2', folder: 'sfx', contents: { helicopter: 3, lion_roar: 2 } },
  { name: 'music_x.part01of02.zip', drive_id: 'm1', folder: 'music', contents: ['calm/Rain.opus'] }, { name: 'music_x.part02of02.zip', drive_id: 'm2', folder: 'music', contents: ['action_intense/Fight.opus'] }, { name: 'music_x_licenses.json', drive_id: 'ml', folder: 'music' },
  { name: 'props.zip', drive_id: 'p', folder: 'props3d', contents: ['old_helicopter_ab12cd.glb', 'licenses.json'] },
] });
const story = { music: 'action', scenes: [{ use: 'shot.explosion', say: 'Boom.' }, { use: 'shot.helicopter', say: 'It flies.' }] };

test('need: exactly the packs of this story, each once, with the licence list of the music, never the keys', () => {
  expect(JSON.stringify(manifest)).not.toContain('secret');
  const r = needPacks(storyWants(story, P), manifest, empty()), ids = r.packs.map((p) => p.drive_id).sort();
  expect(ids).toEqual(['a1', 'a2', 'm2', 'ml', 'p']);
  expect(r.packs.find((p) => p.drive_id === 'm2').for).toEqual(['music action']);
  expect(r.packs.find((p) => p.drive_id === 'p').optional).toBe(true);   // there is a built-in helicopter
});
test('need: a recipe and a wrong scene', () => {
  expect(storyWants({ recipe: 'country', data: { country: 'Japan', intro: 'Islands.' } }, P).length).toBeGreaterThan(2);
  expect(() => storyWants({ scenes: [{ use: 'map.nothing' }] }, P)).toThrow();
});
test('export writes small complete packs, import reads them back, and then nothing is needed', async () => {
  const lib = empty(), src = fs.mkdtempSync(path.join(os.tmpdir(), 'src-')), out = path.join(src, 'packs');
  for (let i = 0; i < 5; i++) { const f = path.join(lib.root, `media/image/p${i}.png`); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, crypto.getRandomValues(new Uint8Array(40000))); lib.add({ id: `p${i}`, type: 'image', title: `Picture ${i}`, file: `media/image/p${i}.png`, license: i ? 'CC0' : 'CC BY 4.0', creator: 'Ann', source: 'test', attribution: 'Picture by Ann', tags: ['desert'] }); }
  const zips = exportPacks(lib, lib.items, out, { name: 'mine', max: 100000 });
  expect(zips.length).toBe(3); for (const z of zips) expect(z.bytes).toBeLessThanOrEqual(100000);
  const other = empty(), r = await importZip(other, out);
  expect(r.skipped).toEqual([]); expect(other.items.length).toBe(5);
  const p0 = other.items.find((i) => i.title === 'Picture 0'); expect(p0.license).toMatch(/BY/); expect(p0.attribution).toContain('Ann');
  expect(needPacks([{ kind: 'item', what: p0.id, words: [p0.id] }], manifest, other).packs).toEqual([]);
});
