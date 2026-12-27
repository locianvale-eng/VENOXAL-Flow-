#!/usr/bin/env node
// Are all words still heard under effects and music? Whisper compares; sounds that cover a word are moved or made quieter, mixed and heard again (up to 3 times).
//   node scripts/fixsound.mjs job.json [--work dir] [--check]     --check = only listen, change nothing
// Changes "audio" in the job file; pictures are not touched. make.mjs runs it before the render. Off for a story: "soundCheck": false
import './lib/brief.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { collectAudio } from './lib/audio.mjs';
import { decode, mixdown } from './lib/mixdown.mjs';
import { fixSound, ROUNDS } from './lib/soundfix.mjs';
import { transcribeWords } from './lib/whisper.mjs';

const args = process.argv.slice(2), at = args.indexOf('--work'), file = args.find((a, i) => !a.startsWith('--') && (at < 0 || i !== at + 1));
if (!file) { console.error('usage: fixsound.mjs job.json [--work dir] [--check]'); process.exit(2); }
const job = JSON.parse(fs.readFileSync(file, 'utf8')), all = collectAudio(job), voice = all.find((e) => e.role === 'voice');
if (!voice || !all.some((e) => e.role !== 'voice')) { console.log('sound: nothing to check (needs a voice, and music or effects)'); process.exit(0); }
const work = at >= 0 ? args[at + 1] : fs.mkdtempSync(path.join(os.tmpdir(), 'fixsound-')); fs.mkdirSync(work, { recursive: true });
const lang = job.project.lang ?? 'auto', hear = (f, shift = 0) => { const o = path.join(work, `heard-${process.pid}.json`); try { transcribeWords(f, o, { lang }); return JSON.parse(fs.readFileSync(o, 'utf8')).map((w) => ({ ...w, start: w.start + shift, end: w.end + shift })); } finally { fs.rmSync(o, { force: true }); } };
const pcm = new Map(), pcmOf = (e) => { if (!pcm.has(e.file)) pcm.set(e.file, decode(e.file)); return pcm.get(e.file); }, wav = path.join(work, `mix-${process.pid}.wav`);
try {
  const words = hear(voice.file, (voice.start ?? 0) - (voice.offset ?? 0)).filter((w) => w.start < job.project.duration);
  const r = await fixSound({ entries: all, voice: words, hear, pcmOf, rounds: args.includes('--check') ? 0 : ROUNDS, mix: (entries) => { mixdown({ entries, duration: job.project.duration }, wav); return wav; }, say: (t) => console.log(`  ${t}`) });
  const list = (l) => l.slice(0, 6).map((d) => `"${d.said || '-'}" as "${d.heard || '-'}" (${d.start.toFixed(1)} s)`).join(', ');
  if (r.changes.length) { (job.audio ?? []).forEach((a, i) => { for (const k of ['start', 'volume', 'dips']) if (all[i][k] !== undefined) a[k] = all[i][k]; }); fs.writeFileSync(file, JSON.stringify(job, null, 2)); }
  console.log(`sound: ${words.length} words in the voice, ${r.before.length} heard differently at first, ${r.after.length} now${r.changes.length ? `, ${r.changes.length} change(s) made` : ''}`);
  if (r.after.length) console.log(`still heard differently: ${list(r.after)}`);
} catch (e) { console.log(`sound: not checked (${e.message.split('\n')[0]})`); } finally { fs.rmSync(wav, { force: true }); if (at < 0) fs.rmSync(work, { recursive: true, force: true }); }
