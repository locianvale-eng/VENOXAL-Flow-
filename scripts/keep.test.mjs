import { test, expect } from 'bun:test';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { bringNamed } from './lib/bring.mjs';
import { blueprintOf, keepItem, keepScene, keepStory, keptItems, keptScenes, restore, slug } from './lib/kept.mjs';
import { Library } from './lib/library.mjs';
import { fillOwnScenes } from './lib/ownscenes.mjs';

const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), n));
function both() {
  const dir = tmp('3d-'), lib = new Library(tmp('lib-')); fs.mkdirSync(path.join(dir, 'assets')); fs.writeFileSync(path.join(dir, 'assets/index.json'), JSON.stringify({ items: [{ id: 'v3d-a320', file: 'models/a.glb' }] }));
  const add = (id, more = {}) => lib.add({ id, type: 'model3d', title: id, file: `media/${id}.glb`, license: 'cc0', source: 't', byName: true, pose: { front: '+z', lengthM: 13 }, tags: ['find:big heli'], ...more }, Buffer.from(more.size ? 'x'.repeat(more.size) : id)); return { dir, lib, add };
}
test('a model is kept with size, direction and credit, and comes back on a computer that never had it', () => {
  const { dir, lib, add } = both(); add('got-heli', { license: 'by', attribution: '"Heli" by Ann' }); expect(keepItem(lib, 'got-heli', dir)).toBe('kept'); expect(keepItem(lib, 'got-heli', dir)).toBe('same');
  const [k] = keptItems(dir); expect(k.file).toBe('models/got-heli.glb'); expect(k.tags).toEqual([]); expect(JSON.parse(fs.readFileSync(path.join(dir, 'assets/index.json'), 'utf8')).items.length).toBe(1);
  const other = new Library(tmp('lib-')), r = restore(other, k); expect(r).toMatchObject({ id: 'got-heli', attribution: '"Heli" by Ann', byName: true, pose: { lengthM: 13 } }); expect(other.verify()).toEqual([]); expect(other.model('heli')).toBe(undefined); expect(keepItem(new Library(tmp('lib-')), 'got-heli', dir)).toBe('same');
});
test('what may not be kept says why', () => {
  const { dir, lib, add } = both(); add('a', { license: 'by-sa' }); add('b', { size: 5.1e6 }); add('c', { type: 'image' }); add('d', { license: 'by' }); lib.items.push({ id: 'e', starter: true });
  expect(() => keepItem(lib, 'a', dir)).toThrow(/only CC0/); expect(() => keepItem(lib, 'b', dir)).toThrow(/5.1 MB/); expect(() => keepItem(lib, 'c', dir)).toThrow(/is an image/); expect(() => keepItem(lib, 'd', dir)).toThrow(/author/); expect(() => keepItem(lib, 'e', dir)).toThrow(/with the app/); expect(() => keepItem(lib, 'f', dir)).toThrow(/there is no/); expect(() => keepItem(lib, 'a', null)).toThrow(/npm run repos/); expect(keepItem({ get: () => ({ id: 'v3d-a320' }) }, 'v3d-a320', dir)).toBe('same'); expect(fs.existsSync(path.join(dir, 'assets/kept'))).toBe(false);
});
test('a story becomes a blueprint: no voice, no paths, found things by their id', () => {
  const { lib, add } = both(); add('got-heli'); const st = { title: 'Big Bridge? #shorts', voice: '/home/me/voice.wav', seed: 3, scenes: [{ use: 'shot.helicopter', model: 'find:Big Heli', say: 'Hi/there you.' }, { use: 'my.coins' }, { visual: { type: 'image', file: '/home/me/pic one.png' } }, { use: 'clip', url: 'https://x.y/a.mp4', model: 'find:unknown' }] }, b = blueprintOf(st, lib);
  expect(b.needs).toEqual(['got-heli']); expect(b.scenes).toEqual(['my.coins']); expect(b.lost).toEqual(['voice.wav', 'pic one.png']); expect(JSON.stringify(b.story)).not.toContain('/home'); expect(b.story.voice).toBe(undefined); expect(b.story.scenes[0]).toEqual({ use: 'shot.helicopter', model: 'got-heli', say: 'Hi/there you.' }); expect(b.story.scenes[3]).toEqual(st.scenes[3]); expect(st.voice).toBe('/home/me/voice.wav'); expect(slug(st.title)).toBe('big-bridge');
});
test('the vault gets the story and one line, the other lines stay as they are', () => {
  const v = tmp('vault-'), text = '{\n  "version": 1,\n  "ideas": [\n    {\n      "id": "a", "title": "A", "science": ["x", "y"]\n    }\n  ]\n}\n'; fs.writeFileSync(path.join(v, 'ideas.json'), text); const bp = { title: 'Big Bridge?', scenes: [{ say: 'What if?' }] };
  expect(keepStory(bp, v)).toEqual({ id: 'big-bridge', state: 'kept' }); const now = fs.readFileSync(path.join(v, 'ideas.json'), 'utf8'); expect(now.startsWith(text.slice(0, 90))).toBe(true); expect(JSON.parse(now).ideas[1]).toEqual({ id: 'big-bridge', title: 'Big Bridge?', hook: 'What if?', blueprint: 'blueprints/big-bridge.json' });
  expect(keepStory(bp, v).state).toBe('same'); expect(() => keepStory({ ...bp, look: 'x' }, v)).toThrow(/already/); expect(keepStory({ ...bp, look: 'x' }, v, { replace: true }).state).toBe('kept'); expect(keepStory(bp, v, { id: 'a' }).state).toBe('kept'); expect(JSON.parse(fs.readFileSync(path.join(v, 'ideas.json'), 'utf8')).ideas.map((i) => i.blueprint)).toEqual(['blueprints/a.json', 'blueprints/big-bridge.json']);
});
test('a kept scene can be used by name, its own drawing code comes from the 3D library', () => {
  const { dir } = both(), code = path.join(tmp('py-'), 'x.py'); fs.writeFileSync(code, 'class Scene: pass'); keepScene('falling-coins', { what: 'coins', fields: { value: 5 }, scene: { visual: { type: 'blender', spec: { film: 'own', script: 'falling_coins', value: '{value}' } } } }, code, dir);
  const st = { scenes: [{ use: 'my.falling-coins', value: 9, say: 'Hi.' }] }; expect(fillOwnScenes(st, keptScenes(dir))).toEqual([]); expect(st.scenes[0].visual.spec).toMatchObject({ value: 9, file: path.join(dir, 'assets/kept/scenes/falling_coins.py') }); expect(st.scenes[0].narration).toBe('Hi.');
});
test('a kept file that is in the list of the app but not on this computer is copied', () => { const { dir, lib, add } = both(); add('got-heli'); keepItem(lib, 'got-heli', dir); fs.rmSync(path.join(lib.root, 'media/got-heli.glb')); expect(bringNamed({ scenes: [{ model: 'got-heli' }] }, { libDir: lib.root, env: { VENOXAL_3D_LIBRARY: dir }, say: () => {} })).toEqual(['got-heli']); expect(lib.verify()).toEqual([]); });
