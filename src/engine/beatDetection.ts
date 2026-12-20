/**
 * Beat detection that runs anywhere (browser or Node): give it mono PCM samples,
 * get back the tempo and the time of every beat. No libraries, no network.
 *
 *   1. Onset strength: how much the loudness rises every 10 ms, with the low end
 *      (kick drums, bass) weighted up because that is where beats usually live.
 *   2. Tempo: autocorrelation of that onset curve, lightly biased towards ~120 BPM
 *      so half/double tempo mistakes are less likely.
 *   3. Beats: the phase that lines a grid of that tempo up with the most onsets,
 *      then each beat nudged to the nearest real onset peak.
 */
import type { ProceduralAudioStyle, TimelineClip } from '../types/studio';

export interface BeatAnalysis {
  bpm: number;
  /** Beat times in seconds from the start of the samples. */
  beats: number[];
  /** 0-1: how clearly periodic the music is. Below ~0.15 the grid is a guess. */
  confidence: number;
  durationSec: number;
}

export interface BeatDetectOptions {
  minBpm?: number;
  maxBpm?: number;
}

const FRAME_SECONDS = 0.01;

/** Mixes channels to mono and lowers the sample rate so analysis stays fast on long songs. */
export function mixdownForAnalysis(
  channels: Float32Array[],
  sampleRate: number,
  targetRate = 11025
): { samples: Float32Array; sampleRate: number } {
  if (channels.length === 0) return { samples: new Float32Array(0), sampleRate };
  const factor = Math.max(1, Math.floor(sampleRate / targetRate));
  const length = Math.floor(channels[0].length / factor);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    let sum = 0;
    for (let j = 0; j < factor; j++) {
      const idx = i * factor + j;
      for (const ch of channels) sum += ch[idx] || 0;
    }
    out[i] = sum / (factor * channels.length);
  }
  return { samples: out, sampleRate: sampleRate / factor };
}

/** Onset strength per 10 ms frame. Exported for tests. */
export function onsetEnvelope(samples: Float32Array, sampleRate: number): { envelope: Float32Array; frameRate: number } {
  const hop = Math.max(1, Math.round(sampleRate * FRAME_SECONDS));
  const frames = Math.floor(samples.length / hop);
  const frameRate = sampleRate / hop;
  const full = new Float32Array(frames);
  const low = new Float32Array(frames);

  // One-pole low-pass at ~160 Hz isolates kicks and bass.
  const alpha = 1 - Math.exp((-2 * Math.PI * 160) / sampleRate);
  let lp = 0;
  for (let f = 0; f < frames; f++) {
    let sumFull = 0;
    let sumLow = 0;
    for (let j = 0; j < hop; j++) {
      const s = samples[f * hop + j];
      lp += alpha * (s - lp);
      sumFull += s * s;
      sumLow += lp * lp;
    }
    full[f] = Math.sqrt(sumFull / hop);
    low[f] = Math.sqrt(sumLow / hop);
  }

  const raw = new Float32Array(frames);
  for (let f = 1; f < frames; f++) {
    raw[f] = Math.max(0, full[f] - full[f - 1]) + 1.5 * Math.max(0, low[f] - low[f - 1]);
  }

  // Remove the slow-moving average so loud sections do not drown out quiet ones.
  const win = Math.max(1, Math.round(frameRate * 0.25));
  const envelope = new Float32Array(frames);
  let acc = 0;
  for (let f = 0; f < frames; f++) {
    acc += raw[f];
    if (f - 2 * win - 1 >= 0) acc -= raw[f - 2 * win - 1];
    const count = Math.min(f + 1, 2 * win + 1);
    const center = f - win;
    if (center >= 0) envelope[center] = Math.max(0, raw[center] - acc / count);
  }
  let max = 0;
  for (let f = 0; f < frames; f++) if (envelope[f] > max) max = envelope[f];
  if (max > 0) for (let f = 0; f < frames; f++) envelope[f] /= max;
  return { envelope, frameRate };
}

