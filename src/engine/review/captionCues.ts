/**
 * Turns a speech transcript (words or segments with timestamps) into readable
 * caption cues, and puts them on the timeline as text clips.
 *
 * Pure and browser/server safe, so it is unit tested. The speech recognition
 * itself lives in speechToText.ts (browser only).
 */
import type { AspectRatioOption, StudioProject, TextStyle, TimelineClip } from '../../types/studio';
import { computeProjectDuration, createTrack, SPEED_CURVE_PRESETS } from '../timelineEngine';

export interface TranscriptWord {
  text: string;
  start: number;
  end: number;
}

/** One recognised chunk, as Whisper returns it: [start, end] (end may be null on the last chunk). */
export interface TranscriptChunk {
  text: string;
  timestamp: [number, number | null];
}

export interface CaptionCue {
  start: number;
  end: number;
  /** Lines joined with "\n". */
  text: string;
}

export interface CueOptions {
  /** Characters per line before wrapping. */
  maxCharsPerLine: number;
  /** Lines per cue (1 or 2). */
  maxLines: number;
  /** Longest a cue may stay on screen. */
  maxDuration: number;
  /** Shortest a cue may stay on screen (extended into the gap after it when possible). */
  minDuration: number;
  /** A pause longer than this between words starts a new cue. */
  pauseGap: number;
}

export const AUTO_CAPTION_ID_PREFIX = 'clip_autocap_';

/** Characters per line that fit comfortably at the default caption size. */
export function defaultCharsPerLine(aspect: AspectRatioOption): number {
  switch (aspect) {
    case '9:16':
      return 24;
    case '1:1':
      return 30;
    default:
      return 40;
  }
}

export function defaultCueOptions(aspect: AspectRatioOption): CueOptions {
  return { maxCharsPerLine: defaultCharsPerLine(aspect), maxLines: 2, maxDuration: 5, minDuration: 0.8, pauseGap: 0.7 };
}

const round = (n: number, d = 3) => Number(n.toFixed(d));
const cleanWord = (w: string) => w.replace(/\s+/g, ' ').trim();

/**
 * Splits chunk-level timestamps into word-level ones, sharing each chunk's time
 * by character count. Used when the model only gave segment timestamps.
 */
export function chunksToWords(chunks: TranscriptChunk[], totalDuration?: number): TranscriptWord[] {
  const words: TranscriptWord[] = [];
  chunks.forEach((chunk, i) => {
    const start = Math.max(0, chunk.timestamp[0] ?? 0);
    let end = chunk.timestamp[1];
    if (end == null || !Number.isFinite(end) || end <= start) {
      const next = chunks[i + 1]?.timestamp[0];
      end = next != null && next > start ? next : (totalDuration ?? start + 2);
    }
    const parts = chunk.text.split(/\s+/).map(cleanWord).filter(Boolean);
    if (parts.length === 0) return;
    // Word chunks (return_timestamps: 'word') are already one word each.
    if (parts.length === 1) {
      words.push({ text: parts[0], start, end });
      return;
    }
    const weights = parts.map((p) => p.length + 1);
    const total = weights.reduce((a, b) => a + b, 0);
    let t = start;
    parts.forEach((p, k) => {
      const d = ((end as number) - start) * (weights[k] / total);
      words.push({ text: p, start: t, end: t + d });
      t += d;
    });
  });
  return words.sort((a, b) => a.start - b.start);
}

/** Greedy word wrap. A single word longer than the line stays on its own line. */
export function wrapLines(words: string[], maxChars: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    if (!line) line = w;
    else if (line.length + 1 + w.length <= maxChars) line += ` ${w}`;
    else {
      lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines;
}

const endsSentence = (w: string) => /[.!?।…]["')\]]?$/.test(w);

/** Groups words into cues that fit the line limits, break on pauses and sentence ends, and are not too fast to read. */
export function buildCaptionCues(words: TranscriptWord[], options: CueOptions): CaptionCue[] {
  const maxChars = options.maxCharsPerLine * options.maxLines;
  const cues: CaptionCue[] = [];
  let group: TranscriptWord[] = [];

  const flush = () => {
    if (group.length === 0) return;
    const lines = wrapLines(
      group.map((w) => w.text),
      options.maxCharsPerLine
    );
    cues.push({ start: group[0].start, end: group[group.length - 1].end, text: lines.join('\n') });
    group = [];
  };

  for (const word of words) {
    const text = cleanWord(word.text);
    if (!text) continue;
    const w = { ...word, text };
    if (group.length > 0) {
      const last = group[group.length - 1];
      const joined = [...group.map((g) => g.text), text].join(' ');
      const tooLong = joined.length > maxChars || wrapLines([...group.map((g) => g.text), text], options.maxCharsPerLine).length > options.maxLines;
      const tooSlow = w.end - group[0].start > options.maxDuration;
      const paused = w.start - last.end > options.pauseGap;
      const sentenceDone = endsSentence(last.text) && joined.length > maxChars * 0.4;
      if (tooLong || tooSlow || paused || sentenceDone) flush();
    }
    group.push(w);
  }
  flush();

  // Minimum duration, no overlaps, rounded times.
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i];
    const nextStart = cues[i + 1]?.start ?? Number.POSITIVE_INFINITY;
    if (cue.end - cue.start < options.minDuration) cue.end = Math.min(cue.start + options.minDuration, nextStart);
    if (cue.end > nextStart) cue.end = nextStart;
    if (cue.end <= cue.start) cue.end = cue.start + 0.05;
    cue.start = round(cue.start);
    cue.end = round(cue.end);
  }
  return cues;
}

