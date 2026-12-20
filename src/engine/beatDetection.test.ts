import test from 'node:test';
import assert from 'node:assert/strict';
import { detectBeats, mixdownForAnalysis, proceduralBeatStep, proceduralBeatTimes, sourceBeatsToTimeline } from './beatDetection';
import { proceduralStepSeconds } from './exportPlan';
import type { TimelineClip } from '../types/studio';

/** Synthetic track: a kick-like thump on every beat, a quieter hat between, and some noise. */
function drumLoop(bpm: number, seconds: number, sampleRate = 11025, offset = 0.2, seed = 7) {
  const out = new Float32Array(Math.floor(seconds * sampleRate));
  let s = seed;
  const rand = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648) * 2 - 1;
  for (let i = 0; i < out.length; i++) out[i] = rand() * 0.02;
  const period = 60 / bpm;
  for (let t = offset; t < seconds; t += period) {
    const start = Math.floor(t * sampleRate);
    for (let j = 0; j < sampleRate * 0.15 && start + j < out.length; j++) {
      const tt = j / sampleRate;
      out[start + j] += Math.sin(2 * Math.PI * 60 * tt) * Math.exp(-tt * 25) * 0.9;
    }
    const hat = Math.floor((t + period / 2) * sampleRate);
    for (let j = 0; j < sampleRate * 0.03 && hat + j < out.length; j++) out[hat + j] += rand() * 0.15 * Math.exp(-j / (sampleRate * 0.01));
  }
  return out;
}

for (const bpm of [92, 120, 140]) {
  test(`detectBeats finds ${bpm} BPM and lands beats on the kicks`, () => {
    const sr = 11025;
    const offset = 0.2;
    const res = detectBeats(drumLoop(bpm, 20, sr, offset), sr);
    assert.ok(Math.abs(res.bpm - bpm) < 2, `bpm ${res.bpm}`);
    const period = 60 / bpm;
    const expected = Math.floor((20 - offset) / period) + 1;
    assert.ok(Math.abs(res.beats.length - expected) <= 2, `beats ${res.beats.length} vs ${expected}`);
    for (const b of res.beats.slice(1, -1)) {
      const phase = (((b - offset) % period) + period) % period;
      const err = Math.min(phase, period - phase);
      assert.ok(err < 0.04, `beat ${b} off grid by ${err.toFixed(3)} s`);
    }
    assert.ok(res.confidence > 0.15, `confidence ${res.confidence}`);
  });
}

test('detectBeats returns nothing for silence or very short audio', () => {
  assert.deepEqual(detectBeats(new Float32Array(11025 * 5), 11025).beats, []);
  assert.deepEqual(detectBeats(new Float32Array(1000), 11025).beats, []);
});

test('mixdownForAnalysis averages channels and lowers the sample rate', () => {
  const a = new Float32Array(44100).fill(1);
  const b = new Float32Array(44100).fill(0);
  const { samples, sampleRate } = mixdownForAnalysis([a, b], 44100);
  assert.equal(sampleRate, 11025);
  assert.equal(samples.length, 11025);
  assert.ok(Math.abs(samples[100] - 0.5) < 1e-6);
});

const clip = (over: Partial<TimelineClip>): TimelineClip =>
  ({ id: 'a', trackId: 't', name: 'm', kind: 'audio', startTime: 0, duration: 10, mediaOffset: 0, sourceDuration: 30, speed: 1, ...over }) as TimelineClip;

test('sourceBeatsToTimeline shifts by clip start, media offset and speed, and drops beats outside the clip', () => {
  const beats = [0, 1, 2, 3, 4, 5, 6];
  assert.deepEqual(sourceBeatsToTimeline(beats, clip({ startTime: 10, mediaOffset: 2, duration: 2 })), [10, 11, 12]);
  assert.deepEqual(sourceBeatsToTimeline(beats, clip({ startTime: 0, mediaOffset: 0, duration: 2, speed: 2 })), [0, 0.5, 1, 1.5, 2]);
});

test('procedural beat grid matches the export mix', () => {
  for (const style of ['shrine-koto', 'lofi-beat', 'taiko-hit', 'wind-chime'] as const) {
    assert.equal(proceduralBeatStep(style), proceduralStepSeconds(style));
  }
  assert.deepEqual(proceduralBeatTimes(clip({ startTime: 0.9, duration: 1.2 }), 'lofi-beat'), [1, 1.5, 2]);
});
