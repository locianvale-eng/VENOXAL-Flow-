import { test, expect, beforeAll } from 'bun:test';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildAudio, buildAudioTwoPass, musicLevelFor, musicUnderSpeech } from './lib/audio.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aud-')), D = 16;
const run = (a) => { const r = spawnSync('ffmpeg', a, { encoding: 'utf8', maxBuffer: 1 << 28 }); return (r.stderr ?? '') + (r.stdout ?? ''); };
const V = path.join(dir, 'v.wav'), M = path.join(dir, 'm.wav');
beforeAll(() => {
  // "speech" 0-4 s and 6-10 s (syllable-like noise), then nothing; music is steady for the whole video
  run(['-y', '-f', 'lavfi', '-i', 'anoisesrc=d=10:c=pink:r=48000:a=0.5:seed=3', '-af', "bandpass=f=900:w=1.5,tremolo=f=5:d=0.6,volume='if(between(t,4,6),0,1)':eval=frame", V]);
  run(['-y', '-f', 'lavfi', '-i', 'sine=f=440:d=20:r=48000', '-af', 'volume=0.5', M]);
});
/** RMS dB of the 440 Hz music alone / of everything else between two times */
const band = (f, a, b, af) => Number(/RMS level dB: (-?[\d.]+|-inf)/.exec(run(['-hide_banner', '-ss', String(a), '-t', String(b - a), '-i', f, '-af', `${af},astats=metadata=0:measure_perchannel=none`, '-f', 'null', '-']))?.[1].replace('-inf', '-200'));
const render = (entries, o) => { const a = buildAudioTwoPass(entries, D, run, o), f = path.join(dir, `o${Math.random()}.wav`); run(['-y', '-f', 'lavfi', '-i', `color=c=black:s=16x16:d=${D}`, ...a.inArgs, '-filter_complex', a.filter, '-map', a.map, f]); return f; };
const music = 'bandpass=f=440:width_type=h:w=4,bandpass=f=440:width_type=h:w=4', E = [{ file: V, role: 'voice', start: 0 }, { file: M, role: 'music', start: 0, volume: 0.25 }];

test('music keeps playing after the last word, 15 dB under the voice while it speaks, louder in pauses', () => {
  const f = render(E), voice = band(f, 1, 4, 'highpass=f=500'), under = band(f, 1.5, 4, music), pause = band(f, 5.2, 6, music), end = band(f, 11.5, 14, music);
  expect(end).toBeGreaterThan(-60);                       // was digital silence
  expect(voice - under).toBeGreaterThan(12); expect(voice - under).toBeLessThan(18);
  expect(pause).toBeGreaterThan(under + 3); expect(end).toBeGreaterThan(under + 5);
}, 60000);

test('the end fade is optional and off for loops', () => {
  expect(buildAudio([{ file: M, role: 'music' }], 10).filter).toContain('afade=t=out');
  expect(buildAudio([{ file: M, role: 'music', fadeOut: 0 }], 10).filter).not.toContain('afade=t=out');
  expect(buildAudio([{ file: M, role: 'music', fadeOut: false }], 10).filter).not.toContain('afade=t=out');
  expect(buildAudio([{ file: M, role: 'music', fadeIn: 1 }], 10, { loop: true }).filter).not.toContain('afade');
});
test('music level: default 15 dB, story volume nudges it inside 10..22, `level` is exact', () => {
  expect(musicLevelFor({})).toBe(15); expect(musicLevelFor({ volume: 1 })).toBe(10); expect(musicLevelFor({ volume: 0.02 })).toBe(22); expect(musicLevelFor({ level: 27 })).toBe(27);
});

test('a track with a very soft beginning is still about 15 dB under the words', () => {
  const Q = path.join(dir, 'q.wav'); run(['-y', '-f', 'lavfi', '-i', 'sine=f=440:d=20:r=48000', '-af', "volume='if(lt(t,10.5),0.03,0.6)*(0.25+0.75*lt(mod(t,1),0.35))':eval=frame", Q]);
  const f = render([E[0], { file: Q, role: 'music', start: 0, volume: 0.25 }]), voice = band(f, 1, 4, 'highpass=f=500'), under = band(f, 1.5, 4, music);
  expect(voice - under).toBeGreaterThan(11); expect(voice - under).toBeLessThan(19);
}, 90000);

test('fix A3: a bass-only track comes closer to the voice (10 dB); a phone still cannot play it, and the check sees it', () => {
  const B = path.join(dir, 'b.wav'), H = path.join(dir, 'h.wav'); run(['-y', '-f', 'lavfi', '-i', 'sine=f=70:d=20:r=48000', B]); run(['-y', '-f', 'lavfi', '-i', 'sine=f=900:d=20:r=48000', H]);
  const m = (file) => musicUnderSpeech([E[0], { file, role: 'music', start: 0 }], D, [{ start: 0, end: 4 }, { start: 6, end: 10 }], run, undefined, { phone: true });
  const bass = m(B), mid = m(H); expect(Math.abs(bass.under - 10)).toBeLessThan(2); expect(bass.phoneUnder).toBeGreaterThan(20); expect(Math.abs(mid.under - 15)).toBeLessThan(2); expect(mid.phoneUnder).toBeLessThan(20);
}, 60000);
