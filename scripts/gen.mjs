#!/usr/bin/env node
// AI generation into the library (Gemini).   Needs GEMINI_API_KEY in .env
//   node scripts/gen.mjs image "a red torii gate at dusk" [--aspect 16:9] [--title T] [--tags a,b] [--model M]
//   node scripts/gen.mjs voice "Namaste dosto..." [--voice Puck] [--style "Narrate like an energetic documentary storyteller:"] [--no-words] [--title T] [--model M]
// Result is stored as an `ai-generated` library item; use it in a job with "library": "<id>".
import 'dotenv/config';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Library } from './lib/library.mjs';
import { generateImage, generateSpeech, transcribeWords } from './lib/gemini.mjs';
import fs from 'node:fs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [kind, ...rest] = process.argv.slice(2);
const flags = {}, pos = [];
for (let i = 0; i < rest.length; i++) { if (rest[i].startsWith('--')) flags[rest[i].slice(2)] = (rest[i] === '--no-words') ? '1' : rest[++i]; else pos.push(rest[i]); }
const text = pos.join(' ');
const die = (m) => { console.error(m); process.exit(1); };
for (const ev of ['unhandledRejection', 'uncaughtException']) process.on(ev, (e) => die(`${e.message}${e.cause ? ' — ' + (e.cause.code || e.cause.message) : ''}`));
if (!['image', 'voice'].includes(kind) || !text) die('usage: gen.mjs image|voice "<prompt or text>" [--aspect 16:9] [--voice Puck] [--style "Narrate like an energetic documentary storyteller:"] [--no-words] [--title T] [--tags a,b]');

const lib = new Library(path.join(root, 'library'));
const id = `gen-${kind}-${crypto.createHash('sha1').update(text + Date.now()).digest('hex').slice(0, 8)}`;
const out = kind === 'image' ? await generateImage({ prompt: text, model: flags.model, aspect: flags.aspect }) : await generateSpeech({ text, voice: flags.voice, model: flags.model, style: flags.style });
const type = kind === 'image' ? 'image' : 'audio';
const rec = lib.add({
  id, type, title: flags.title || text.slice(0, 60), file: `media/${type}/${id}${out.ext}`, license: 'ai-generated', source: 'gemini',
  creator: 'Gemini', tags: String(flags.tags || '').split(',').filter(Boolean), prompt: text, ...(out.seconds ? { duration: Math.round(out.seconds * 10) / 10 } : {}),
}, out.data);
console.log(`saved ${rec.id}  ->  library/${rec.file}${rec.duration ? `  (${rec.duration}s)` : ''}`);
if (kind === 'voice' && flags['no-words'] === undefined) {
  const wav = path.join(lib.root, rec.file), words = wav.replace(/\.wav$/, '.words.json');
  const n = transcribeWords(wav, words, { lang: flags.lang });
  if (n != null && fs.existsSync(words)) console.log(`words  ->  ${path.relative(root, words)}  (${n} words; use "words": "<abs path>" in story.json)`);
  else console.log('words.json not made (pip install faster-whisper, then: python3 scripts/lib/whisper.py voice.wav words.json)');
}
