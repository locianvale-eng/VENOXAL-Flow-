// "earth": "fine" (the sharper Earth and the stars) is written into the scenes of stories that ask for it, and into no other.
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { jobCredits } from './lib/credits.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'earth-')), root = path.resolve(import.meta.dirname, '..');
const make = (name, more) => { const f = path.join(dir, `${name}.json`), out = path.join(dir, `${name}.job.json`); fs.writeFileSync(f, JSON.stringify({ music: false, sfx: false, captions: false, ...more, scenes: [{ use: 'map.globe', duration: 2 }, { use: 'map.flight', duration: 3, keys: [{ place: 'India', width: 13e6 }, { place: 'India', width: 3e6 }] }] })); const r = spawnSync('node', ['scripts/story.mjs', f, out, '--draft'], { cwd: root, encoding: 'utf8' }); return { r, job: r.status === 0 ? JSON.parse(fs.readFileSync(out, 'utf8')) : null }; };
const credit = (job) => jobCredits(job, { get: () => null, items: [] }).lines.some((l) => l.startsWith('Milky Way'));

test('new stories: every map has it, also as the scene the next one melts out of', () => {
  const { job } = make('fine', { earth: 'fine' }), [a, b] = Object.values(job.assets).map((x) => x.spec);
  expect([a.earth, b.earth, b.after.spec.earth]).toEqual(['fine', 'fine', 'fine']); expect(credit(job)).toBe(true);
}, 30000);
test('old stories: no trace of it, so they keep their look', () => {
  const { job } = make('old', {}); expect(JSON.stringify(job)).not.toContain('"earth"'); expect(credit(job)).toBe(false);
}, 30000);
test('a wrong word is named', () => { const { r } = make('bad', { earth: 'best' }); expect(r.status).not.toBe(0); expect(r.stderr).toContain('"earth" is "fine" or "plain"'); }, 30000);
