import { test, expect } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { awesomeEntries, blenderHelp, colourGlb, fetchSteps, repoDir, skillList, TESTS, workspace } from './lib/repos.mjs';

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
