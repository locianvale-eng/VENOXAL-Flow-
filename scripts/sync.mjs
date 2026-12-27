#!/usr/bin/env node
// node scripts/sync.mjs script.txt voice.wav [out.json]   -> per-sentence timings for captions/scene cuts
import './lib/brief.mjs';
import fs from 'node:fs';
import { splitSentences, detectSpeech, alignSentences } from './lib/sync.mjs';
const [script, voice, out] = process.argv.slice(2);
if (!script || !voice) { console.error('usage: sync.mjs script.txt voice.wav [out.json]'); process.exit(2); }
const sentences = splitSentences(fs.readFileSync(script, 'utf8'));
const { segs, duration } = detectSpeech(voice);
const timing = { duration, sentences: alignSentences(sentences, segs) };
if (out) fs.writeFileSync(out, JSON.stringify(timing, null, 2));
timing.sentences.forEach((s, i) => console.log(`${String(i + 1).padStart(2)}. ${s.start.toFixed(2)}–${s.end.toFixed(2)}  ${s.text.slice(0, 70)}`));
console.log(`voice ${duration.toFixed(1)}s, ${segs.length} speech segments`);
