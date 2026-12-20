/**
 * AI Director (Gemini) — pure, browser- and server-safe helpers.
 *
 * Flow:
 *   1. buildDirectorContext() turns the project timeline (+ optional uploaded-video
 *      analysis) into a compact JSON summary for the model.
 *   2. The server asks Gemini for edit suggestions shaped by DIRECTOR_SUGGESTION_FIELDS.
 *   3. parseDirectorSuggestions() validates whatever comes back against the live project,
 *      dropping anything that references unknown clips or out-of-range values.
 *   4. applyDirectorSuggestion() applies one suggestion as a pure project update,
 *      so the editor can commit it through its normal undo history.
 */
import type {
  AspectRatioOption,
  StudioProject,
  TimelineClip,
  TransitionType,
} from '../types/studio';
import { FILTER_PRESETS } from './colorGrading';
import {
  computeProjectDuration,
  createTrack,
  moveClip,
  SPEED_CURVE_PRESETS,
  splitClipAtTime,
} from './timelineEngine';
import type { VideoAnalysisReport } from './mediaGenerators';

export const DIRECTOR_SUGGESTION_TYPES = [
  'split_clip',
  'add_caption',
  'set_transition',
  'apply_grade',
  'reframe',
  'delete_clip',
  'move_clip',
  'update_text',
  'set_volume',
  'set_duration',
] as const;
export type DirectorSuggestionType = (typeof DIRECTOR_SUGGESTION_TYPES)[number];

export const DIRECTOR_TRANSITIONS: TransitionType[] = [
  'none',
  'cross-dissolve',
  'fade-black',
  'whip-pan',
  'zoom-blur',
  'flash-cut',
];
export const DIRECTOR_ASPECTS: AspectRatioOption[] = ['16:9', '9:16', '1:1', '2.39:1'];
export const DIRECTOR_GRADE_IDS: string[] = FILTER_PRESETS.map((p) => p.id);

export type DirectorSuggestion =
  | { id: string; type: 'split_clip'; reason: string; clipId: string; atTime: number }
  | { id: string; type: 'add_caption'; reason: string; startTime: number; duration: number; text: string }
  | {
      id: string;
      type: 'set_transition';
      reason: string;
      clipId: string;
      transition: TransitionType;
      duration: number;
    }
  | { id: string; type: 'apply_grade'; reason: string; presetId: string; intensity: number }
  | { id: string; type: 'reframe'; reason: string; aspectRatio: AspectRatioOption }
  | { id: string; type: 'delete_clip'; reason: string; clipId: string }
  | { id: string; type: 'move_clip'; reason: string; clipId: string; startTime: number }
  | {
      id: string;
      type: 'update_text';
      reason: string;
      clipId: string;
      text?: string;
      x?: number;
      y?: number;
      fontSize?: number;
    }
  | { id: string; type: 'set_volume'; reason: string; clipId: string; volume: number }
  | { id: string; type: 'set_duration'; reason: string; duration: number };

export interface DirectorClipSummary {
  id: string;
  track: string;
  kind: TimelineClip['kind'];
  name: string;
  start: number;
  duration: number;
  speed: number;
  transitionIn: TransitionType;
  text?: string;
}

export interface DirectorContext {
  title: string;
  durationSec: number;
  aspectRatio: AspectRatioOption;
  frameRate: number;
  activeGrade: string;
  gradeIntensity: number;
  clips: DirectorClipSummary[];
  availableGrades: string[];
  availableTransitions: TransitionType[];
  uploadedVideo?: Omit<VideoAnalysisReport, 'recommendations'> & { localNotes: string[] };
}

/** Wire format sent from the browser to the server endpoint. */
export interface DirectorRequestBody {
  context: DirectorContext;
  goal?: string;
  /** Small JPEG frames (base64, no data: prefix) sampled from the uploaded video. */
  frames?: string[];
}

export interface DirectorResponseBody {
  summary: string;
  suggestions: unknown[];
  model: string;
}

const MAX_CLIPS_IN_CONTEXT = 80;
const MAX_SUGGESTIONS = 12;
const round = (n: number, d = 2) => Number(n.toFixed(d));

