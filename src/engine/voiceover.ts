/**
 * Voiceover on the timeline: split a script into spoken lines, lay the recorded
 * lines out one after another, caption them with exact timings (we know the
 * words, so no speech recognition is needed) and duck the music under the voice.
 *
 * Pure and browser/server safe, so it is unit tested. The speech itself is made
 * by the app server with a free local voice (server/tts/).
 */
import type { MediaAsset, StudioProject, TimelineClip, TimelineTrack } from '../types/studio';
import { computeProjectDuration, createTrack, SPEED_CURVE_PRESETS } from './timelineEngine';
import {
  buildCaptionCues,
  chunksToWords,
  defaultCaptionStyle,
  defaultCueOptions,
  makeAutoCaptionClip,
  type AutoCaptionStyle,
  type CaptionCue,
} from './review/captionCues';

export const VOICEOVER_CLIP_PREFIX = 'clip_vo_';
export const VOICEOVER_CAPTION_PREFIX = 'clip_vocap_';
export const VOICEOVER_TRACK_LABEL = 'Voiceover';
export const VOICEOVER_CAPTION_TRACK_LABEL = 'Voiceover captions';

const r3 = (n: number) => Number(n.toFixed(3));

/** Longest line the voice engine gets at once; longer sentences are split at commas or spaces. */
export const MAX_LINE_CHARS = 220;

/**
 * Splits a script into lines to speak: one per sentence (., !, ?, Hindi "।"),
 * blank lines and line breaks also end a line. Very long sentences are split at
 * a comma, or at a space, so each line stays under MAX_LINE_CHARS.
 */
