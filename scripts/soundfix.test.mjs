// Sound that repairs itself, with a listener that behaves like Whisper: it loses a word when a sound on it is too loud.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DIP_FLOOR, buildAudio, dipGain } from './lib/audio.mjs';
import { decode, mergeSfx } from './lib/mixdown.mjs';
import { diffAt, wordDiff } from './lib/mixcheck.mjs';
import { coveredBy, fixSound, levelIn, lostWords, MOVE_MAX, repair } from './lib/soundfix.mjs';

const R = 48000, tone = (sec, a) => new Float32Array(Math.round(sec * R) * 2).map((_, i) => a * Math.sin((i >> 1) * 0.05)), files = { voice: tone(6, 0.2), hit: tone(0.4, 0.3), quiet: tone(0.4, 0.002), bed: tone(6, 0.15), song: tone(60, 0.3) }, pcmOf = (e) => files[e.file];
const words = ['they', 'drilled', 'into', 'the', 'ice'].map((word, i) => ({ word, start: +(1 + i * 0.6).toFixed(2), end: +(1.4 + i * 0.6).toFixed(2) })), voice = { role: 'voice', file: 'voice', start: 0, volume: 1 };
/** loses a word when everything on it is less than `margin` dB under the voice */
const ear = (entries, margin) => words.filter((w) => { const l = (e) => levelIn(e, pcmOf(e), w.start, w.end), v = l(voice); return Math.max(-120, ...entries.filter((e) => e.role !== 'voice').map(l)) < v - margin; });
const run = (entries, margin, o = {}) => fixSound({ entries, voice: words, mix: (e) => e, hear: (e) => ear(e, margin), pcmOf, ...o });

test('a lost word is found with its time', () => {
  assert.deepEqual(lostWords(words, words.filter((w) => w.word !== 'into')), [{ said: 'into', heard: '', start: 2.2, end: 2.6 }]); assert.deepEqual(diffAt(['a', '-', 'b'], ['a', 'c'])[0], { voice: 'b', mix: 'c', at: 2, n: 1 }); assert.deepEqual(wordDiff(['a', 'b'], ['a']), [{ voice: 'b', mix: '' }]);
});
test('only the sound that lies on the word is touched', async () => {
  const hit = { role: 'sfx', kind: 'hit', file: 'hit', start: 1.65, volume: 1 }, other = { role: 'sfx', kind: 'hit', file: 'hit', start: 4.2, volume: 1 }, faint = { role: 'sfx', file: 'quiet', start: 1.65, volume: 1 }, e = [voice, hit, other, faint];
  assert.deepEqual(coveredBy(e, words[1], pcmOf), [hit]); const r = await run(e, 6); assert.equal(r.before.length, 1); assert.equal(r.after.length, 0); assert.ok(hit.volume < 1 || hit.start !== 1.65); assert.equal(other.volume, 1); assert.equal(other.start, 4.2); assert.equal(faint.volume, 1); assert.match(r.changes[0], /"drilled" at 1\.6 s: hit/);
});
test('a sound at the edge of a word is moved a little, not made quieter', () => {
  const hit = { role: 'sfx', kind: 'pop', file: 'hit', start: 1.98, volume: 1, duration: 0.15 }, said = repair([voice, hit], [{ said: 'drilled', start: 1.6, end: 2 }], words, pcmOf); assert.ok(Math.abs(hit.start - 1.98) <= MOVE_MAX && hit.start >= 2 - 0.011 && hit.start !== 1.98); assert.equal(hit.volume, 1); assert.match(said[0].what, /moved 0\.\d+ s later/);
});
test('long sounds and music get quieter only on the word', async () => {
  const bed = { role: 'sfx', bed: true, file: 'bed', start: 0, volume: 1, id: 'wind' }, r = await run([voice, bed], 4); assert.equal(r.after.length, 0); assert.equal(bed.volume, 1); assert.equal(bed.dips.length, 1, 'neighbouring words share one'); assert.ok(dipGain(bed.dips, 1.2) < 0.5); assert.equal(dipGain(bed.dips, 5), 1);
  const song = { role: 'music', file: 'song', start: 0, volume: 0.25, level: 10 }; repair([voice, song], [{ said: 'into the ice', start: 2.2, end: 3.8 }], words, pcmOf); repair([voice, song], [{ said: 'ice', start: 3.4, end: 3.8 }], words, pcmOf, 2); assert.ok(Math.abs(dipGain(song.dips, 3.6) - DIP_FLOOR) < 0.01, 'two holes together never silence the music'); assert.ok(dipGain(song.dips, 2.5) < 0.5, 'the second round keeps what the first one did');
});
test('at most three rounds, the best state stays, nobody is blamed without a sound', async () => {
  let n = 0; const hit = { role: 'sfx', file: 'hit', start: 1.65, volume: 1 }; const r = await fixSound({ entries: [voice, hit], voice: words, mix: (e) => e, hear: () => (n++, words.slice(1)), pcmOf }); assert.equal(r.after.length, 1); assert.equal(hit.volume, 1); assert.ok(n <= 4);
  const s = { role: 'sfx', file: 'hit', start: 1.65, volume: 1 }; let m = 0; const q = await fixSound({ entries: [voice, s], voice: words, mix: (e) => e, hear: () => (m++, words.filter((w) => w.word !== 'drilled')), pcmOf }); assert.equal(m, 4); assert.equal(s.volume, 1, 'three tries did not help: everything back'); assert.equal(q.changes.length, 0);
});
test('holes are real in the mix, for effects and for music', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'dip-')), f = path.join(d, 'a.wav'), rms = (pcm, a, b) => { let s = 0; for (let i = a * R * 2; i < b * R * 2; i++) s += pcm[i] ** 2; return Math.sqrt(s / ((b - a) * R * 2)); };
  try {
    spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=440:duration=4', '-ac', '2', '-ar', '48000', f]); const dips = [{ from: 2, to: 2.5, gain: 0.1 }]; mergeSfx([{ role: 'sfx', file: f, start: 0, dips }, { role: 'sfx', file: f, start: 9 }], 4, path.join(d, 's.wav'));
    const a = buildAudio([{ role: 'music', file: f, start: 0, volume: 1, dips }], 4, { loudnorm: false }); spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=s=16x16:d=4', ...a.inArgs, '-filter_complex', a.filter, '-map', a.map, path.join(d, 'm.wav')]);
    for (const n of ['s', 'm']) { const p = decode(path.join(d, `${n}.wav`)), k = rms(p, 2.125, 2.375) / rms(p, 1, 1.5); assert.ok(k > 0.07 && k < 0.13, `${n} ${k}`); }
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});