export function buildDirectorContext(
  project: StudioProject,
  uploadedAnalysis?: VideoAnalysisReport | null
): DirectorContext {
  const clips: DirectorClipSummary[] = [];
  for (const track of project.tracks) {
    if (track.type === 'camera') continue;
    for (const clip of track.clips) {
      clips.push({
        id: clip.id,
        track: `${track.type}${track.locked ? ' (locked)' : ''}`,
        kind: clip.kind,
        name: clip.name,
        start: round(clip.startTime),
        duration: round(clip.duration),
        speed: clip.speed,
        transitionIn: clip.transitionIn,
        text: clip.textStyle?.content,
      });
    }
  }
  clips.sort((a, b) => a.start - b.start);

  const ctx: DirectorContext = {
    title: project.title,
    durationSec: round(project.duration, 1),
    aspectRatio: project.exportSettings.aspectRatio,
    frameRate: project.exportSettings.frameRate,
    activeGrade: project.activeFilterPreset,
    gradeIntensity: project.filterIntensity,
    clips: clips.slice(0, MAX_CLIPS_IN_CONTEXT),
    availableGrades: DIRECTOR_GRADE_IDS,
    availableTransitions: DIRECTOR_TRANSITIONS,
  };

  if (uploadedAnalysis) {
    const { recommendations, ...rest } = uploadedAnalysis;
    ctx.uploadedVideo = { ...rest, localNotes: recommendations };
  }
  return ctx;
}

function findClip(project: StudioProject, clipId: string) {
  for (const track of project.tracks) {
    const clip = track.clips.find((c) => c.id === clipId);
    if (clip) return { track, clip };
  }
  return null;
}

/**
 * Finds the clip that now covers `time` for a clip id the model referenced.
 * After an earlier split, the later half carries a derived id (`<id>_b_<suffix>`),
 * so several cuts on one original clip still land on the right piece.
 */
