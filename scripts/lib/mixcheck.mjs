// What can be said about the sound of a job without rendering it: music under the words (also as a phone plays it), effects per second. And whether the words
// are still understood in the finished mix (Whisper on the voice against Whisper on the video).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { MUSIC_NEAREST_DB, PHONE_LIMIT_DB, collectAudio, measureLevels, musicByParts, musicHoles, musicLevelFor, musicUnderSpeech } from './audio.mjs';
import { lowShareOf, lowWarning } from './music.mjs';
import { MAX_CUT, STING_LIMIT, cutsFor } from './smooth.mjs';
import { detectSpeech } from './sync.mjs';
import { POP_GAP, SFX_BOOST, sfxStats } from './sfx.mjs';
import { transcribeWords } from './whisper.mjs';

const ff = (args) => spawnSync('ffmpeg', ['-hide_banner', '-nostats', ...args], { encoding: 'utf8', maxBuffer: 1 << 28 }).stderr ?? '';
/** the seconds in which somebody speaks */
export const speechOf = (entries) => entries.filter((e) => e.role === 'voice' && fs.existsSync(e.file)).flatMap((v) => detectSpeech(v.file).segs.map((g) => ({ start: g.start + (v.start ?? 0) - (v.offset ?? 0), end: g.end + (v.start ?? 0) - (v.offset ?? 0) }))).filter((s) => s.end > 0).sort((a, b) => a.start - b.start);
/** { info, warn[] } about music and voice; null when there is not both */
export function musicReport(job) {
  const entries = collectAudio(job), total = job.project.duration, speech = speechOf(entries), songs = entries.filter((e) => e.role === 'music'); if (!songs.length) return null;
  const levels = measureLevels(entries, total, ff), holes = musicHoles(entries, total, levels), warn = [];
  for (const h of holes.slice(0, 5)) warn.push(`the music drops by ${h.depth} dB for ${h.dur} s at ${h.at} s: that sounds like a fault`); if (holes.length > 5) warn.push(`${holes.length - 5} more holes in the music`);
  for (const e of songs) { const w = lowWarning(e.id ?? path.basename(e.file), lowShareOf(e.file, e.offset ?? 0, Math.min(total, e.duration ?? total))); if (w && !warn.includes(w)) warn.push(w); }
  // shrill tracks are made softer by themselves (smooth.mjs); one that needs all of it is the wrong track
  const soft = []; entries.forEach((e, i) => { const k = levels?.ear?.[i]; if (!k) return; const [mid, top] = cutsFor(k), name = e.id ?? path.basename(e.file); if (mid >= 1 || top >= 1) soft.push(`"${name}" was shrill: ${mid} dB less at 2 to 6 kHz, ${top} dB less above`); if (k.sting - MAX_CUT[0] > STING_LIMIT) warn.push(`music "${name}" is very shrill (${k.sting} dB, want ${STING_LIMIT}): choose a gentler one with piano, strings or woodwinds`); });
  const holeText = holes.length ? `${holes.length} music holes deeper than 10 dB` : 'no music hole deeper than 10 dB', m = levels ? musicUnderSpeech(entries, total, speech, ff, levels, { phone: true }) : null; if (!m) return { holes, info: [holeText, ...soft].join('; '), warn };
  const parts = musicByParts(entries, total, speech, levels), said = parts.filter((p) => p.under !== null), first = said[0], want = musicLevelFor(songs[0]), near = Math.min(MUSIC_NEAREST_DB, want);
  if (first?.from === 0 && first.under > want + 5) warn.push(`the music begins ${first.under} dB under the voice (want ${want}): too soft at the start. Choose a track with a fuller beginning, or "from"`);
  for (const p of said) if (p.under < near - 0.5) warn.push(`the music is only ${p.under} dB under the voice from ${p.from} to ${p.to} s (want ${near} or more)`);
  if (m.phoneUnder > PHONE_LIMIT_DB) warn.push(`music is ${m.phoneUnder} dB under the voice on a phone speaker: nobody hears it there. Choose a track with more middle and high notes, or a smaller "level"`);
  return { ...m, parts, holes, info: `music ${m.under} dB under the voice, ${m.phoneUnder} dB on a phone speaker (300 Hz to 8 kHz); in 5 parts of the video ${parts.map((p) => p.under ?? '-').join(', ')} dB; ${[holeText, ...soft].join('; ')}`, warn };
}
/** effects per second, pops, holes and repeats of a job; null when it has no effects. How many there should be is only asked of a job made with "density" (story.sfx) */
export function sfxReport(job) {
  const d = job.project?.sfxDensity, s = sfxStats(job.audio ?? [], job.project.duration), warn = []; if (!d && !s.count) return null;
  if (d === 'high') { if (s.perSecond < 2) warn.push(`only ${s.perSecond} sound effects per second (want 2 with density "high")`); if (s.holes.length) warn.push(`no effect and no background for more than 1.2 s at ${s.holes.map(([a, b]) => `${a}-${b} s`).join(', ')}`); }
  if (s.popsClose.length) warn.push(`pops less than ${POP_GAP} s after each other at ${s.popsClose.slice(0, 5).join(', ')} s`);
  const loud = (job.audio ?? []).filter((e) => e.role === 'sfx' && e.volume > SFX_BOOST + 0.01); if (loud.length) warn.push(`${loud.length} quiet effects are made more than ${SFX_BOOST}x louder (noise comes up with them): ${loud.slice(0, 3).map((e) => e.id ?? path.basename(e.file)).join(', ')}`);
  if (s.repeats.length) warn.push(`the same sound file twice within 5 s: ${s.repeats.slice(0, 4).join(', ')}`);
  return { ...s, info: `${s.count} sound effects, ${s.perSecond} per second, ${s.pops} pops${d ? ` (density ${d})` : ''}`, warn };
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
