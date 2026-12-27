#!/usr/bin/env node
// Small changes by words, without opening the story file:
//   node scripts/patch.mjs story.json "scene 4 slower" ["music quieter" ...] [--make out/ | --sheet out/]
//   node scripts/patch.mjs story.json undo          node scripts/patch.mjs --help = all kinds of changes
// The story is checked before it is saved. With --make only the changed scenes are drawn again (scene cache), sound or captions alone take seconds.
import './lib/brief.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tsImport } from 'tsx/esm/api';
import { fillOwnScenes } from './lib/ownscenes.mjs';
import { applyWords, EXAMPLES } from './lib/patchwords.mjs';
import { formatStory } from './lib/storyfile.mjs';
import { withLines } from './lib/where.mjs';

const argv = process.argv.slice(2), VAL = ['--make', '--sheet'], val = (k) => { const i = argv.indexOf(k); return i < 0 ? undefined : argv[i + 1]; }, pos = argv.filter((a, i) => !a.startsWith('--') && !VAL.includes(argv[i - 1])), die = (m) => { console.error(m); process.exit(1); };
if (argv.includes('--help') || pos.length < 2) { console.log(`usage: node scripts/patch.mjs story.json "scene 4 slower" ["..."] [--make out/]\n${EXAMPLES.join(' | ')}\nany field: scene 4 pitch 40 | scene 4 keys[1].km 30 | scene 4 remove flag`); process.exit(pos.length < 2 && !argv.includes('--help') ? 2 : 0); }
let [file, ...list] = pos; if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'story.json'); if (!fs.existsSync(file)) die(`${file} is not there.`);
if (list.length > 1 && list.every((x) => !/ /.test(x)) && !list.includes('undo')) list = [list.join(' ')];   // words without quotes
const old = `${file}.before`, was = fs.readFileSync(file, 'utf8');
if (list[0] === 'undo') { if (!fs.existsSync(old)) die('There is nothing to take back.'); fs.writeFileSync(file, fs.readFileSync(old)); fs.writeFileSync(old, was); console.log('The last change is taken back.'); }
else {
  let story = JSON.parse(was); const said = [], scenes = new Set(); let sound = true, captions = true;
  try { for (const w of list) { const r = applyWords(story, w); story = r.story; said.push(r.done); r.scenes.forEach((n) => scenes.add(n)); sound &&= !!r.sound; captions &&= !!r.captions; } } catch (e) { die(e.message); }
  const text = formatStory(story), P = await tsImport('../src/engine/scenes/presets.ts', import.meta.url), probe = structuredClone(story);
  try { const bad = fillOwnScenes(probe); if (bad.length) throw new Error(bad.join('\n')); const real = probe.scenes ?? []; if (!story.recipe) P.checkScenes(real.map((s) => (s.use && s.use !== 'clip' ? (({ overlays, ...x }) => x)(s) : { use: 'background' }))); } catch (e) { die(`Not saved, this would be wrong:\n${withLines(e.message, text, path.basename(file))}`); }
  fs.writeFileSync(old, was); fs.writeFileSync(file, text); said.forEach((x) => console.log(x));
  if (!val('--make')) console.log(sound ? 'Only the sound is new: make.mjs with --audio-only is enough.' : captions ? 'Only the captions are new.' : scenes.size ? `Drawn again: scene ${[...scenes].sort((a, b) => a - b).join(', ')}` : 'The other scenes stay as they are.');
  if (sound && val('--make') && fs.existsSync(path.join(val('--make'), 'video.mp4'))) argv.push('--audio-only');
}
const out = val('--make') ?? val('--sheet');
if (out) { const r = spawnSync(process.execPath, [path.join(import.meta.dirname, 'make.mjs'), file, out, ...(val('--sheet') ? ['--sheet-only'] : []), ...(argv.includes('--audio-only') ? ['--audio-only'] : [])], { encoding: 'utf8', maxBuffer: 1 << 26 }); process.stdout.write(r.stdout + r.stderr); process.exit(r.status ?? 1); }
