/**
 * Pure audio cleanup steps for clean_audio: rumble high-pass, RNNoise noise
 * removal (48 kHz, 480-sample frames) and speech-level loudness. The RNNoise
 * frame function is passed in, so this file runs in Node tests and the browser.
 */

export const RNNOISE_RATE = 48000;
export const RNNOISE_FRAME = 480;

/** Denoises one frame in place (samples scaled to 16-bit range) and returns voice probability 0-1. */
export type FrameDenoiser = (frame: Float32Array) => number;

export interface CleanAudioOptions {
  /** 0-1: how much of the cleaned sound to use (1 = all; 0.7 keeps a little room tone). */
  strength?: number;
  /** Cut low rumble (AC hum, wind, traffic) below this frequency, Hz. 0 = off. */
  highPassHz?: number;
  /** Bring speech to a steady level. */
  normalize?: boolean;
  /** Target speech level in dBFS (RMS of voiced frames). -20 suits YouTube/Reels. */
  targetDb?: number;
}

export interface CleanAudioStats {
  /** Level of the quiet (non-speech) parts before and after, dBFS. Lower is cleaner. */
  noiseFloorBeforeDb: number;
  noiseFloorAfterDb: number;
  /** Level of the speech parts before and after, dBFS. */
  speechBeforeDb: number;
  speechAfterDb: number;
  /** Share of the sound where a voice was heard, 0-1. */
  speechShare: number;
  gainDb: number;
}

export const DEFAULT_CLEAN_OPTIONS: Required<CleanAudioOptions> = {
  strength: 1,
  highPassHz: 80,
  normalize: true,
  targetDb: -20,
};

const SILENCE_DB = -120;
export const NOISE_FLOOR_MIN_DB = -90;

export function toDb(rms: number): number {
  return rms > 1e-6 ? 20 * Math.log10(rms) : SILENCE_DB;
}

/** Second-order Butterworth high-pass (RBJ biquad), applied in place. */
export function highPass(samples: Float32Array, sampleRate: number, cutoffHz: number): Float32Array {
  if (!(cutoffHz > 0) || cutoffHz >= sampleRate / 2) return samples;
  const w0 = (2 * Math.PI * cutoffHz) / sampleRate;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * Math.SQRT1_2);
  const a0 = 1 + alpha;
  const b0 = (1 + cos) / 2 / a0;
  const b1 = -(1 + cos) / a0;
  const b2 = b0;
  const a1 = (-2 * cos) / a0;
  const a2 = (1 - alpha) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < samples.length; i++) {
    const x0 = samples[i];
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x0; y2 = y1; y1 = y0;
    samples[i] = y0;
  }
  return samples;
}

/** Linear resampler (used only when the browser could not decode at 48 kHz). */
export function resampleLinear(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate) return input;
  const outLen = Math.max(1, Math.round((input.length * toRate) / fromRate));
  const out = new Float32Array(outLen);
  const step = fromRate / toRate;
  for (let i = 0; i < outLen; i++) {
    const pos = i * step;
    const i0 = Math.floor(pos);
    const i1 = Math.min(input.length - 1, i0 + 1);
    const f = pos - i0;
    out[i] = (input[Math.min(i0, input.length - 1)] ?? 0) * (1 - f) + (input[i1] ?? 0) * f;
  }
  return out;
}

function frameRms(a: Float32Array, start: number, end: number): number {
  let s = 0;
  for (let i = start; i < end; i++) s += a[i] * a[i];
  return Math.sqrt(s / Math.max(1, end - start));
}

/** RMS over the frames picked by `use`, as dBFS. */
function levelDb(a: Float32Array, frames: boolean[]): number {
  let s = 0;
  let n = 0;
  for (let f = 0; f < frames.length; f++) {
    if (!frames[f]) continue;
    const start = f * RNNOISE_FRAME;
    const end = Math.min(a.length, start + RNNOISE_FRAME);
    for (let i = start; i < end; i++) s += a[i] * a[i];
    n += end - start;
  }
  return n > 0 ? toDb(Math.sqrt(s / n)) : SILENCE_DB;
}

