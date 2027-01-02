import { test, expect } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { awesomeEntries, blenderHelp, colourGlb, fetchRepo, fetchSteps, repoDir, skillList, TESTS, workspace } from './lib/repos.mjs';
import { bringNamed } from './lib/bring.mjs';
import { Library, personFile, personWord, resolveCast } from './lib/library.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'repos-'));
const write = (dir, file, text) => { const f = path.join(dir, file); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };

test('nine repositories, each with a role and a test of its own', () => {
  const list = workspace();
  expect(Object.keys(list).length).toBe(9);
  expect(Object.keys(TESTS).sort()).toEqual(Object.keys(list).sort());
  for (const r of Object.values(list)) expect(r.role.length).toBeGreaterThan(10);
});

test('a repository is found next to the app, also in lower case, and only with its main file', () => {
  const dir = tmp(), root = path.join(dir, 'VENOXAL-Flow-');
  fs.mkdirSync(path.join(dir, 'venoxal-story-vault'), { recursive: true });
  expect(repoDir('vault', { root, env: {} })).toBe(null);
  write(dir, 'venoxal-story-vault/ideas.json', '{}');
  expect(repoDir('vault', { root, env: {} })).toBe(path.join(dir, 'venoxal-story-vault'));
  expect(repoDir('vault', { root: '/nowhere/app', env: { VENOXAL_REPOS: dir } })).toBe(path.join(dir, 'venoxal-story-vault'));
  expect(() => repoDir('nothing')).toThrow(/no repository/);
  fs.rmSync(dir, { recursive: true });
});

test('a folder on another branch is left alone: the copy of the app itself counts', async () => {
  const dir = tmp(), root = path.join(dir, 'work/VENOXAL-Flow-'), env = { HOME: path.join(dir, 'home') };
  write(dir, 'work/blender/README.md', 'the branch main, without the tools');
  expect(repoDir('blender', { root, env })).toBe(null);
  write(dir, 'home/.venoxal/repos/blender/tools/claude/blender_gen.py', '');
  expect(repoDir('blender', { root, env })).toBe(path.join(dir, 'home/.venoxal/repos/blender'));
  expect((await fetchRepo('blender', { root, env })).fetched).toBe(false);
  await expect(fetchRepo('blender', { root, env: { VENOXAL_REPOS: path.join(dir, 'work') } })).rejects.toThrow(/without tools\/claude/);
  fs.rmSync(dir, { recursive: true });
});

test('only the library files that a story names are copied', () => {
  const dir = tmp(), libDir = path.join(dir, 'app/library'), env = { VENOXAL_3D_LIBRARY: path.join(dir, 'lib') }, item = (n, file) => ({ id: `v3d-${n}`, type: 'model3d', file }), said = [];
  write(dir, 'app/library/index.json', JSON.stringify({ items: ['a', 'b', 'c'].map((n) => item(n, `media/model3d/${n}.glb`)) }));
  write(dir, 'lib/assets/index.json', JSON.stringify({ items: ['a', 'b', 'c'].map((n) => item(n, `models/${n}.glb`)) }));
  for (const n of ['a', 'b', 'c']) write(dir, `lib/assets/models/${n}.glb`, n);
  const story = { scenes: [{ use: 'shot.plane', model: 'v3d-a' }, { visual: { spec: { objects: [{ file: 'library/media/model3d/b.glb' }] } } }] }, o = { libDir, env, say: (t) => said.push(t) };
  expect(bringNamed(story, o)).toEqual(['v3d-a', 'v3d-b']);
  expect(fs.readdirSync(path.join(libDir, 'media/model3d')).sort()).toEqual(['a.glb', 'b.glb']);
  expect(bringNamed(story, o)).toEqual([]);
  expect(bringNamed({ model: 'v3d-c' }, { ...o, env: { VENOXAL_3D_LIBRARY: path.join(dir, 'none'), HOME: dir } }).length).toBeLessThan(2);
  fs.rmSync(dir, { recursive: true });
});

test('of Blender only the tools are fetched, never its source', () => {
  const { blender, sdf } = workspace(), steps = fetchSteps(blender, '/x/blender');
  expect(steps[0]).toContain('--no-checkout');
  expect(steps[1].join(' ')).toMatch(/sparse-checkout set .*tools\/claude/);
  expect(steps.flat().join(' ')).not.toMatch(/\/source/);
  expect(fetchSteps(sdf, '/x/sdf').length).toBe(1);
});

