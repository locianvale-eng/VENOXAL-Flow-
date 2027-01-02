import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { searchVault, vaultStory } from './lib/vault.mjs';

const vault = { dir: '/v', ideas: [{ id: 'us-india-ocean-bridge', title: 'What If We Built a Bridge From America to India?', hook: 'x', blueprint: 'blueprints/b.json' }, { id: 'bering-strait-mega-bridge', title: 'Why Nobody Built the 85 km Bridge From Alaska to Russia', hook: 'ice', science: ['Pack ice crushing piers'] }, { id: 'amazon-river-reversed', title: 'Why the Amazon River Used to Flow Backwards', hook: 'y' }] };
test('the vault is searched by plain words', () => {
  expect(searchVault('a bridge from Alaska to Russia', vault)[0].id).toBe('bering-strait-mega-bridge'); expect(searchVault('india bridge', vault)[0].id).toBe('us-india-ocean-bridge'); expect(searchVault('why the', vault)).toEqual([]); expect(searchVault('banana republic', vault)).toEqual([]); expect(searchVault('x', null)).toEqual([]);
  expect(vaultStory('us-india-ocean-bridge', vault).file).toBe(path.join('/v', 'blueprints/b.json')); expect(vaultStory('alaska bridge', vault)).toBe(null); expect(vaultStory('x', null)).toBe(null);
});
test('npm run director: the vault first, then the presets; without the vault it goes on', () => {
  const at = fs.mkdtempSync(path.join(os.tmpdir(), 'vault-')), d = path.join(at, 'Venoxal-story-vault'); fs.mkdirSync(path.join(d, 'blueprints'), { recursive: true }); fs.writeFileSync(path.join(d, 'ideas.json'), JSON.stringify({ ideas: vault.ideas })); fs.writeFileSync(path.join(d, 'blueprints/b.json'), JSON.stringify({ title: 'From the vault', scenes: [] }));
  const run = (repos, ...a) => spawnSync(process.execPath, ['scripts/director.mjs', ...a], { cwd: path.resolve(import.meta.dirname, '..'), env: { ...process.env, VENOXAL_REPOS: repos }, encoding: 'utf8' });
  const all = run(at).stdout; expect(all.indexOf('us-india-ocean-bridge')).toBeLessThan(all.indexOf('ggt-pro')); expect(all).toContain('ggt-pro'); expect(run(at, 'alaska bridge').stdout).toContain('Pack ice'); expect(JSON.parse(run(at, 'scaffold', 'india', 'bridge').stdout).title).toBe('From the vault'); expect(JSON.parse(run(at, 'scaffold', 'ggt-pro').stdout).title).not.toBe('From the vault');
  const none = run(path.join(at, 'no')); expect(none.stdout).toMatch(/not on this computer/); expect(none.stdout).toContain('ggt-pro'); expect(run(at, 'scaffold', 'banana').status).toBe(2);
});