/** Noise floor: the quietest 20 % of frames, a steady measure even when the voice never stops. */
function noiseFloorDb(a: Float32Array, frames: number): number {
  const levels: number[] = [];
  for (let f = 0; f < frames; f++) {
    const start = f * RNNOISE_FRAME;
    levels.push(frameRms(a, start, Math.min(a.length, start + RNNOISE_FRAME)));
  }
  if (levels.length === 0) return SILENCE_DB;
  levels.sort((x, y) => x - y);
  const q = levels.slice(0, Math.max(1, Math.floor(levels.length * 0.2)));
  // Below -90 dBFS is silence for any listener; a floor keeps the before/after numbers meaningful.
  return Math.max(NOISE_FLOOR_MIN_DB, toDb(Math.sqrt(q.reduce((s, v) => s + v * v, 0) / q.length)));
}

/**
 * Cleans mono 48 kHz audio: high-pass, RNNoise, blend, loudness. Returns new samples
 * (same length) and before/after levels. `denoise` is RNNoise's processFrame.
 */
export function cleanMono48k(
  input: Float32Array,
  denoise: FrameDenoiser,
  options: CleanAudioOptions = {}
): { samples: Float32Array; stats: CleanAudioStats } {
  const o = { ...DEFAULT_CLEAN_OPTIONS, ...options };
  const strength = Math.max(0, Math.min(1, o.strength));
  const frames = Math.ceil(input.length / RNNOISE_FRAME);
  const dry = highPass(Float32Array.from(input), RNNOISE_RATE, o.highPassHz);
  const out = new Float32Array(input.length);
  const voiced: boolean[] = new Array(frames).fill(false);
  const frame = new Float32Array(RNNOISE_FRAME);

  for (let f = 0; f < frames; f++) {
    const start = f * RNNOISE_FRAME;
    frame.fill(0);
    for (let k = 0; k < RNNOISE_FRAME && start + k < dry.length; k++) frame[k] = dry[start + k] * 32768;
    const vad = denoise(frame);
    voiced[f] = vad >= 0.5;
    for (let k = 0; k < RNNOISE_FRAME && start + k < out.length; k++) {
      const wet = frame[k] / 32768;
      out[start + k] = strength * wet + (1 - strength) * dry[start + k];
    }
  }

  const anyVoice = voiced.some(Boolean);
  // With no voice found, measure the whole thing as "speech" so the gain stays sensible.
  const speechFrames = anyVoice ? voiced : voiced.map(() => true);
  const speechBeforeDb = levelDb(input, speechFrames);
  const speechAfterRaw = levelDb(out, speechFrames);

  let gainDb = 0;
  if (o.normalize && speechAfterRaw > SILENCE_DB) {
    gainDb = Math.max(-12, Math.min(24, o.targetDb - speechAfterRaw));
    // Never push peaks past -1 dBFS.
    let peak = 0;
    for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
    if (peak > 0) gainDb = Math.min(gainDb, toDb(0.891) - toDb(peak));
    const g = Math.pow(10, gainDb / 20);
    for (let i = 0; i < out.length; i++) out[i] *= g;
  }

  return {
    samples: out,
    stats: {
      noiseFloorBeforeDb: round1(noiseFloorDb(input, frames)),
      noiseFloorAfterDb: round1(noiseFloorDb(out, frames)),
      speechBeforeDb: round1(speechBeforeDb),
      speechAfterDb: round1(levelDb(out, speechFrames)),
      speechShare: frames > 0 ? Number((voiced.filter(Boolean).length / frames).toFixed(2)) : 0,
      gainDb: round1(gainDb),
    },
  };
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** How much quieter the background got compared with the voice, dB. */
export function snrGainDb(stats: CleanAudioStats): number {
  return round1(stats.speechAfterDb - stats.noiseFloorAfterDb - (stats.speechBeforeDb - stats.noiseFloorBeforeDb));
}

/** Plain-words verdict for Claude to pass on. */
export function describeCleanup(stats: CleanAudioStats): string {
  const drop = snrGainDb(stats);
  if (stats.speechShare < 0.05) {
    return 'Hardly any voice was heard in this sound, so RNNoise mostly removed it. If this is music or effects, undo and leave it alone.';
  }
  if (drop < 3) return 'The sound was already clean; little changed.';
  if (stats.noiseFloorAfterDb <= NOISE_FLOOR_MIN_DB + 1) {
    return `Background noise between words is gone (it was ${Math.round(stats.speechBeforeDb - stats.noiseFloorBeforeDb)} dB below the voice). Listen once: very strong noise can leave the voice slightly thin; then try strength 0.8.`;
  }
  return `Background noise is about ${Math.round(drop)} dB quieter compared with the voice.`;
}
