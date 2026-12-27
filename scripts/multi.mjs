#!/usr/bin/env node
// One project -> one video per language (English + Hindi captions, Noto Sans Devanagari, own voice + own word sync).
//   node scripts/multi.mjs story.json out_prefix [--langs en,hi] [--cache] [--scale 0.5] [--no-render]
// story.json localisation:
//   - any value written as {"en":"Canada","hi":"कनाडा"} (an object whose keys are language codes) is replaced by the active language
//     (narration, captions, overlays, labels, titles ...; missing language -> "en")
//   - "voice": {"en":"/abs/en.wav","hi":"/abs/hi.wav"}  (or {"hi":{"gemini":true,"name":"Kore"}}) and "words": {"en":"en.words.json","hi":"hi.words.json"}
//     -> each language is timed from ITS OWN voice file / words.json
//   - geo specs get "lang" automatically (country names in Hindi for hi); caption font becomes Noto Sans Devanagari for hi
// Output: <prefix>_en.mp4, <prefix>_hi.mp4 (+ <prefix>_<lang>.job.json)
import './lib/brief.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2), flagIdx = new Set(['--langs', '--scale']);
const pos = argv.filter((a, i) => !a.startsWith('--') && !flagIdx.has(argv[i - 1]));
const [storyFile, prefix] = pos;
if (!storyFile || !prefix) { console.error('usage: multi.mjs story.json out_prefix [--langs en,hi] [--cache] [--scale N] [--no-render]'); process.exit(2); }
const flag = (n) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : undefined; };
const story = JSON.parse(fs.readFileSync(storyFile, 'utf8'));
const langs = (flag('langs') ?? (story.languages ?? ['en', 'hi']).join(',')).split(',');
const isLangObj = (o) => o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).length > 0 && Object.keys(o).every((k) => /^[a-z]{2}$/.test(k));
export const localize = (v, lang) => Array.isArray(v) ? v.map((x) => localize(x, lang)) : isLangObj(v) ? localize(v[lang] ?? v.en ?? Object.values(v)[0], lang) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, localize(x, lang)])) : v;
const outs = [];
for (const lang of langs) {
  const pick = (v) => (isLangObj(v) ? (v[lang] !== undefined ? localize(v[lang], lang) : undefined) : v);   // voice/words: only this language's own file
  const s = localize(JSON.parse(JSON.stringify({ ...story, voice: undefined, words: undefined })), lang);
  const voice = pick(story.voice), words = pick(story.words);
  if (voice !== undefined) s.voice = voice; if (words !== undefined) s.words = words;
  if (lang === 'hi') { s.captions = { ...(typeof s.captions === 'object' ? s.captions : {}), font: 'Noto Sans Devanagari' }; if (story.captions === false) s.captions = false; }
  for (const sc of s.scenes ?? []) if (sc.visual?.type === 'geo' && sc.visual.spec && !sc.visual.spec.lang) sc.visual.spec.lang = lang === 'hi' ? 'hi' : 'en';
  s.title = `${s.title ?? 'video'} [${lang}]`;
  const sf = `${prefix}_${lang}.story.json`, jf = `${prefix}_${lang}.job.json`, vf = `${prefix}_${lang}.mp4`;
  fs.writeFileSync(sf, JSON.stringify(s, null, 2));
  let r = spawnSync('node', [path.join(here, 'story.mjs'), sf, jf], { stdio: 'inherit' }); if (r.status) process.exit(r.status);
  if (!argv.includes('--no-render')) {
    const extra = [argv.includes('--cache') ? '--cache' : null, flag('scale') ? `--scale ${flag('scale')}` : null].filter(Boolean).join(' ').split(' ').filter(Boolean);
    r = spawnSync('node', [path.join(here, 'render.mjs'), jf, vf, ...extra], { stdio: 'inherit' }); if (r.status) process.exit(r.status);
  }
  outs.push(vf);
}
console.log(`done: ${outs.join('  ')}`);