export function splitScript(script: string, maxChars = MAX_LINE_CHARS): string[] {
  const out: string[] = [];
  const paragraphs = script
    .replace(/\r\n?/g, '\n')
    .split(/\n+/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  for (const p of paragraphs) {
    const sentences = p.match(/[^.!?।]+(?:[.!?।]+["')\]]*|$)/g) ?? [p];
    for (const raw of sentences) {
      let s = raw.trim();
      if (!s) continue;
      while (s.length > maxChars) {
        const window = s.slice(0, maxChars);
        let cut = Math.max(window.lastIndexOf(', '), window.lastIndexOf('، '), window.lastIndexOf('; '));
        if (cut < maxChars * 0.4) cut = window.lastIndexOf(' ');
        if (cut <= 0) cut = maxChars - 1;
        out.push(s.slice(0, cut + 1).trim());
        s = s.slice(cut + 1).trim();
      }
      if (/[\p{L}\p{N}]/u.test(s)) out.push(s);
      else if (out.length > 0) out[out.length - 1] += s; // stray punctuation
    }
  }
  return out;
}

export interface VoiceLineTiming {
  start: number;
  duration: number;
}

/** Start times for recorded lines played one after another with a short pause between them. */
export function layoutVoiceLines(durations: number[], startTime = 0, gap = 0.25): VoiceLineTiming[] {
  let t = Math.max(0, startTime);
  return durations.map((d) => {
    const line = { start: r3(t), duration: r3(Math.max(0.05, d)) };
    t += line.duration + Math.max(0, gap);
    return line;
  });
}

export interface VoiceLine {
  text: string;
  start: number;
  duration: number;
}

/** Caption cues for spoken lines: each line's words share its time by length, then are grouped into readable cues. */
export function voiceCaptionCues(
  lines: VoiceLine[],
  aspect: StudioProject['exportSettings']['aspectRatio'],
  opts: { maxLines?: number; maxCharsPerLine?: number } = {}
): CaptionCue[] {
  const base = defaultCueOptions(aspect);
  const options = {
    ...base,
    maxLines: opts.maxLines ?? base.maxLines,
    maxCharsPerLine: opts.maxCharsPerLine ?? base.maxCharsPerLine,
    // Our own lines have exact timings; a new line always starts a new cue.
    pauseGap: 0.12,
  };
  const words = chunksToWords(
    lines.map((l) => ({ text: l.text, timestamp: [l.start, l.start + l.duration] as [number, number] }))
  );
  return buildCaptionCues(words, options);
}

export function makeVoiceoverCaptionClips(
  trackId: string,
  cues: CaptionCue[],
  style: Required<AutoCaptionStyle>,
  stamp: string
): TimelineClip[] {
  return cues.map((cue, i) => ({
    ...makeAutoCaptionClip(trackId, cue, style, i),
    id: `${VOICEOVER_CAPTION_PREFIX}${stamp}_${i}`,
  }));
}

export function makeVoiceoverClip(trackId: string, asset: MediaAsset, line: VoiceLine, id: string, volume = 1): TimelineClip {
  return {
    id,
    trackId,
    assetId: asset.id,
    name: line.text.slice(0, 24) || asset.name,
    kind: 'audio',
    startTime: r3(line.start),
    duration: r3(line.duration),
    mediaOffset: 0,
    sourceDuration: Math.max(line.duration, asset.duration),
    speed: 1,
    speedCurvePreset: 'Linear',
    speedCurve: [...SPEED_CURVE_PRESETS.Linear],
    opacity: 1,
    blendMode: 'source-over',
    volume,
    muted: false,
    fadeIn: 0.02,
    fadeOut: 0.05,
    transitionIn: 'none',
    transitionOut: 'none',
    transitionDuration: 0,
    keyframes: [],
    waveform: asset.waveform,
  };
}

export const isVoiceoverClip = (c: TimelineClip) => c.id.startsWith(VOICEOVER_CLIP_PREFIX);
export const isVoiceoverCaption = (c: TimelineClip) => c.id.startsWith(VOICEOVER_CAPTION_PREFIX);

/** Finds a track by label, or adds one. Returns the new track list and the track id. */
export function ensureLabeledTrack(
  tracks: TimelineTrack[],
  type: TimelineTrack['type'],
  label: string,
  subtitle: string,
  idSeed: string
): { tracks: TimelineTrack[]; trackId: string } {
  const found = tracks.find((t) => t.type === type && !t.locked && t.label === label);
  if (found) return { tracks, trackId: found.id };
  const created = createTrack(type, tracks.length + 1);
  const track = { ...created, id: `${created.id}_${idSeed}`, label, subtitle, clips: [] };
  return { tracks: [...tracks, track], trackId: track.id };
}

export interface PlaceVoiceoverOptions {
  /** Remove an earlier voiceover (and its captions) first. Default true. */
  replace?: boolean;
  /** Add captions for the spoken words. Default true. */
  captions?: boolean;
  captionStyle?: AutoCaptionStyle;
  captionMaxLines?: number;
  /** Volume (0-1) for other sound (music, video sound) while the voice plays. Undefined leaves it alone. */
  duckOthersTo?: number;
  /** Voice clip volume (0-2). Default 1. */
  voiceVolume?: number;
}

export interface PlaceVoiceoverResult {
  project: StudioProject;
  clipIds: string[];
  captions: CaptionCue[];
  voiceEnd: number;
  notes: string[];
}

/**
 * Puts recorded lines on a "Voiceover" audio track and, if asked, their captions
 * on a "Voiceover captions" text track. Pure: returns a new project.
 */
export function placeVoiceover(
  project: StudioProject,
  items: { asset: MediaAsset; line: VoiceLine }[],
  opts: PlaceVoiceoverOptions = {},
  stamp: string = Date.now().toString(36)
): PlaceVoiceoverResult {
  const replace = opts.replace ?? true;
  const notes: string[] = [];
  let tracks = project.tracks.map((t) =>
    replace && !t.locked ? { ...t, clips: t.clips.filter((c) => !isVoiceoverClip(c) && !isVoiceoverCaption(c)) } : t
  );

  if (opts.duckOthersTo !== undefined) {
    const vol = Math.max(0, Math.min(2, opts.duckOthersTo));
    let ducked = 0;
    tracks = tracks.map((t) => {
      if (t.locked || (t.type !== 'audio' && t.type !== 'video' && t.type !== 'overlay')) return t;
      return {
        ...t,
        clips: t.clips.map((c) => {
          if (isVoiceoverClip(c) || c.kind === 'text' || c.volume <= vol) return c;
          ducked++;
          return { ...c, volume: vol };
        }),
      };
    });
    if (ducked > 0) notes.push(`Lowered ${ducked} other sound clip(s) to volume ${vol} so the voice is clear.`);
  }

  const voice = ensureLabeledTrack(tracks, 'audio', VOICEOVER_TRACK_LABEL, 'Narration', stamp);
  tracks = voice.tracks;
  const clips = items.map(({ asset, line }, i) =>
    makeVoiceoverClip(voice.trackId, asset, line, `${VOICEOVER_CLIP_PREFIX}${stamp}_${i}`, opts.voiceVolume ?? 1)
  );
  tracks = tracks.map((t) =>
    t.id === voice.trackId ? { ...t, clips: [...t.clips, ...clips].sort((a, b) => a.startTime - b.startTime) } : t
  );

  let cues: CaptionCue[] = [];
  if (opts.captions ?? true) {
    const aspect = project.exportSettings.aspectRatio;
    cues = voiceCaptionCues(
      items.map((it) => it.line),
      aspect,
      { maxLines: opts.captionMaxLines }
    );
    const style = { ...defaultCaptionStyle(aspect), ...stripUndefined(opts.captionStyle ?? {}) };
    const capTrack = ensureLabeledTrack(tracks, 'text', VOICEOVER_CAPTION_TRACK_LABEL, 'Spoken words', stamp);
    tracks = capTrack.tracks;
    const capClips = makeVoiceoverCaptionClips(capTrack.trackId, cues, style, stamp);
    tracks = tracks.map((t) =>
      t.id === capTrack.trackId ? { ...t, clips: [...t.clips, ...capClips].sort((a, b) => a.startTime - b.startTime) } : t
    );
  }

  // Drop voiceover tracks left empty by replace.
  tracks = tracks.filter(
    (t) => t.clips.length > 0 || (t.label !== VOICEOVER_TRACK_LABEL && t.label !== VOICEOVER_CAPTION_TRACK_LABEL)
  );

  const voiceEnd = items.reduce((m, it) => Math.max(m, it.line.start + it.line.duration), 0);
  const pictureEnd = tracks
    .filter((t) => t.type === 'video' || t.type === 'overlay')
    .reduce((m, t) => t.clips.reduce((mm, c) => Math.max(mm, c.startTime + c.duration), m), 0);
  if (pictureEnd > 0 && voiceEnd > pictureEnd + 0.1) {
    notes.push(
      `The voice runs to ${r3(voiceEnd)} s but the picture ends at ${r3(pictureEnd)} s. Add footage or photos, or shorten the script.`
    );
  }
  const duration = computeProjectDuration(tracks, project.duration);
  return {
    project: { ...project, tracks, duration },
    clipIds: clips.map((c) => c.id),
    captions: cues,
    voiceEnd: r3(voiceEnd),
    notes,
  };
}

export function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}
