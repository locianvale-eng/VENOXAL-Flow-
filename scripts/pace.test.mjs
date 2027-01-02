import { expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { joinFrames } from './blender.mjs';
import { takeTurn } from './lib/blenderjobs.mjs';
import { expected, framesOf, kindOf, learn, sceneSeconds } from './lib/pace.mjs';
import { patience, why } from './lib/stall.mjs';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pace-')), shot = (model) => ({ objects: [{ kind: 'shot', model }] }), o = { seconds: 10, fps: 30, res: '576x1024', samples: 8 };
test('the time of a full render is said before it starts, with what would be quicker', () => {
  const d = tmp(), assets = {}; ['walk', 'trucks', 'person'].forEach((m, i) => { const spec = path.join(d, `${i}.json`); fs.writeFileSync(spec, JSON.stringify(shot(m))); assets[`scene${i + 1}`] = { blender: { final: path.join(d, `${i}.mp4`), spec, opts: { ...o, seconds: 20 } } }; });
  const job = { project: { duration: 60, fps: 30 }, assets }, e = expected(job, { cores: 2, learned: {} }); expect(e.seconds).toBeGreaterThan(90 * 60); expect(e.text).toMatch(/^expected time: about \d+ min on 2 cores \(3 Blender scenes \d+ min: scene \d/); expect(e.quicker).toMatch(/scene 1, 3 with "use": "shot.cutout"/);
  expect(expected(job, { cores: 16, learned: {} }).quicker).toBe(''); fs.writeFileSync(path.join(d, '0.mp4'), 'x'); expect(expected(job, { cores: 2, learned: {} }).scenes).toHaveLength(2);      // finished scenes cost nothing
  expect(framesOf({ interpolate: false, objects: [] }, o, {})).toBe(300); expect(framesOf(shot('walk'), o, {})).toBeLessThan(200); expect(kindOf({ objects: [{ kind: 'shot', model: 'helicopter', place: 'mountain' }] })).toBe('mountain');
  expect(sceneSeconds(shot('walk'), o, { cores: 2, done: 150, learned: {} })).toBeLessThan(sceneSeconds(shot('walk'), o, { cores: 2, learned: {} }) / 4);
});
test('a finished render teaches the pace of this computer', () => {
  process.env.VENOXAL_RUNS_DIR = tmp(); const before = sceneSeconds(shot('trucks'), o, { cores: 4 }); learn(shot('trucks'), o, [20, 20, 21], 4); const after = sceneSeconds(shot('trucks'), o, { cores: 4 }); expect(after).toBeGreaterThan(before * 2); expect(after).toBeCloseTo(25 + framesOf(shot('trucks'), o) * 20, -1); delete process.env.VENOXAL_RUNS_DIR;
});
test('no new picture: stopped, with the reason, and the finished ones stay', () => {
  const d = tmp(), py = path.join(d, 'py'); fs.writeFileSync(py, '#!/bin/sh\necho "FRAME 1/4 0.10s"\nexec sleep 30\n', { mode: 0o755 });
  const run = (env) => spawnSync(process.execPath.includes('bun') ? 'node' : process.execPath, ['scripts/lib/blenderwatch.mjs', '4', path.join(d, 'plan.json'), py], { encoding: 'utf8', env: { ...process.env, ...env }, timeout: 20000 }), t0 = Date.now(), r = run({ VENOXAL_STALL: '3' });
  expect(r.status).toBe(75); expect(r.stdout).toMatch(/^STUCK: no new picture for \d+ s after 1 of 4: /m); expect(r.stdout).toMatch(/waiting and computes nothing|no memory left|disk is full/); expect(Date.now() - t0).toBeLessThan(12000);
  fs.writeFileSync(py, '#!/bin/sh\necho "FRAME 1/4 0.10s"\nkill -9 $$\n'); expect(run({}).stdout).toMatch(/STUCK: Blender was stopped from outside \(SIGKILL\)/);
  fs.writeFileSync(py, '#!/bin/sh\necho "FRAME 1/1 0.10s"\n'); expect(run({}).status).toBe(0);
}, 40000);
test('slow pictures are not taken for a stuck render', () => {
  expect(patience([5, 5, 6])).toBe(180); expect(patience([100, 110, 120])).toBe(440); expect(patience([], true)).toBe(600); expect(patience([], false)).toBe(180);
  expect(why({ state: 'T' })).toMatch(/paused/); expect(why({ busy: 0, mem: 9e9, total: 16e9 })).toMatch(/waiting/); expect(why({ busy: 3, mem: 9e9, total: 16e9 })).toMatch(/too long/); expect(why({ busy: 0, mem: 1e8, total: 16e9 })).toMatch(/memory/); expect(why({ disk: 1e6 })).toMatch(/disk/);
});
test('scenes in the background take turns', async () => {
  const d = tmp(); fs.writeFileSync(path.join(d, '.turn0'), '999999999'); const f = await takeTurn(d, { places: 1, pause: 20 }); expect(fs.readFileSync(f, 'utf8')).toBe(String(process.pid));      // the place of a dead one is free
  fs.writeFileSync(f, String(process.ppid)); let got = false; const w = takeTurn(d, { places: 1, pause: 20 }).then(() => { got = true; }); await new Promise((r) => setTimeout(r, 120)); expect(got).toBe(false); fs.rmSync(f); await w; expect(got).toBe(true);
});
test('a fine clip comes out at 1080x1920', () => {
  const d = tmp(); for (let n = 1; n <= 4; n++) spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=s=576x1024', '-frames:v', '1', path.join(d, `f000${n}.png`)]);
  const out = path.join(d, 'o.mp4'); joinFrames(d, out, { fps: 30, total: 4, up: '1080x1920' }); expect(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', out], { encoding: 'utf8' }).stdout.trim()).toBe('1080,1920');
});
