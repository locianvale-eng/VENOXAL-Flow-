import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { storyProblems } from './lib/storycheck.mjs';
const root = path.resolve(import.meta.dirname, '..');

test('fix C2: "src" works like "file"; a wrong field names the scene and the right field', () => {
  const s = { scenes: [{ duration: 1, visual: { type: 'video', src: 'a.mp4' } }] }; expect(storyProblems(s, { exists: () => true })).toEqual([]); expect(s.scenes[0].visual).toEqual({ type: 'video', file: 'a.mp4' });
  const bad = storyProblems({ scenes: [{ narration: 'x', visual: { type: 'title', text: 'a' } }, { duration: 1, template: 'intro' }, { duration: 1, visual: { type: 'video', path: 'a.mp4' } }, { duration: 1, visual: { type: 'vidoe', file: 'a.mp4' } }, { duraton: 2, visual: { type: 'image', library: 'x' } }] });
  expect(bad.some((m) => /^Scene 2: .*"template".*"use"/.test(m))).toBe(true); expect(bad.some((m) => /^Scene 3: .*"path".*right name is "file"/.test(m))).toBe(true); expect(bad.some((m) => /^Scene 4: .*"vidoe".*"video"/.test(m))).toBe(true); expect(bad.some((m) => /^Scene 5: .*"duraton".*"duration"/.test(m))).toBe(true); expect(bad.some((m) => /^Scene 1/.test(m))).toBe(false);
});
test('all example stories pass the check', () => {
  for (const f of fs.readdirSync(path.join(root, 'examples')).filter((x) => /^story.*json$/.test(x))) expect([f, storyProblems(JSON.parse(fs.readFileSync(path.join(root, 'examples', f), 'utf8')), { exists: () => true })]).toEqual([f, []]);
});
test('story.mjs prints that message instead of crashing', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sc-')), 's.json'); fs.writeFileSync(f, JSON.stringify({ title: 't', scenes: [{ duration: 1, visual: { type: 'video', template: 'x' } }] }));
  const r = spawnSync('node', ['scripts/story.mjs', f, `${f}.job.json`], { cwd: root, encoding: 'utf8' }); expect(r.status).toBe(1); expect(r.stderr).toContain('Scene 1: visual "video" does not know "template"'); expect(r.stderr).not.toContain('paths[0]');
});
