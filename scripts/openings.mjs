#!/usr/bin/env node
// Three different first four seconds of one story, small and side by side, so that the best one can be chosen by eye:
//   node scripts/openings.mjs story.json out.jpg
// "openings" in the story: { "paradox": {scene}, "scale": {scene}, "impossible": {scene} }; what is missing is made from the first place and line.
// Then "opening": "scale" in the story takes that one in place of the first scene.
import './lib/brief.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { readStory } from './lib/storyfile.mjs';
import { KINDS, openingScene } from './lib/openings.mjs';

const root = path.resolve(import.meta.dirname, '..'), [file, out] = process.argv.slice(2).filter((a) => !a.startsWith('--')); if (!file || !out) { console.error('usage: node scripts/openings.mjs story.json out.jpg'); process.exit(2); }
const story = readStory(file), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openings-')), run = (a) => spawnSync(process.execPath, a, { encoding: 'utf8', cwd: root }), { buildRecipe } = await (await import('tsx/esm/api')).tsImport('../src/engine/scenes/presets.ts', import.meta.url);
try {
  const scenes = story.recipe ? buildRecipe(story.recipe, { ...story.data, ...(story.data?.seed === 'fresh' ? { seed: undefined } : {}) }).scenes : story.scenes, rows = [], TIMES = [0.4, 1.4, 2.5, 3.8]; let bad = 0;
  for (const k of KINDS) {
    const s = openingScene(k, { ...story, scenes }), one = { title: story.title, aspect: story.aspect, theme: story.theme, look: story.look, captions: false, music: false, sfx: false, scenes: [{ ...s, duration: Math.max(4, s.duration ?? 4) }] }, sf = path.join(dir, `${k}.json`), jf = path.join(dir, `${k}.job.json`), png = path.join(dir, `${k}.png`); fs.writeFileSync(sf, JSON.stringify(one));
    let r = run([path.join(root, 'scripts/story.mjs'), sf, jf, '--draft']); if (!r.status) r = run([path.join(root, 'scripts/preview.mjs'), jf, png, '--at', TIMES.join(','), '--cols', '4', '--scale', '0.22']);
    if (r.status) { bad++; console.log(`✖ ${k}: ${(r.stderr || r.stdout).trim().split('\n').slice(0, 2).join(' ')}`); } else { rows.push(png); console.log(`${rows.length}. ${k}: ${s.use}${s.place ? ` ${s.place}` : ''}, "${s.text ?? s.say ?? ''}"`); }
  }
  if (!rows.length) process.exit(1); const w = 1100, r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...rows.flatMap((f) => ['-i', f]), '-filter_complex', `${rows.map((_, i) => `[${i}]scale=${w}:-2,pad=iw:ih+14:0:14:white[r${i}]`).join(';')};${rows.map((_, i) => `[r${i}]`).join('')}${rows.length > 1 ? `vstack=${rows.length}` : 'null'}`, '-q:v', '4', out], { encoding: 'utf8' }); if (r.status) { console.error(r.stderr); process.exit(1); }
  console.log(`look at: ${path.resolve(out)} (rows from top to bottom as listed). Take one with "opening": "${KINDS[1]}" in the story.`); process.exitCode = bad ? 1 : 0;
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
