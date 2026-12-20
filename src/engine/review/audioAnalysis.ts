/**
 * Measures a mixed-down soundtrack so Claude can "hear" problems without
 * playing it: overall level, peaks, clipping, silent stretches and a loudness
 * curve. Pure (takes raw sample arrays), so it is unit tested.
 */

export interface TimeRange {
  start: number;
  end: number;
}

export interface AudioWindow {
  time: number;
  /** RMS level in dBFS (-100 for digital silence). */
  rmsDb: number;
  /** Peak level in dBFS. */
  peakDb: number;
}

export interface AudioReport {
  durationSec: number;
  sampleRate: number;
  channels: number;
  peakDb: number;
  /** Mean RMS over non-silent windows, dBFS. A rough stand-in for loudness. */
  averageRmsDb: number;
  /** Approximate integrated loudness (gated RMS, not K-weighted), LUFS-like. */
  approxLufs: number;
  clippedSamples: number;
  clippedRanges: TimeRange[];
  silentRanges: TimeRange[];
  /** Loudness curve, one entry per window. */
  windows: AudioWindow[];
  windowSec: number;
}

export interface AudioAnalysisOptions {
  windowSec?: number;
  /** Below this RMS (dBFS) a window counts as silent. */
  silenceDb?: number;
  /** Silent stretches shorter than this are ignored. */
  minSilenceSec?: number;
  /** |sample| at or above this counts as clipped. */
  clipThreshold?: number;
}

const toDb = (v: number) => (v <= 1e-5 ? -100 : 20 * Math.log10(v));
const round = (n: number, d = 2) => Number(n.toFixed(d));

function mergeRanges(ranges: TimeRange[], joinGap: number): TimeRange[] {
  const out: TimeRange[] = [];
  for (const r of ranges) {
    const last = out[out.length - 1];
    if (last && r.start - last.end <= joinGap) last.end = Math.max(last.end, r.end);
    else out.push({ ...r });
  }
  return out;
}

export function analyzeAudio(
  channelData: Float32Array[],
  sampleRate: number,
  options: AudioAnalysisOptions = {}
): AudioReport {
  const windowSec = options.windowSec ?? 0.1;
  const silenceDb = options.silenceDb ?? -50;
  const minSilenceSec = options.minSilenceSec ?? 0.8;
  const clipThreshold = options.clipThreshold ?? 0.995;
  const channels = channelData.length;
  const length = channels > 0 ? channelData[0].length : 0;
  const win = Math.max(1, Math.round(windowSec * sampleRate));

  const windows: AudioWindow[] = [];
  const clipped: TimeRange[] = [];
  let clippedSamples = 0;
  let peak = 0;

  for (let start = 0; start < length; start += win) {
    const end = Math.min(length, start + win);
    let sumSq = 0;
    let wPeak = 0;
    let wClipped = 0;
    for (let c = 0; c < channels; c++) {
      const data = channelData[c];
      for (let i = start; i < end; i++) {
        const v = data[i];
        const a = v < 0 ? -v : v;
        sumSq += v * v;
        if (a > wPeak) wPeak = a;
        if (a >= clipThreshold) wClipped++;
      }
    }
    const n = (end - start) * Math.max(1, channels);
    const t = start / sampleRate;
    windows.push({ time: round(t, 3), rmsDb: round(toDb(Math.sqrt(sumSq / n)), 1), peakDb: round(toDb(wPeak), 1) });
    if (wPeak > peak) peak = wPeak;
    if (wClipped > 0) {
      clippedSamples += wClipped;
      clipped.push({ start: t, end: end / sampleRate });
    }
  }

  const silentRaw: TimeRange[] = windows
    .filter((w) => w.rmsDb < silenceDb)
    .map((w) => ({ start: w.time, end: Math.min(length / sampleRate, w.time + windowSec) }));
  const silentRanges = mergeRanges(silentRaw, windowSec * 0.5)
    .filter((r) => r.end - r.start >= minSilenceSec)
    .map((r) => ({ start: round(r.start), end: round(r.end) }));

  const loud = windows.filter((w) => w.rmsDb >= silenceDb);
  const averageRmsDb = loud.length ? toDb(Math.sqrt(loud.reduce((s, w) => s + Math.pow(10, w.rmsDb / 10), 0) / loud.length)) : -100;
  // Gated mean (EBU-style relative gate of -10 dB, absolute gate -70) on window powers.
  const abs = windows.filter((w) => w.rmsDb > -70);
  const ungated = abs.length ? 10 * Math.log10(abs.reduce((s, w) => s + Math.pow(10, w.rmsDb / 10), 0) / abs.length) : -100;
  const gated = abs.filter((w) => w.rmsDb > ungated - 10);
  const gatedDb = gated.length ? 10 * Math.log10(gated.reduce((s, w) => s + Math.pow(10, w.rmsDb / 10), 0) / gated.length) : -100;
  // RMS of a full-scale sine is -3 dBFS and reads as about -3 LUFS; for speech and music without K-weighting this is close enough to flag "too quiet / too loud".
  const approxLufs = gatedDb <= -100 ? -100 : gatedDb;

  return {
    durationSec: round(length / sampleRate, 3),
    sampleRate,
    channels,
    peakDb: round(toDb(peak), 1),
    averageRmsDb: round(averageRmsDb, 1),
    approxLufs: round(approxLufs, 1),
    clippedSamples,
    clippedRanges: mergeRanges(clipped, windowSec).map((r) => ({ start: round(r.start), end: round(r.end) })),
    silentRanges,
    windows,
    windowSec,
  };
}

/** Mono, resampled by linear interpolation. Whisper wants 16 kHz mono. */
export function downmixAndResample(channelData: Float32Array[], fromRate: number, toRate = 16_000): Float32Array {
  const channels = channelData.length;
  if (channels === 0) return new Float32Array(0);
  const length = channelData[0].length;
  const mono = new Float32Array(length);
  for (let c = 0; c < channels; c++) {
    const d = channelData[c];
    for (let i = 0; i < length; i++) mono[i] += d[i] / channels;
  }
  if (fromRate === toRate) return mono;
  const ratio = fromRate / toRate;
  const outLen = Math.floor(length / ratio);
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const i1 = Math.min(length - 1, i0 + 1);
    const f = pos - i0;
    out[i] = mono[i0] * (1 - f) + mono[i1] * f;
  }
  return out;
}

/** Shrinks the loudness curve to at most `points` entries for a compact text answer. */
export function summarizeCurve(windows: AudioWindow[], points: number): AudioWindow[] {
  if (windows.length <= points) return windows;
  const step = windows.length / points;
  const out: AudioWindow[] = [];
  for (let i = 0; i < points; i++) {
    const slice = windows.slice(Math.floor(i * step), Math.floor((i + 1) * step));
    const power = slice.reduce((s, w) => s + Math.pow(10, w.rmsDb / 10), 0) / slice.length;
    out.push({
      time: slice[0].time,
      rmsDb: round(power > 0 ? 10 * Math.log10(power) : -100, 1),
      peakDb: Math.max(...slice.map((w) => w.peakDb)),
    });
  }
  return out;
}
