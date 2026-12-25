// What can be said about the sound of a job without rendering it: music under the words (also as a phone plays it).
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { PHONE_LIMIT_DB, collectAudio, musicUnderSpeech } from './audio.mjs';
import { detectSpeech } from './sync.mjs';

const ff = (args) => spawnSync('ffmpeg', ['-hide_banner', '-nostats', ...args], { encoding: 'utf8', maxBuffer: 1 << 28 }).stderr ?? '';
/** the seconds in which somebody speaks */
export const speechOf = (entries) => entries.filter((e) => e.role === 'voice' && fs.existsSync(e.file)).flatMap((v) => detectSpeech(v.file).segs.map((g) => ({ start: g.start + (v.start ?? 0) - (v.offset ?? 0), end: g.end + (v.start ?? 0) - (v.offset ?? 0) }))).filter((s) => s.end > 0).sort((a, b) => a.start - b.start);
/** { info, warn[] } about music and voice; null when there is not both */
export function musicReport(job) {
  const entries = collectAudio(job), speech = speechOf(entries), m = speech.length ? musicUnderSpeech(entries, job.project.duration, speech, ff, undefined, { phone: true }) : null; if (!m) return null;
  return { ...m, info: `music ${m.under} dB under the voice, ${m.phoneUnder} dB on a phone speaker (300 Hz to 8 kHz)`, warn: m.phoneUnder > PHONE_LIMIT_DB ? [`music is ${m.phoneUnder} dB under the voice on a phone speaker: nobody hears it there. Choose a track with more middle and high notes, or a smaller "level"`] : [] };
}
