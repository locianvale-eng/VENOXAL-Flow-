import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialProject, createInitialAssets } from '../initialProject';
import type { MediaAsset, StudioProject, TimelineClip } from '../../types/studio';
import { cleanMono48k, describeCleanup, highPass, resampleLinear, RNNOISE_FRAME, RNNOISE_RATE, snrGainDb, toDb } from './cleanAudio';
import { applyCleanedSound, CLEAN_TRACK_LABEL, companionId, pickCleanTargets } from './cleanProject';

function rng(seed = 7) {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return (s / 0xffffffff) * 2 - 1;
  };
}

function rms(a: Float32Array, s = 0, e = a.length) {
  let q = 0;
  for (let i = s; i < e; i++) q += a[i] * a[i];
  return Math.sqrt(q / (e - s));
}

test('highPass removes a 30 Hz rumble and keeps a 1 kHz tone', () => {
  const n = RNNOISE_RATE;
  const low = new Float32Array(n).map((_, i) => Math.sin((2 * Math.PI * 30 * i) / RNNOISE_RATE));
  const mid = new Float32Array(n).map((_, i) => Math.sin((2 * Math.PI * 1000 * i) / RNNOISE_RATE));
  assert.ok(rms(highPass(low, RNNOISE_RATE, 80), n / 2) < 0.2 * rms(low.map((_, i) => Math.sin((2 * Math.PI * 30 * i) / RNNOISE_RATE))));
  assert.ok(rms(highPass(mid, RNNOISE_RATE, 80), n / 2) > 0.65);
});

test('resampleLinear keeps length and pitch', () => {
  const src = new Float32Array(44100).map((_, i) => Math.sin((2 * Math.PI * 440 * i) / 44100));
  const out = resampleLinear(src, 44100, RNNOISE_RATE);
  assert.equal(out.length, RNNOISE_RATE);
  // Zero crossings ≈ 2 × 440 per second.
  let z = 0;
  for (let i = 1; i < out.length; i++) if (out[i - 1] < 0 !== out[i] < 0) z++;
  assert.ok(Math.abs(z - 880) < 4);
});

test('cleanMono48k: denoised quiet parts, speech level to target, peaks safe', () => {
  const r = rng();
  const n = RNNOISE_RATE * 2;
  const input = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / RNNOISE_RATE;
    const speech = t > 0.5 && t < 1.5 ? 0.05 * Math.sin(2 * Math.PI * 300 * t) : 0;
    input[i] = speech + 0.01 * r();
  }
  // Stand-in for RNNoise: loud frames are "voice" and pass, quiet frames are cut to 5 %.
  const fake = (frame: Float32Array) => {
    let q = 0;
    for (const v of frame) q += v * v;
    const level = Math.sqrt(q / frame.length) / 32768;
    const voice = level > 0.02;
    if (!voice) for (let k = 0; k < frame.length; k++) frame[k] *= 0.05;
    return voice ? 0.95 : 0.02;
  };
  const { samples, stats } = cleanMono48k(input, fake, { targetDb: -20 });
  assert.equal(samples.length, n);
  assert.ok(Math.abs(stats.speechAfterDb - -20) < 0.6, `speech at ${stats.speechAfterDb}`);
  assert.ok(stats.noiseFloorAfterDb < stats.noiseFloorBeforeDb, 'quieter background');
  assert.ok(snrGainDb(stats) > 20, `snr gain ${snrGainDb(stats)}`);
  assert.ok(stats.speechShare > 0.4 && stats.speechShare < 0.6);
  let peak = 0;
  for (const v of samples) peak = Math.max(peak, Math.abs(v));
  assert.ok(toDb(peak) <= -0.9);
  assert.match(describeCleanup(stats), /dB quieter/);
});

test('strength 0 keeps the (high-passed) original; no voice gives a warning', () => {
  const r = rng(3);
  const input = new Float32Array(RNNOISE_FRAME * 50).map(() => 0.02 * r());
  const silent = (frame: Float32Array) => {
    frame.fill(0);
    return 0;
  };
  const kept = cleanMono48k(input, silent, { strength: 0, normalize: false, highPassHz: 0 });
  assert.deepEqual(Array.from(kept.samples.slice(0, 10)), Array.from(input.slice(0, 10)));
  const gone = cleanMono48k(input, silent, {});
  assert.equal(gone.stats.speechShare, 0);
  assert.match(describeCleanup(gone.stats), /Hardly any voice/);
});