export function detectBeats(samples: Float32Array, sampleRate: number, opts: BeatDetectOptions = {}): BeatAnalysis {
  const durationSec = samples.length / sampleRate;
  const minBpm = Math.max(40, opts.minBpm ?? 70);
  const maxBpm = Math.min(240, Math.max(minBpm + 10, opts.maxBpm ?? 180));
  const empty: BeatAnalysis = { bpm: 0, beats: [], confidence: 0, durationSec };
  if (durationSec < 2) return empty;

  const { envelope, frameRate } = onsetEnvelope(samples, sampleRate);
  const n = envelope.length;
  const minLag = Math.max(2, Math.floor((60 / maxBpm) * frameRate));
  const maxLag = Math.min(n - 1, Math.ceil((60 / minBpm) * frameRate));
  if (maxLag <= minLag) return empty;

  let energy = 0;
  for (let i = 0; i < n; i++) energy += envelope[i] * envelope[i];
  if (energy <= 1e-9) return empty;

  const acf = new Float32Array(maxLag + 2);
  for (let lag = minLag - 1; lag <= maxLag + 1 && lag < n; lag++) {
    let s = 0;
    for (let i = lag; i < n; i++) s += envelope[i] * envelope[i - lag];
    acf[lag] = s / (n - lag);
  }

  let bestLag = minLag;
  let bestScore = -Infinity;
  for (let lag = minLag; lag <= maxLag; lag++) {
    const bpm = (60 * frameRate) / lag;
    const octaves = Math.log2(bpm / 120);
    const weight = Math.exp(-0.5 * (octaves / 0.9) ** 2);
    const score = acf[lag] * (0.6 + 0.4 * weight);
    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
    }
  }

  // Parabolic interpolation for a fractional period.
  const y0 = acf[bestLag - 1] ?? 0;
  const y1 = acf[bestLag];
  const y2 = acf[bestLag + 1] ?? 0;
  const denom = y0 - 2 * y1 + y2;
  const shift = denom !== 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (y0 - y2)) / denom)) : 0;
  const period = bestLag + shift;
  const confidence = Math.max(0, Math.min(1, y1 / (energy / n)));

  // Phase: which offset puts the most onset energy on the grid.
  let bestPhase = 0;
  let bestPhaseScore = -Infinity;
  for (let p = 0; p < Math.ceil(period); p++) {
    let s = 0;
    for (let pos = p; pos < n; pos += period) s += envelope[Math.round(pos)] ?? 0;
    if (s > bestPhaseScore) {
      bestPhaseScore = s;
      bestPhase = p;
    }
  }

  const radius = Math.max(1, Math.round(period * 0.1));
  const beats: number[] = [];
  for (let pos = bestPhase; pos < n; pos += period) {
    const center = Math.round(pos);
    let peak = center;
    let peakVal = envelope[center] ?? 0;
    for (let k = center - radius; k <= center + radius; k++) {
      if (k >= 0 && k < n && envelope[k] > peakVal) {
        peakVal = envelope[k];
        peak = k;
      }
    }
    const t = peakVal > 0.05 ? peak / frameRate : pos / frameRate;
    if (beats.length === 0 || t - beats[beats.length - 1] > (period / frameRate) * 0.5) {
      beats.push(Number(t.toFixed(3)));
    }
  }

  return {
    bpm: Number(((60 * frameRate) / period).toFixed(1)),
    beats,
    confidence: Number(confidence.toFixed(3)),
    durationSec: Number(durationSec.toFixed(3)),
  };
}

/** Beat step (seconds) of the built-in procedural music; must match exportPlan's mix. */
export function proceduralBeatStep(style: ProceduralAudioStyle): number {
  return style === 'lofi-beat' ? 0.5 : style === 'taiko-hit' ? 0.85 : 0.75;
}

/** Beats of built-in procedural music are an exact grid on the timeline. */
export function proceduralBeatTimes(clip: TimelineClip, style: ProceduralAudioStyle): number[] {
  const step = proceduralBeatStep(style);
  const out: number[] = [];
  const first = Math.ceil(clip.startTime / step - 1e-9);
  for (let k = first; k * step <= clip.startTime + clip.duration + 1e-9; k++) {
    out.push(Number((k * step).toFixed(3)));
  }
  return out;
}

/** Converts beat times inside an audio source into timeline times for a clip that plays it. */
export function sourceBeatsToTimeline(sourceBeats: number[], clip: TimelineClip): number[] {
  const speed = Math.max(0.25, clip.speed || 1);
  const from = clip.mediaOffset;
  const to = clip.mediaOffset + clip.duration * speed;
  return sourceBeats
    .filter((b) => b >= from - 1e-6 && b <= to + 1e-6)
    .map((b) => Number((clip.startTime + (b - from) / speed).toFixed(3)));
}