function findClipCoveringTime(project: StudioProject, clipId: string, time: number) {
  for (const track of project.tracks) {
    const clip = track.clips.find(
      (c) =>
        (c.id === clipId || c.id.startsWith(`${clipId}_b_`)) &&
        time > c.startTime &&
        time < c.startTime + c.duration
    );
    if (clip) return { track, clip };
  }
  return null;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const clampNum = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/**
 * Validates raw model output against the live project. Invalid or
 * unsafe suggestions are dropped rather than "fixed up" silently.
 */
export function parseDirectorSuggestions(raw: unknown, project: StudioProject): DirectorSuggestion[] {
  if (!Array.isArray(raw)) return [];
  const out: DirectorSuggestion[] = [];

  raw.forEach((item, idx) => {
    if (!item || typeof item !== 'object' || out.length >= MAX_SUGGESTIONS) return;
    const r = item as Record<string, unknown>;
    const id = `sugg_${idx}`;
    const reason = isStr(r.reason) ? r.reason.trim().slice(0, 240) : 'Suggested by AI Director';

    switch (r.type) {
      case 'split_clip': {
        if (!isStr(r.clipId) || !isNum(r.atTime)) return;
        const hit = findClip(project, r.clipId);
        if (!hit || hit.track.locked) return;
        if (!splitClipAtTime(hit.clip, r.atTime, 'probe')) return; // out of bounds
        out.push({ id, type: 'split_clip', reason, clipId: r.clipId, atTime: round(r.atTime, 3) });
        return;
      }
      case 'add_caption': {
        if (!isStr(r.text) || !isNum(r.startTime)) return;
        const start = clampNum(r.startTime, 0, Math.max(0, project.duration - 0.5));
        const dur = clampNum(isNum(r.duration) ? r.duration : 3, 0.5, 10);
        out.push({
          id,
          type: 'add_caption',
          reason,
          startTime: round(start),
          duration: round(dur),
          text: r.text.trim().slice(0, 120),
        });
        return;
      }
      case 'set_transition': {
        if (!isStr(r.clipId) || !DIRECTOR_TRANSITIONS.includes(r.transition as TransitionType)) return;
        const hit = findClip(project, r.clipId);
        if (!hit || hit.track.locked) return;
        const dur = clampNum(isNum(r.duration) ? r.duration : 0.4, 0, Math.min(2, hit.clip.duration / 2));
        out.push({
          id,
          type: 'set_transition',
          reason,
          clipId: r.clipId,
          transition: r.transition as TransitionType,
          duration: round(dur),
        });
        return;
      }
      case 'apply_grade': {
        if (!isStr(r.presetId) || !DIRECTOR_GRADE_IDS.includes(r.presetId)) return;
        const intensity = Math.round(clampNum(isNum(r.intensity) ? r.intensity : 80, 0, 100));
        out.push({ id, type: 'apply_grade', reason, presetId: r.presetId, intensity });
        return;
      }
      case 'reframe': {
        if (!DIRECTOR_ASPECTS.includes(r.aspectRatio as AspectRatioOption)) return;
        if (r.aspectRatio === project.exportSettings.aspectRatio) return;
        out.push({ id, type: 'reframe', reason, aspectRatio: r.aspectRatio as AspectRatioOption });
        return;
      }
      case 'delete_clip': {
        if (!isStr(r.clipId)) return;
        const hit = findClip(project, r.clipId);
        if (!hit || hit.track.locked) return;
        out.push({ id, type: 'delete_clip', reason, clipId: r.clipId });
        return;
      }
      case 'move_clip': {
        if (!isStr(r.clipId) || !isNum(r.startTime)) return;
        const hit = findClip(project, r.clipId);
        if (!hit || hit.track.locked) return;
        out.push({ id, type: 'move_clip', reason, clipId: r.clipId, startTime: round(Math.max(0, r.startTime), 3) });
        return;
      }
      case 'update_text': {
        if (!isStr(r.clipId)) return;
        const hit = findClip(project, r.clipId);
        if (!hit || hit.track.locked || !hit.clip.textStyle) return;
        const s: Extract<DirectorSuggestion, { type: 'update_text' }> = { id, type: 'update_text', reason, clipId: r.clipId };
        if (typeof r.text === 'string' && r.text.trim()) s.text = r.text.trim().slice(0, 240);
        if (isNum(r.x)) s.x = round(clampNum(r.x, 0, 100), 1);
        if (isNum(r.y)) s.y = round(clampNum(r.y, 0, 100), 1);
        if (isNum(r.fontSize)) s.fontSize = Math.round(clampNum(r.fontSize, 12, 160));
        if (s.text === undefined && s.x === undefined && s.y === undefined && s.fontSize === undefined) return;
        out.push(s);
        return;
      }
      case 'set_volume': {
        if (!isStr(r.clipId) || !isNum(r.volume)) return;
        const hit = findClip(project, r.clipId);
        if (!hit || hit.track.locked) return;
        out.push({ id, type: 'set_volume', reason, clipId: r.clipId, volume: round(clampNum(r.volume, 0, 2)) });
        return;
      }
      case 'set_duration': {
        if (!isNum(r.duration) || r.duration < 0.5) return;
        const duration = round(Math.min(r.duration, 3600), 2);
        if (Math.abs(duration - project.duration) < 0.01) return;
        out.push({ id, type: 'set_duration', reason, duration });
        return;
      }
      default:
        return;
    }
  });
  return out;
}

export function describeDirectorSuggestion(s: DirectorSuggestion): string {
  switch (s.type) {
    case 'split_clip':
      return `Cut clip at ${s.atTime.toFixed(2)}s`;
    case 'add_caption':
      return `Caption at ${s.startTime.toFixed(1)}s: “${s.text}”`;
    case 'set_transition':
      return `Transition in: ${s.transition} (${s.duration.toFixed(1)}s)`;
    case 'apply_grade': {
      const name = FILTER_PRESETS.find((p) => p.id === s.presetId)?.name ?? s.presetId;
      return `Color grade: ${name} at ${s.intensity}%`;
    }
    case 'reframe':
      return `Reframe to ${s.aspectRatio}`;
    case 'delete_clip':
      return `Delete clip ${s.clipId}`;
    case 'move_clip':
      return `Move clip ${s.clipId} to ${s.startTime.toFixed(2)}s`;
    case 'update_text':
      return s.text !== undefined ? `Edit text: “${s.text.replace(/\n/g, ' ')}”` : `Reposition text ${s.clipId}`;
    case 'set_volume':
      return `Volume of ${s.clipId} to ${Math.round(s.volume * 100)}%`;
    case 'set_duration':
      return `Video length ${s.duration.toFixed(2)}s`;
  }
}

function makeCaptionClip(trackId: string, s: Extract<DirectorSuggestion, { type: 'add_caption' }>): TimelineClip {
  return {
    id: `clip_aidir_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    trackId,
    name: s.text.slice(0, 18),
    kind: 'text',
    startTime: s.startTime,
    duration: s.duration,
    mediaOffset: 0,
    sourceDuration: 30,
    speed: 1,
    speedCurvePreset: 'Linear',
    speedCurve: [...SPEED_CURVE_PRESETS.Linear],
    opacity: 1,
    blendMode: 'source-over',
    volume: 0,
    muted: true,
    fadeIn: 0.3,
    fadeOut: 0.3,
    transitionIn: 'none',
    transitionOut: 'none',
    transitionDuration: 0,
    keyframes: [],
    textStyle: {
      content: s.text,
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 36,
      color: '#FFFFFF',
      backgroundColor: 'rgba(15, 17, 21, 0.65)',
      x: 50,
      y: 84,
      animation: 'slide-up',
    },
  };
}

/** Pure: returns the updated project, or the same object if the suggestion no longer applies. */
export function applyDirectorSuggestion(project: StudioProject, s: DirectorSuggestion): StudioProject {
  switch (s.type) {
    case 'split_clip': {
      const hit = findClipCoveringTime(project, s.clipId, s.atTime);
      if (!hit || hit.track.locked) return project;
      const parts = splitClipAtTime(hit.clip, s.atTime, `ai${Math.round(s.atTime * 1000)}`);
      if (!parts) return project;
      const tracks = project.tracks.map((t) =>
        t.id === hit.track.id
          ? { ...t, clips: t.clips.flatMap((c) => (c.id === hit.clip.id ? parts : [c])) }
          : t
      );
      return { ...project, tracks };
    }
    case 'add_caption': {
      const existing = project.tracks.find((t) => t.type === 'text' && !t.locked);
      const textTrack = existing ?? createTrack('text', project.tracks.length + 1);
      const clip = makeCaptionClip(textTrack.id, s);
      const tracks = existing
        ? project.tracks.map((t) => (t.id === existing.id ? { ...t, clips: [...t.clips, clip] } : t))
        : [...project.tracks, { ...textTrack, clips: [clip] }];
      return { ...project, tracks, duration: computeProjectDuration(tracks, project.duration) };
    }
    case 'set_transition': {
      const hit = findClip(project, s.clipId);
      if (!hit || hit.track.locked) return project;
      const tracks = project.tracks.map((t) =>
        t.id === hit.track.id
          ? {
              ...t,
              clips: t.clips.map((c) =>
                c.id === s.clipId ? { ...c, transitionIn: s.transition, transitionDuration: s.duration } : c
              ),
            }
          : t
      );
      return { ...project, tracks };
    }
    case 'apply_grade': {
      const preset = FILTER_PRESETS.find((p) => p.id === s.presetId);
      if (!preset) return project;
      return {
        ...project,
        activeFilterPreset: preset.id,
        filterIntensity: s.intensity,
        adjustments: { ...preset.adjustments },
      };
    }
    case 'reframe':
      return { ...project, exportSettings: { ...project.exportSettings, aspectRatio: s.aspectRatio } };
    case 'delete_clip': {
      const hit = findClip(project, s.clipId);
      if (!hit || hit.track.locked) return project;
      const tracks = project.tracks.map((t) =>
        t.id === hit.track.id ? { ...t, clips: t.clips.filter((c) => c.id !== s.clipId) } : t
      );
      return { ...project, tracks };
    }
    case 'move_clip': {
      const hit = findClip(project, s.clipId);
      if (!hit || hit.track.locked) return project;
      const tracks = project.tracks.map((t) =>
        t.id === hit.track.id
          ? { ...t, clips: t.clips.map((c) => (c.id === s.clipId ? moveClip(c, s.startTime) : c)) }
          : t
      );
      return { ...project, tracks, duration: computeProjectDuration(tracks, project.duration) };
    }
    case 'set_duration':
      // Clips past the new end are kept but no longer play or export.
      return { ...project, duration: s.duration };
    case 'update_text':
    case 'set_volume': {
      const hit = findClip(project, s.clipId);
      if (!hit || hit.track.locked) return project;
      const update = (c: TimelineClip): TimelineClip => {
        if (s.type === 'set_volume') return { ...c, volume: s.volume, muted: s.volume === 0 ? c.muted : false };
        if (!c.textStyle) return c;
        const textStyle = { ...c.textStyle };
        if (s.text !== undefined) textStyle.content = s.text;
        if (s.x !== undefined) textStyle.x = s.x;
        if (s.y !== undefined) textStyle.y = s.y;
        if (s.fontSize !== undefined) textStyle.fontSize = s.fontSize;
        return { ...c, textStyle, name: s.text !== undefined ? s.text.replace(/\n/g, ' ').slice(0, 18) : c.name };
      };
      const tracks = project.tracks.map((t) =>
        t.id === hit.track.id ? { ...t, clips: t.clips.map((c) => (c.id === s.clipId ? update(c) : c)) } : t
      );
      return { ...project, tracks };
    }
  }
}

/** Applies suggestions in order, re-checking each against the result of the previous one. */
export function applyDirectorSuggestions(project: StudioProject, list: DirectorSuggestion[]): StudioProject {
  return list.reduce((p, s) => applyDirectorSuggestion(p, s), project);
}
