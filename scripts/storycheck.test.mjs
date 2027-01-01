import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { storyCheckWarnings, storyProblems } from './lib/storycheck.mjs';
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
test('fix C5: credits written on a scene or on the story are printed with the rest, and their library ids are checked', async () => {
  const { Library } = await import('./lib/library.mjs'), { jobCredits, creditProblems } = await import('./lib/credits.mjs'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-')), f = path.join(dir, 's.json');
  fs.writeFileSync(f, JSON.stringify({ title: 't', sfx: false, credits: ['Voice by A'], scenes: [{ duration: 1, visual: { type: 'title', text: 'x' }, credits: ['Contains Copernicus data 2025', 'Voice by A'], creditIds: ['song'] }, { use: 'background', background: 'waves', duration: 1, say: '', creditIds: ['bad'] }] }));
  const r = spawnSync('node', ['scripts/story.mjs', f, `${f}.job.json`], { cwd: root, encoding: 'utf8' }); expect(r.stderr).toBe(''); const job = JSON.parse(fs.readFileSync(`${f}.job.json`, 'utf8'));
  const lib = new Library(path.join(dir, 'lib')); fs.mkdirSync(path.join(dir, 'lib'), { recursive: true }); for (const x of ['a', 'b']) fs.writeFileSync(path.join(dir, 'lib', `${x}.mp3`), 'x'); lib.add({ id: 'song', type: 'audio', title: 'Song', file: 'a.mp3', license: 'CC BY 4.0', source: 's', creator: 'B', tags: ['music'] }); lib.add({ id: 'bad', force: true, type: 'audio', title: 'Bad', file: 'b.mp3', license: 'unknown', source: 's', creator: '?', tags: [] });
  const { lines } = jobCredits(job, lib); expect(lines.filter((l) => l === 'Voice by A').length).toBe(1); expect(lines).toContain('Contains Copernicus data 2025'); expect(lines.some((l) => /Song.*B/.test(l))).toBe(true); expect(creditProblems(job, lib).join()).toMatch(/bad: licence "unknown"/);
  expect(storyProblems({ credits: 'x', scenes: [] })[0]).toMatch(/Story: "credits" is a list of lines/);
}, 30000);
test('"until" takes a spoken word, a ready-made map takes "overlays", and "pins" without a file does not crash', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'un-')), 's.json'), scene = (x) => ({ use: 'map.route', from: 'Mumbai', to: 'Dubai', vehicle: 'ship', duration: 6, say: 'Denmark sends a ship from here today and then Denmark waits for the ship again.', ...x });
  fs.writeFileSync(f, JSON.stringify({ title: 't', sfx: false, music: false, scenes: [{ use: 'background', background: 'waves', duration: 3, say: 'Denmark waits here.' }, scene({ until: { word: 'again' }, countries: [{ name: 'Denmark', t: 1, until: { word: 'waits' } }], pins: [{ at: 'Muscat', t: { word: 'ship' }, until: { word: 'ship' } }], overlays: [{ type: 'year', text: '1912', t: 0.5, dur: 2 }] }), { use: 'background', background: 'waves', duration: 1, say: 'End.' }] }));
  const r = spawnSync('node', ['scripts/story.mjs', f, `${f}.job.json`], { cwd: root, encoding: 'utf8' }); expect(r.stderr).toBe(''); expect(r.status).toBe(0);
  const specs = []; JSON.stringify(JSON.parse(fs.readFileSync(`${f}.job.json`, 'utf8')), (k, v) => { if (v?.scene === 'map') specs.push(v); return v; }); const m = specs[0], pin = m.pins.find((p) => p.at === 'Muscat'), flag = m.highlights.find((h) => h.place === 'Denmark');
  expect(typeof m.routes[0].until).toBe('number'); expect(m.routes[0].until).toBeGreaterThan(4); expect(flag.until).toBeGreaterThan(flag.t); expect(flag.until).toBeLessThan(6); expect(pin.until).toBeGreaterThan(pin.t); expect(pin.until).toBeLessThan(m.routes[0].until);
}, 30000);

test('PART 1 storyCheckWarnings catches all 5 issues in one line per scene without modifying story text', () => {
  const story = {
    title: 'What if oceans drained?',
    scenes: [
      { use: 'map.country', place: 'India', duration: 3, opens: undefined, say: 'Here is a long opening sentence without any strange question early on.' },
      { use: 'map.place', place: 'Delhi', duration: 6, closes: 'q1', say: 'The answer is simple and people in New Delhi built 400 roads in 1995.' },
      { use: 'map.country', place: 'Japan', duration: 3, opens: undefined, say: 'Cars cross every ocean bridge today and trains run under the sea.' },
      { use: 'map.country', place: 'Norway', duration: 3, say: 'Finally we see what it would take.' },
    ],
  };
  story.scenes[0].opens = 'q1';
  const before = JSON.stringify(story);
  const w1 = storyCheckWarnings({ ...story, scenes: [{ ...story.scenes[0], opens: undefined }, ...story.scenes.slice(1)] });
  expect(w1.some((x) => /^Scene 1: the first 2 seconds do not show the strange question$/.test(x))).toBe(true);
  const wAll = storyCheckWarnings(story);
  expect(wAll.some((x) => /^Scene 2: the answer comes before the last 20%/.test(x))).toBe(true);
  expect(wAll.some((x) => /^Scene 2: more than 4 seconds/.test(x))).toBe(true);
  expect(wAll.some((x) => /^Scene 2: number, date or name .* has no source/.test(x))).toBe(true);
  expect(wAll.some((x) => /^Scene 3: a "what if" idea is told as if it were real$/.test(x))).toBe(true);
  expect(JSON.stringify(story)).toBe(before);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vidchk-'));
  fs.writeFileSync(path.join(dir, 'story.json'), JSON.stringify({ ...story, music: false, sfx: false, scenes: [{ ...story.scenes[0], opens: undefined }, ...story.scenes.slice(1)] }));
  const cli = spawnSync('node', ['scripts/video.mjs', dir, '--plan', '--offline'], { cwd: root, encoding: 'utf8' });
  expect(cli.status).toBe(0);
  expect(cli.stdout).toContain('Scene 1: the first 2 seconds do not show the strange question');
  expect(cli.stdout).toContain('Scene 2: number, date or name');
});

test('PART 1 storyCheckWarnings gives 0 warnings for a well-structured, sourced story', () => {
  const clean = {
    title: 'What if oceans drained?',
    sources: ['GEBCO 2024, https://gebco.net'],
    scenes: [
      { use: 'map.country', place: 'India', duration: 3, opens: 'drain', say: 'What if Earth lost every ocean tomorrow?' },
      { use: 'map.place', place: 'Mumbai', duration: 3.5, say: 'Massive ships would sit stranded on 4,000 meters of dry seabed.' },
      { use: 'map.country', place: 'Japan', duration: 3.5, say: 'Trade routes could collapse while giant trenches would expose mountains.' },
      { use: 'end.question', text: 'Drain Earth?', duration: 2.5, closes: 'drain', say: 'That is why Earth would turn frozen within decades.' },
    ],
  };
  expect(storyCheckWarnings(clean)).toEqual([]);
});

