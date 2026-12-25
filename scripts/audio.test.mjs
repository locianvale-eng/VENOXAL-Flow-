import { test, expect, beforeAll } from 'bun:test';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildAudio, buildAudioTwoPass, musicLevelFor } from './lib/audio.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aud-')), D = 16;
const run = (a) => { const r = spawnSync('ffmpeg', a, { encoding: 'utf8', maxBuffer: 1 << 28 }); return (r.stderr ?? '') + (r.stdout ?? ''); };
const V = path.join(dir, 'v.wav'), M = path.join(dir, 'm.wav');
beforeAll(() => {
  // "speech" 0-4 s and 6-10 s (syllable-like noise), then nothing; music is steady for the whole video
  run(['-y', '-f', 'lavfi', '-i', 'anoisesrc=d=10:c=pink:r=48000:a=0.5:seed=3', '-af', "bandpass=f=900:w=1.5,tremolo=f=5:d=0.6,volume='if(between(t,4,6),0,1)':eval=frame", V]);
  run(['-y', '-f', 'lavfi', '-i', 'sine=f=220:d=20:r=48000', '-af', 'volume=0.5', M]);
});
/** RMS dB of the 220 Hz music alone / of everything else between two times */
const band = (f, a, b, af) => Number(/RMS level dB: (-?[\d.]+|-inf)/.exec(run(['-hide_banner', '-ss', String(a), '-t', String(b - a), '-i', f, '-af', `${af},astats=metadata=0:measure_perchannel=none`, '-f', 'null', '-']))?.[1].replace('-inf', '-200'));
const render = (entries, o) => { const a = buildAudioTwoPass(entries, D, run, o), f = path.join(dir, `o${Math.random()}.wav`); run(['-y', '-f', 'lavfi', '-i', `color=c=black:s=16x16:d=${D}`, ...a.inArgs, '-filter_complex', a.filter, '-map', a.map, f]); return f; };
const music = 'bandpass=f=220:width_type=h:w=4,bandpass=f=220:width_type=h:w=4', E = [{ file: V, role: 'voice', start: 0 }, { file: M, role: 'music', start: 0, volume: 0.25 }];

test('music keeps playing after the last word, 20-26 dB under the voice while it speaks, louder in pauses', () => {
  const f = render(E), voice = band(f, 1, 4, 'highpass=f=500'), under = band(f, 1.5, 4, music), pause = band(f, 5.2, 6, music), end = band(f, 11.5, 14, music);
  expect(end).toBeGreaterThan(-60);                       // was digital silence
  expect(voice - under).toBeGreaterThan(18); expect(voice - under).toBeLessThan(28);
  expect(pause).toBeGreaterThan(under + 4); expect(end).toBeGreaterThan(under + 7);
}, 60000);

test('the end fade is optional and off for loops', () => {
  expect(buildAudio([{ file: M, role: 'music' }], 10).filter).toContain('afade=t=out');
  expect(buildAudio([{ file: M, role: 'music', fadeOut: 0 }], 10).filter).not.toContain('afade=t=out');
  expect(buildAudio([{ file: M, role: 'music', fadeOut: false }], 10).filter).not.toContain('afade=t=out');
  expect(buildAudio([{ file: M, role: 'music', fadeIn: 1 }], 10, { loop: true }).filter).not.toContain('afade');
});
test('music level: default 22 dB, story volume nudges it inside 20..26, `level` is exact', () => {
  expect(musicLevelFor({})).toBe(22); expect(musicLevelFor({ volume: 1 })).toBe(20); expect(musicLevelFor({ volume: 0.02 })).toBe(26); expect(musicLevelFor({ level: 15 })).toBe(15);
});

test('a track with a very soft beginning is still 20-26 dB under the words, not 38', () => {
  const Q = path.join(dir, 'q.wav'); run(['-y', '-f', 'lavfi', '-i', 'sine=f=220:d=20:r=48000', '-af', "volume='if(lt(t,10.5),0.03,0.6)*(0.25+0.75*lt(mod(t,1),0.35))':eval=frame", Q]);
  const f = render([E[0], { file: Q, role: 'music', start: 0, volume: 0.25 }]), voice = band(f, 1, 4, 'highpass=f=500'), under = band(f, 1.5, 4, music);
  expect(voice - under).toBeGreaterThan(17); expect(voice - under).toBeLessThan(28);
}, 90000);