export interface AutoCaptionStyle {
  fontSize?: number;
  /** 0-100, vertical centre of the caption. */
  y?: number;
  color?: string;
  backgroundColor?: string;
}

/** Default caption look: bold white on a dark box, low in the frame but above phone UI on vertical video. */
export function defaultCaptionStyle(aspect: AspectRatioOption): Required<AutoCaptionStyle> {
  return {
    fontSize: aspect === '9:16' ? 34 : 36,
    y: aspect === '9:16' ? 72 : 84,
    color: '#FFFFFF',
    backgroundColor: 'rgba(10, 11, 15, 0.72)',
  };
}

export function makeAutoCaptionClip(trackId: string, cue: CaptionCue, style: Required<AutoCaptionStyle>, index: number): TimelineClip {
  const textStyle: TextStyle = {
    content: cue.text,
    fontFamily: 'Plus Jakarta Sans',
    fontSize: style.fontSize,
    color: style.color,
    backgroundColor: style.backgroundColor,
    x: 50,
    y: style.y,
    strokeColor: '#090A0E',
    strokeWidth: 2,
    textAlign: 'center',
    animation: 'none',
  };
  const duration = round(cue.end - cue.start);
  return {
    id: `${AUTO_CAPTION_ID_PREFIX}${index}_${Math.round(cue.start * 1000)}`,
    trackId,
    name: cue.text.replace(/\n/g, ' ').slice(0, 18),
    kind: 'text',
    startTime: cue.start,
    duration,
    mediaOffset: 0,
    sourceDuration: duration,
    speed: 1,
    speedCurvePreset: 'Linear',
    speedCurve: [...SPEED_CURVE_PRESETS.Linear],
    opacity: 1,
    blendMode: 'source-over',
    volume: 0,
    muted: true,
    fadeIn: 0,
    fadeOut: 0,
    transitionIn: 'none',
    transitionOut: 'none',
    transitionDuration: 0,
    keyframes: [],
    textStyle,
  };
}

export const isAutoCaption = (clip: TimelineClip) => clip.id.startsWith(AUTO_CAPTION_ID_PREFIX);

/**
 * Puts cues on their own "Auto captions" text track. With replace=true, earlier
 * auto captions are removed first so running it again does not stack captions.
 * Pure: returns a new project.
 */
export function applyAutoCaptions(
  project: StudioProject,
  cues: CaptionCue[],
  opts: { replace?: boolean; style?: AutoCaptionStyle } = {}
): StudioProject {
  const style = { ...defaultCaptionStyle(project.exportSettings.aspectRatio), ...stripUndefined(opts.style ?? {}) };
  const replace = opts.replace ?? true;
  let tracks = project.tracks.map((t) =>
    replace && t.type === 'text' ? { ...t, clips: t.clips.filter((c) => !isAutoCaption(c)) } : t
  );
  let track = tracks.find((t) => t.type === 'text' && !t.locked && t.label === 'Auto captions');
  if (!track) {
    const created = createTrack('text', tracks.length + 1);
    track = { ...created, label: 'Auto captions', subtitle: 'Speech to text' };
    tracks = [...tracks, track];
  }
  const trackId = track.id;
  const valid = cues.filter((c) => c.text.trim() && c.end > c.start && c.start < project.duration + 0.5);
  const clips = valid.map((cue, i) =>
    makeAutoCaptionClip(trackId, { ...cue, end: Math.min(cue.end, Math.max(project.duration, cue.start + 0.5)) }, style, i)
  );
  tracks = tracks.map((t) =>
    t.id === trackId ? { ...t, clips: [...t.clips, ...clips].sort((a, b) => a.startTime - b.startTime) } : t
  );
  // Drop the track again if it ended up empty.
  tracks = tracks.filter((t) => !(t.id === trackId && t.clips.length === 0));
  return { ...project, tracks, duration: computeProjectDuration(tracks, project.duration) };
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

/** SRT text for the cues, handy for uploading captions to YouTube separately. */
export function cuesToSrt(cues: CaptionCue[]): string {
  const ts = (s: number) => {
    const ms = Math.round(s * 1000);
    const h = Math.floor(ms / 3_600_000);
    const m = Math.floor((ms % 3_600_000) / 60_000);
    const sec = Math.floor((ms % 60_000) / 1000);
    const r = ms % 1000;
    const p = (n: number, w = 2) => String(n).padStart(w, '0');
    return `${p(h)}:${p(m)}:${p(sec)},${p(r, 3)}`;
  };
  return cues.map((c, i) => `${i + 1}\n${ts(c.start)} --> ${ts(c.end)}\n${c.text}\n`).join('\n');
}
