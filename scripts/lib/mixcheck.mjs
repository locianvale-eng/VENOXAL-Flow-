// What can be said about the sound of a job without rendering it: music under the words (also as a phone plays it), effects per second. And whether the words
// are still understood in the finished mix (Whisper on the voice against Whisper on the video).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { PHONE_LIMIT_DB, collectAudio, musicUnderSpeech } from './audio.mjs';
import { detectSpeech } from './sync.mjs';
import { sfxStats } from './sfx.mjs';
import { transcribeWords } from './whisper.mjs';

const ff = (args) => spawnSync('ffmpeg', ['-hide_banner', '-nostats', ...args], { encoding: 'utf8', maxBuffer: 1 << 28 }).stderr ?? '';
/** the seconds in which somebody speaks */
export const speechOf = (entries) => entries.filter((e) => e.role === 'voice' && fs.existsSync(e.file)).flatMap((v) => detectSpeech(v.file).segs.map((g) => ({ start: g.start + (v.start ?? 0) - (v.offset ?? 0), end: g.end + (v.start ?? 0) - (v.offset ?? 0) }))).filter((s) => s.end > 0).sort((a, b) => a.start - b.start);
/** { info, warn[] } about music and voice; null when there is not both */
export function musicReport(job) {
  const entries = collectAudio(job), speech = speechOf(entries), m = speech.length ? musicUnderSpeech(entries, job.project.duration, speech, ff, undefined, { phone: true }) : null; if (!m) return null;
  return { ...m, info: `music ${m.under} dB under the voice, ${m.phoneUnder} dB on a phone speaker (300 Hz to 8 kHz)`, warn: m.phoneUnder > PHONE_LIMIT_DB ? [`music is ${m.phoneUnder} dB under the voice on a phone speaker: nobody hears it there. Choose a track with more middle and high notes, or a smaller "level"`] : [] };
}
/** effects per second, holes and repeats of a job made with "density" (story.sfx); null when it has no automatic sounds */
export function sfxReport(job) {
  const d = job.project?.sfxDensity; if (!d) return null; const s = sfxStats(job.audio ?? [], job.project.duration), warn = [];
  if (d === 'high') { if (s.perSecond < 2) warn.push(`only ${s.perSecond} sound effects per second (want 2 with density "high")`); if (s.holes.length) warn.push(`no effect and no background for more than 1.2 s at ${s.holes.map(([a, b]) => `${a}-${b} s`).join(', ')}`); }
  if (s.repeats.length) warn.push(`the same sound file twice within 5 s: ${s.repeats.slice(0, 4).join(', ')}`);
  return { ...s, info: `${s.count} sound effects, ${s.perSecond} per second (density ${d})`, warn };
}
const plain = (t) => String(t).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
/** words of two recordings that differ: [{voice, mix}] (longest common sequence) */
export const wordDiff = (a, b) => diffAt(a, b).map(({ voice, mix }) => ({ voice, mix }));
/** the same with the place in the first list: at = index of the first word there, n = how many */
export function diffAt(a, b) {
  const place = a.map((w, i) => (plain(w) ? i : -1)).filter((i) => i >= 0);
  const x = a.map(plain).filter(Boolean), y = b.map(plain).filter(Boolean), L = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = []; let i = 0, j = 0; while (i < x.length || j < y.length) { if (i < x.length && j < y.length && x[i] === y[j]) { i++; j++; continue; } const p = i, q = j; while ((i < x.length || j < y.length) && !(i < x.length && j < y.length && x[i] === y[j])) { if (j >= y.length || (i < x.length && L[i + 1][j] >= L[i][j + 1])) i++; else j++; } const v = x.slice(p, i).join(''), m = y.slice(q, j).join(''); if (v !== m) out.push({ voice: x.slice(p, i).join(' '), mix: y.slice(q, j).join(' '), at: place[p] ?? a.length, n: p < i ? place[i - 1] - place[p] + 1 : 0 }); }
  return out;
}
/** Listens (Whisper) to the voice alone and to the finished mix: are the same words heard? */
export function speechCheck(job, mix, { lang = 'auto' } = {}) {
  const v = collectAudio(job).find((e) => e.role === 'voice'); if (!v) return null; const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'words-'));
  try { const [a, b] = [v.file, mix].map((f, i) => { const o = path.join(dir, `${i}.json`); transcribeWords(f, o, { lang }); return JSON.parse(fs.readFileSync(o, 'utf8')).map((w) => w.word ?? w.text); }); return { words: a.length, diff: wordDiff(a, b) }; }
  finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
