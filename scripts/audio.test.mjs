import { test, expect, beforeAll } from 'bun:test';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DUCK_RATIO, SFX_BUS, buildAudio, buildAudioTwoPass, measureLevels, musicByParts, musicHoles, musicLevelFor, musicUnderSpeech } from './lib/audio.mjs';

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

test('music keeps playing after the last word, 17 dB under the voice while it speaks, louder in pauses', () => {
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
test('music level: default 17 dB, story volume and `level` never bring it nearer than 13', () => {
  expect(musicLevelFor({})).toBe(17); expect(musicLevelFor({ volume: 1 })).toBe(13); expect(musicLevelFor({ level: 4 })).toBe(13); expect(musicLevelFor({ volume: 0.02 })).toBe(22); expect(musicLevelFor({ level: 27 })).toBe(27);
});

test('a track with a very soft beginning is still about 17 dB under the words', () => {
  const Q = path.join(dir, 'q.wav'); run(['-y', '-f', 'lavfi', '-i', 'sine=f=440:d=20:r=48000', '-af', "volume='if(lt(t,10.5),0.03,0.6)*(0.25+0.75*lt(mod(t,1),0.35))':eval=frame", Q]);
  const f = render([E[0], { file: Q, role: 'music', start: 0, volume: 0.25 }]), voice = band(f, 1, 4, 'highpass=f=500'), under = band(f, 1.5, 4, music);
  expect(voice - under).toBeGreaterThan(11); expect(voice - under).toBeLessThan(19);
}, 90000);

test('fix A3: a bass-only track comes closer to the voice (13 dB); a phone still cannot play it, and the check sees it', () => {
  const B = path.join(dir, 'b.wav'), H = path.join(dir, 'h.wav'); run(['-y', '-f', 'lavfi', '-i', 'sine=f=70:d=20:r=48000', B]); run(['-y', '-f', 'lavfi', '-i', 'sine=f=900:d=20:r=48000', H]);
  const m = (file) => musicUnderSpeech([E[0], { file, role: 'music', start: 0 }], D, [{ start: 0, end: 4 }, { start: 6, end: 10 }], run, undefined, { phone: true });
  const bass = m(B), mid = m(H); expect(Math.abs(bass.under - 13)).toBeLessThan(2); expect(bass.phoneUnder).toBeGreaterThan(20); expect(Math.abs(mid.under - 17)).toBeLessThan(2); expect(mid.phoneUnder).toBeLessThan(20);
}, 60000);

const FX = path.join(dir, 'fx.wav');
test('effects go through one bus, once, with their sting taken off; one effect or many, with voice and music or alone', () => {
  run(['-y', '-f', 'lavfi', '-i', 'sine=f=3600:d=1:r=48000', '-af', 'volume=0.2', FX]);
  for (const entries of [[{ file: FX, role: 'sfx', start: 1 }], [...E, { file: FX, role: 'sfx', start: 1 }, { file: FX, role: 'sfx', start: 5 }]]) { const f = buildAudio(entries, D).filter; expect(f.split(SFX_BUS).length).toBe(2); expect(f).toContain('[sfxraw]'); expect(f.split('[sfx]').length).toBe(3); }
  expect(buildAudio(E, D).filter).not.toContain('sfxraw'); for (const stem of ['voice', 'music']) expect(buildAudio([...E, { file: FX, role: 'sfx', start: 1 }], D, { stem }).filter).not.toContain(SFX_BUS);
  expect(buildAudio(E, D).filter).toContain(`ratio=${DUCK_RATIO}:attack=120:release=900:knee=6`);
});
test('the build of a real recording stays: 12 dB louder in the track is at least 7 dB louder in the mix', () => {
  const B = path.join(dir, 'build.wav'); run(['-y', '-f', 'lavfi', '-i', 'sine=f=440:d=40:r=48000', '-af', "volume='if(lt(t,20),0.15,0.6)':eval=frame", B]);
  const long = [{ file: V, role: 'voice', start: 0 }, { file: B, role: 'music', start: 0 }], a = buildAudio(long, 40, { loudnorm: false, levels: { voice: -20, music: { 1: -20 }, trim: {} } }), f = path.join(dir, 'built.wav'); run(['-y', '-f', 'lavfi', '-i', 'color=c=black:s=16x16:d=40', ...a.inArgs, '-filter_complex', a.filter, '-map', a.map, f]);
  expect(band(f, 32, 37, music) - band(f, 12, 16, music)).toBeGreaterThan(7);
});
test('music distance in 5 parts and holes: a steady track has none, a drop-out is found where it is, a breath is none', () => {
  const speech = [{ start: 0, end: 4 }, { start: 6, end: 10 }], levels = measureLevels(E, D, run), parts = musicByParts(E, D, speech, levels);
  expect(parts.length).toBe(5); expect(Math.abs(parts[0].under - 15)).toBeLessThan(2.5); expect(parts[4].under).toBe(null); expect(musicHoles(E, D, levels)).toEqual([]);
  const holed = (d) => musicHoles([E[0], { ...E[1], dips: [{ from: 8, to: 8.4, ...d }] }], D, levels); const [h] = holed({ gain: 0.03 }); expect(Math.abs(h.at - 8)).toBeLessThan(0.3); expect(h.depth).toBeGreaterThan(10); expect(holed({ gain: 0.4, edge: 0.2 })).toEqual([]);
});
test('a track that grows a lot never comes closer than 11 dB to the voice', () => {
  const G = path.join(dir, 'grow.wav'), W = path.join(dir, 'w.wav'); run(['-y', '-f', 'lavfi', '-i', 'sine=f=440:d=40:r=48000', '-af', "volume='0.02*pow(10,t/40*1.5)':eval=frame", G]); run(['-y', '-stream_loop', '3', '-i', V, '-t', '40', W]);
  const e = [{ file: W, role: 'voice', start: 0 }, { file: G, role: 'music', start: 0 }], speech = [0, 10, 20, 30].flatMap((x) => [{ start: x, end: x + 4 }, { start: x + 6, end: x + 10 }]), p = musicByParts(e, 40, speech, measureLevels(e, 40, run)).map((x) => x.under);
  expect(Math.min(...p)).toBeGreaterThan(8.4); expect(p[0]).toBeGreaterThan(p[4] + 3);
}, 60000);
