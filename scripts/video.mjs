#!/usr/bin/env node
// The start command:  npm run video -- <folder>            voice + script in the folder -> story.json and one small preview sheet
//                     npm run video -- <folder> --make     the same, then the finished video in <folder>/out
//   --plan  only story.json, no pictures     --new  a fresh story.json (the old one is kept as story.json.before)     --title "..."   --wide = 16:9
// The folder needs a voice file (mp3, wav, m4a, ogg ...) or a script (txt, md), best both. Without a script the voice is written down,
// without a voice Gemini reads the script. Packs (zip files) in <folder>/packs are imported first. An existing story.json is never changed.
import './lib/brief.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { namedMoves, planStory } from './lib/plan.mjs';
import { formatStory } from './lib/storyfile.mjs';
import { transcribeWords } from './lib/whisper.mjs';
import crypto from 'node:crypto';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '..'), argv = process.argv.slice(2), has = (n) => argv.includes(`--${n}`), val = (n) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : undefined; };
const die = (m) => { console.error(m); process.exit(1); }, dir = argv.find((a, i) => !a.startsWith('--') && argv[i - 1] !== '--title'); if (!dir) die('usage: npm run video -- <folder with voice and script> [--make]');
if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) die(`${dir} is not a folder. Make a folder with the voice file and script.txt in it.`);
const node = (script, args, o = {}) => spawnSync(process.execPath, [path.join(here, script), ...args], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, ...o });
const files = fs.readdirSync(dir).filter((f) => !f.startsWith('.')).sort(), voices = files.filter((f) => /\.(mp3|wav|m4a|ogg|opus|aac|flac)$/i.test(f)), texts = files.filter((f) => /\.(txt|md)$/i.test(f) && !/licen|credit|readme/i.test(f));
const voice = voices.find((f) => /voice|narrat|speech|vo\b/i.test(f)) ?? voices[0], text = texts.find((f) => /script|text|story/i.test(f)) ?? texts[0], file = path.join(dir, 'story.json'), lines = [];

const packs = path.join(dir, 'packs'); if (fs.existsSync(packs)) { const r = node('packs.mjs', ['import', path.resolve(packs)]); if (r.status) console.log(`packs: ${(r.stderr || r.stdout).trim().split('\n')[0]}`); }
if (!fs.existsSync(file) || has('new')) {
  if (!voice && !text) die(`${dir} has no voice file and no script. Put voice.mp3 and script.txt into it.`);
  let script = text ? fs.readFileSync(path.join(dir, text), 'utf8') : '';
  if (!script.trim()) {   // the voice alone: what is heard becomes the script (story.mjs reads the same cached word times)
    const f = path.join(dir, voice), wj = path.join(root, `library/media/audio/words-${crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex').slice(0, 12)}.json`);
    try { if (!fs.existsSync(wj)) { fs.mkdirSync(path.dirname(wj), { recursive: true }); transcribeWords(f, wj, { lang: 'auto' }); } } catch (e) { die(`The voice could not be written down: ${e.message}. Put the text into ${path.join(dir, 'script.txt')}.`); }
    script = JSON.parse(fs.readFileSync(wj, 'utf8')).map((w) => w.word.trim()).join(' '); fs.writeFileSync(path.join(dir, 'script.txt'), `${script.replace(/([.!?]) /g, '$1\n')}\n`); lines.push('script.txt was written from the voice: check names and numbers');
  }
  const P = await (await import('tsx/esm/api')).tsImport('../src/engine/scenes/places.ts', import.meta.url), { hasFilm } = await import('./lib/film.mjs'); let story;
  try { story = planStory(script, { find: (n) => P.resolvePlace(n), title: val('title'), aspect: has('wide') ? '16:9' : '9:16', voice: voice ?? 'gemini', films: hasFilm() }); } catch (e) { die(e.message); }
  if (!story.theme) namedMoves(story.scenes);
  { const { title, ...rest } = story; story = { title, vehicles: 'real', trees: 'flat', quality: 'fine', earth: 'fine', cities: '3d', living: true, ...rest }; }   // new stories get the realistic truck, helicopter, plane and car, and light forests
  if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.before`); fs.writeFileSync(file, formatStory(story));
}
const story = JSON.parse(fs.readFileSync(file, 'utf8')), kb = (fs.statSync(file).size / 1024).toFixed(1);
console.log(`${file}: ${story.scenes?.length ?? 0} scenes, ${kb} KB   (${(story.scenes ?? []).map((s, i) => `${i + 1} ${s.use ?? s.visual?.type ?? '?'}`).join(', ')})`.slice(0, 700)); lines.forEach((l) => console.log(l));
{ const r = node('packs.mjs', ['need', file, '--json']); let n = null; try { n = JSON.parse(r.stdout); } catch { /* story.mjs says what is wrong */ }
  // music that is missing comes straight from its source, so nobody has to fetch it
  if (n && !argv.includes('--offline')) { const g = node('packs.mjs', ['music', file]); if (g.status || !/there already/.test(g.stdout)) console.log((g.status ? g.stderr : g.stdout).trim().split('\n').at(-1)); }
  if (n && !argv.includes('--offline')) try { n = JSON.parse(node('packs.mjs', ['need', file, '--json']).stdout); } catch { /* as before */ }
  const must = (n?.packs ?? []).filter((p) => !p.optional), nice = (n?.packs ?? []).filter((p) => p.optional);
  if (must.length) console.log(`fetch from the Drive library into ${packs}, then run this again:\n${must.map((p) => `  ${p.name}${p.drive_id ? ` (id ${p.drive_id})` : ''}`).join('\n')}`);
  if (nice.length) console.log(`better sound with: ${nice.slice(0, 4).map((p) => `${p.name}${p.drive_id ? ` (id ${p.drive_id})` : ''}`).join(', ')}`); if (must.some((p) => /^film-/.test(p.name))) process.exit(1); }
if (has('plan')) process.exit(0);
const r = node('make.mjs', [file, path.join(dir, 'out'), ...(has('make') ? [] : ['--sheet-only'])], { stdio: 'inherit', cwd: process.cwd(), env: { ...process.env, VENOXAL_IN: '1' } });
process.exit(r.status ?? 1);
