import { test, expect } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { blenderProgress, blenderRuns, noteRun, progressText, readRun, videoRuns } from './lib/runs.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'runs-'));
test('Blender progress: percent and time left from the finished frames, a stopped render is shown as stopped', () => {
  const d = tmp(), mp4 = path.join(d, 'a.mp4'), fr = `${mp4}.frames`; fs.mkdirSync(fr);
  fs.writeFileSync(path.join(fr, 'plan.json'), '{"total":40}');
  for (let i = 0; i < 10; i++) { const f = path.join(fr, `f${String(i + 1).padStart(4, '0')}.png`); fs.writeFileSync(f, 'x'); fs.utimesSync(f, 1000 + i * 4, 1000 + i * 4); }
  const p = blenderProgress(mp4); expect(p.percent).toBe(25); expect(p.left).toBeCloseTo(120, 0); expect(progressText(p)).toBe('10 of 40 frames, 25%, about 2 min left');
  fs.writeFileSync(`${mp4}.lock`, '999999999'); expect(blenderRuns(d)).toMatchObject([{ running: false, done: 10 }]);
  fs.writeFileSync(`${mp4}.lock`, String(process.pid)); expect(blenderRuns(d)[0].running).toBe(true);
  fs.writeFileSync(mp4, 'done'); expect(blenderRuns(d)).toEqual([]); expect(blenderProgress(mp4).percent).toBe(100); expect(blenderProgress(path.join(d, 'none.mp4'))).toBe(null);
});
test('a video that is being made is not started twice in the same folder', () => {
  const dir = tmp(), out = path.join(dir, 'out'), env = { ...process.env, VENOXAL_RUNS_DIR: path.join(dir, 'runs') }; process.env.VENOXAL_RUNS_DIR = env.VENOXAL_RUNS_DIR;
  fs.writeFileSync(path.join(dir, 's.json'), '{"scenes":[]}'); noteRun(out, { pid: process.pid, step: 'render', percent: 40, title: 'T' });
  expect(readRun(out).running).toBe(true); expect(videoRuns()[0]).toMatchObject({ title: 'T', running: true });
  const r = spawnSync('node', ['scripts/make.mjs', path.join(dir, 's.json'), out], { encoding: 'utf8', env }); expect(r.status).toBe(3); expect(r.stderr).toContain('render, 40%');
  noteRun(out, { pid: 999999999, step: 'render' }); expect(readRun(out).running).toBe(false);
  delete process.env.VENOXAL_RUNS_DIR;
});