test('help finds skills by name first, and entries of the list also in groups', () => {
  const dir = tmp();
  write(dir, 's/.claude/skills/lighting/SKILL.md', '---\nname: lighting\ndescription: Lamps and mood\n  triggers: HDRI, fog\n---\n');
  write(dir, 's/.claude/skills/biome/SKILL.md', '---\nname: biome\ndescription: Places with good lighting\n---\n');
  write(dir, 'a/data/sections/add-ons/x.yaml', "id: x\ntitle: X\nentries:\n- id: one\n  title: 'Light Studio'\n  url: https://a.b\n  description: Lamps.\n- id: group\n  group: Group\n  entries:\n  - id: two\n    title: Water\n    url: https://c.d\n");
  const awesome = awesomeEntries(path.join(dir, 'a')), skills = skillList(path.join(dir, 's'));
  expect(awesome.map((e) => e.title)).toEqual(['Light Studio', 'Water']);
  const r = blenderHelp('lighting', { skills, awesome });
  expect(r.skills.map((s) => s.name)).toEqual(['lighting', 'biome']);
  expect(blenderHelp('water', { skills, awesome }).tools[0].url).toBe('https://c.d');
  fs.rmSync(dir, { recursive: true });
});

test('a GLB without colour gets one, the shape stays the same', () => {
  const json = Buffer.from(JSON.stringify({ asset: { version: '2.0' }, meshes: [{ primitives: [{ attributes: {} }] }] }).padEnd(100)), bin = Buffer.from('BINARY..');
  const head = Buffer.alloc(20);
  head.write('glTF', 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(20 + json.length + bin.length, 8); head.writeUInt32LE(json.length, 12); head.write('JSON', 16);
  const out = colourGlb(Buffer.concat([head, json, bin]), '#ffffff'), size = out.readUInt32LE(12), j = JSON.parse(out.toString('utf8', 20, 20 + size));
  expect(out.readUInt32LE(8)).toBe(out.length);
  expect(size % 4).toBe(0);
  expect(out.subarray(20 + size).toString()).toBe('BINARY..');
  expect(j.materials[0].pbrMetallicRoughness.baseColorFactor).toEqual([1, 1, 1, 1]);
  expect(j.meshes[0].primitives[0].material).toBe(0);
});

test('the good man is read from the 3D library, and without that library the built-in body stays', () => {
  const dir = tmp(), dirs = [path.join(dir, 'lib')];
  const cast = (word, d) => { const c = { word }; resolveCast({ objects: [{ kind: 'shot', cast: [c] }] }, new Library(path.join(dir, 'empty')), '/app', d); return c; };
  write(dir, 'lib/assets/models/person-man.glb', 'x');
  const man = path.join(dir, 'lib/assets/models/person-man.glb');
  for (const w of ['man', 'farmer', 'a walking person', 'worker']) expect(personFile(w, dirs)).toBe(man);
  for (const w of ['woman', 'old man', 'boy', 'soldier', 'camel', undefined]) expect(personFile(w, dirs)).toBe(null);
  const all = { girl: 'girl', 'a little boy': 'boy', child: 'boy', 'old woman': 'oldwoman', grandfather: 'oldman', 'old man': 'oldman', woman: 'woman', worker: 'worker', scientist: 'scientist', pilot: 'pilot', 'scuba diver': 'diver', soldier: 'soldier', astronaut: 'astronaut', 'old farmer': 'man',
    'young man': 'youngman', 'a young woman': 'youngwoman', 'young indian man': 'youngindianman', 'Indian woman': 'youngindianwoman', 'old indian man': 'oldman', 'old indian woman': 'oldwoman', 'young girl': 'girl', 'indian soldier': 'soldier', 'indian farmer': 'man',
    businessman: 'businessman', 'tourist with backpack': 'tourist', 'police officer': 'police', policeman: 'police', police: 'police', fisherman: 'fisherman', 'old fisherman': 'fisherman', 'fisherman in a boat': 'fisherman', 'police woman': 'woman' };
  write(dir, 'old/assets/models/person-man.glb', 'x'); write(dir, 'old/assets/models/person-woman.glb', 'x');
  for (const [w, n] of [['young man', 'man'], ['young indian woman', 'woman']]) expect(path.basename(personFile(w, [path.join(dir, 'old')]))).toBe(`person-${n}.glb`);      // an older library: as before
  for (const n of Object.values(all)) write(dir, `lib/assets/models/person-${n}.glb`, 'x');
  for (const [w, n] of Object.entries(all)) expect(path.basename(personFile(w, dirs))).toBe(`person-${n}.glb`);
  for (const w of ['camel', 'police car', 'tourist bus', "fisherman's hut", 'fishing boat', 'police station']) expect(personFile(w, dirs)).toBe(null);
  expect(personWord('police officer', dirs)).toMatchObject({ name: 'police officer', tall: 1.84 });
  expect(personWord('young indian man', dirs)).toMatchObject({ name: 'young indian man', tall: 1.76 });
  expect(personWord('old man', dirs).name).toBe('old man');
  expect(cast('farmer', dirs)).toMatchObject({ file: man, front: '+z', up: '+y' });
  for (const w of ['farmer', 'man', 'woman']) expect(cast(w, []).file).toBe('/app/public/assets/vehicles/walk.glb');
  fs.rmSync(dir, { recursive: true });
});