test('real RNNoise (wasm) removes steady hiss', async () => {
  (globalThis as unknown as { window: unknown }).window ??= globalThis;
  const { Rnnoise } = await import('@shiguredo/rnnoise-wasm');
  const rn = await Rnnoise.load();
  const state = rn.createDenoiseState();
  assert.equal(rn.frameSize, RNNOISE_FRAME);
  const r = rng(11);
  const input = new Float32Array(RNNOISE_RATE).map(() => 0.05 * r());
  const { stats } = cleanMono48k(input, (f) => state.processFrame(f), { normalize: false });
  state.destroy();
  assert.ok(stats.noiseFloorBeforeDb - stats.noiseFloorAfterDb > 20, JSON.stringify(stats));
});

function withVideo(p: StudioProject, extra: Partial<TimelineClip> = {}): { project: StudioProject; assets: Record<string, MediaAsset> } {
  const assets: Record<string, MediaAsset> = {
    ...createInitialAssets(),
    cam: { id: 'cam', name: 'cam.mp4', kind: 'video', objectUrl: 'blob:cam', duration: 30 },
    mic: { id: 'mic', name: 'mic.wav', kind: 'audio', objectUrl: 'blob:mic', duration: 30 },
  };
  const project = {
    ...p,
    tracks: p.tracks.map((t) => {
      if (t.type === 'video') return { ...t, clips: [...t.clips, { ...t.clips[0], id: 'v1', assetId: 'cam', startTime: 18, duration: 6, mediaOffset: 4, speed: 1.5, keyframes: [], ...extra }] };
      if (t.type === 'audio') return { ...t, clips: [...t.clips, { ...t.clips[0], id: 'a1', assetId: 'mic', startTime: 2, duration: 5 }] };
      return t;
    }),
  };
  return { project, assets };
}

test('pickCleanTargets: default is real video clips; named clips are checked', () => {
  const { project, assets } = withVideo(createInitialProject());
  const def = pickCleanTargets(project, assets, undefined);
  assert.deepEqual(def.targets.map((t) => t.clip.id), ['v1'], 'the procedural shrine has no sound');
  const named = pickCleanTargets(project, assets, ['a1', 'clip_text_ronin', 'nope', 'clip_main_shrine'], (id) => (id === 'mic' ? 'mic' : id));
  assert.deepEqual(named.targets.map((t) => t.clip.id), ['a1']);
  assert.deepEqual(named.skipped.map((s) => s.clipId), ['clip_text_ronin', 'nope', 'clip_main_shrine']);
  const muted = withVideo(createInitialProject(), { muted: true });
  assert.deepEqual(pickCleanTargets(muted.project, muted.assets, undefined).targets, [], 'a muted video stays silent');
});

test('applyCleanedSound mutes the video and adds a matching clean clip; again replaces it', () => {
  const { project } = withVideo(createInitialProject());
  const once = applyCleanedSound(project, [{ clipId: 'v1', assetId: 'clean1', durationSec: 30 }, { clipId: 'a1', assetId: 'clean2', durationSec: 30 }], 's');
  const all = once.tracks.flatMap((t) => t.clips);
  const video = all.find((c) => c.id === 'v1')!;
  const comp = all.find((c) => c.id === companionId('v1'))!;
  assert.equal(video.muted, true);
  assert.deepEqual([comp.startTime, comp.duration, comp.mediaOffset, comp.speed, comp.assetId, comp.kind], [18, 6, 4, 1.5, 'clean1', 'audio']);
  assert.equal(once.tracks.find((t) => t.id === comp.trackId)!.label, CLEAN_TRACK_LABEL);
  assert.equal(all.find((c) => c.id === 'a1')!.assetId, 'clean2');

  // The muted video is still picked again (it has a clean copy), and the copy is replaced.
  const again = pickCleanTargets(once, { cam: { id: 'cam', name: 'c', kind: 'video', objectUrl: 'x', duration: 30 } }, undefined);
  assert.deepEqual(again.targets.map((t) => t.clip.id), ['v1']);
  const tweaked = { ...once, tracks: once.tracks.map((t) => ({ ...t, clips: t.clips.map((c) => (c.id === comp.id ? { ...c, volume: 0.7 } : c)) })) };
  const twice = applyCleanedSound(tweaked, [{ clipId: 'v1', assetId: 'clean3', durationSec: 30 }], 's2');
  const comps = twice.tracks.flatMap((t) => t.clips).filter((c) => c.id === companionId('v1'));
  assert.equal(comps.length, 1);
  assert.equal(comps[0].assetId, 'clean3');
  assert.equal(comps[0].volume, 0.7, 'keeps the level set on the clean copy');
  assert.equal(twice.tracks.filter((t) => t.label === CLEAN_TRACK_LABEL).length, 1);
});
