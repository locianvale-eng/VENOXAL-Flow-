import type {
  CameraCurveNode,
  HistoryStack,
  KeyframeTransform,
  SpeedCurvePoint,
  StudioProject,
  TimelineClip,
  TimelineTrack,
  TrackType,
} from '../types/studio';
import { curveAt, isCurve } from './curves';

const MIN_CLIP_DURATION = 0.25;
const MAX_HISTORY_SIZE = 50;

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function formatTimecode(seconds: number, fps: number = 24): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalFrames = Math.floor(safe * fps + 1e-6);
  const frames = totalFrames % fps;
  const totalSeconds = Math.floor(totalFrames / fps);
  const secs = totalSeconds % 60;
  const mins = Math.floor(totalSeconds / 60) % 60;
  const hrs = Math.floor(totalSeconds / 3600);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}:${pad(frames)}`;
}

export function formatShortTime(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalSeconds = Math.floor(safe);
  const secs = totalSeconds % 60;
  const mins = Math.floor(totalSeconds / 60) % 60;
  const hrs = Math.floor(totalSeconds / 3600);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
}

export function formatRulerTime(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const secs = safe % 60;
  const mins = Math.floor(safe / 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(mins)}:${pad(secs)}`;
}

export function computeProjectDuration(tracks: TimelineTrack[], fallback = 18): number {
  let maxEnd = 0;
  for (const track of tracks) {
    for (const clip of track.clips) {
      const end = clip.startTime + clip.duration;
      if (end > maxEnd) maxEnd = end;
    }
    if (track.cameraNodes) {
      for (const node of track.cameraNodes) {
        if (node.time > maxEnd) maxEnd = node.time;
      }
    }
  }
  return Math.max(fallback, Math.ceil(maxEnd * 10) / 10);
}

export function splitClipAtTime(
  clip: TimelineClip,
  playheadTime: number,
  newIdSuffix: string = Math.random().toString(36).slice(2, 7)
): [TimelineClip, TimelineClip] | null {
  const rel = playheadTime - clip.startTime;
  if (rel <= MIN_CLIP_DURATION || clip.duration - rel <= MIN_CLIP_DURATION) {
    return null;
  }

  const leftDuration = Number(rel.toFixed(3));
  const rightDuration = Number((clip.duration - leftDuration).toFixed(3));
  const mediaAdvance = leftDuration * clip.speed;

  const leftKeyframes = clip.keyframes.filter((k) => k.time <= leftDuration);
  const rightKeyframes = clip.keyframes
    .filter((k) => k.time > leftDuration)
    .map((k) => ({ ...k, time: Number((k.time - leftDuration).toFixed(3)) }));
  // A steady camera path (auto reframe) continues across the cut: pin the
  // camera's position at the cut on both halves so neither one jumps.
  const prev = leftKeyframes[leftKeyframes.length - 1];
  if (prev?.ease === 'linear' && rightKeyframes.length > 0) {
    const at = evaluateClipTransform({ ...clip, opacity: 1 }, leftDuration);
    const ease = prev.ease;
    if (prev.time < leftDuration) leftKeyframes.push({ ...at, id: `${prev.id}_cut`, time: leftDuration, ease });
    if (rightKeyframes[0].time > 0) rightKeyframes.unshift({ ...at, id: `${prev.id}_cut_b`, time: 0, ease });
  }

  const leftClip: TimelineClip = {
    ...clip,
    duration: leftDuration,
    keyframes: leftKeyframes,
    transitionOut: 'none',
  };

  const rightClip: TimelineClip = {
    ...clip,
    id: `${clip.id}_b_${newIdSuffix}`,
    name: `${clip.name} (2)`,
    startTime: Number((clip.startTime + leftDuration).toFixed(3)),
    duration: rightDuration,
    mediaOffset: Number((clip.mediaOffset + mediaAdvance).toFixed(3)),
    keyframes: rightKeyframes,
    transitionIn: 'none',
  };

  return [leftClip, rightClip];
}

export function trimClip(
  clip: TimelineClip,
  newStartTime: number,
  newDuration: number
): TimelineClip {
  const safeStart = Math.max(0, Number(newStartTime.toFixed(3)));
  const deltaStart = safeStart - clip.startTime;
  const maxAvailableDuration = Math.max(
    MIN_CLIP_DURATION,
    (clip.sourceDuration - Math.max(0, clip.mediaOffset + deltaStart * clip.speed)) / Math.max(0.25, clip.speed)
  );
  const safeDuration = clamp(
    Number(newDuration.toFixed(3)),
    MIN_CLIP_DURATION,
    clip.kind === 'text' ? 120 : Math.max(clip.duration, maxAvailableDuration)
  );
  const nextMediaOffset = Math.max(0, Number((clip.mediaOffset + deltaStart * clip.speed).toFixed(3)));

  return {
    ...clip,
    startTime: safeStart,
    duration: safeDuration,
    mediaOffset: clip.kind === 'text' ? 0 : nextMediaOffset,
  };
}

export function moveClip(clip: TimelineClip, targetStartTime: number): TimelineClip {
  return {
    ...clip,
    startTime: Math.max(0, Number(targetStartTime.toFixed(3))),
  };
}

export function evaluateClipTransform(
  clip: TimelineClip,
  relativeTime: number
): Omit<KeyframeTransform, 'id' | 'time'> {
  const defaults = {
    x: 0,
    y: 0,
    scale: 1,
    rotation: 0,
    opacity: clip.opacity,
  };

  if (!clip.keyframes || clip.keyframes.length === 0) {
    return defaults;
  }

  const sorted = [...clip.keyframes].sort((a, b) => a.time - b.time);
  if (relativeTime <= sorted[0].time) {
    const k = sorted[0];
    return { x: k.x, y: k.y, scale: k.scale, rotation: k.rotation, opacity: k.opacity * clip.opacity };
  }
  const last = sorted[sorted.length - 1];
  if (relativeTime >= last.time) {
    return {
      x: last.x,
      y: last.y,
      scale: last.scale,
      rotation: last.rotation,
      opacity: last.opacity * clip.opacity,
    };
  }

  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (relativeTime >= a.time && relativeTime <= b.time) {
      const span = Math.max(1e-5, b.time - a.time);
      const rawT = (relativeTime - a.time) / span;
      // Smoothstep cubic easing for cinematic keyframe motion; steady for dense camera paths.
      const t = a.ease === 'linear' ? rawT : isCurve(a.ease) ? curveAt(a.ease, rawT) : rawT * rawT * (3 - 2 * rawT);
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        scale: a.scale + (b.scale - a.scale) * t,
        rotation: a.rotation + (b.rotation - a.rotation) * t,
        opacity: (a.opacity + (b.opacity - a.opacity) * t) * clip.opacity,
      };
    }
  }

  return defaults;
}

export function evaluateCameraCurve(nodes: CameraCurveNode[] | undefined, time: number): number {
  if (!nodes || nodes.length === 0) return 0.5;
  const sorted = [...nodes].sort((a, b) => a.time - b.time);
  if (time <= sorted[0].time) return sorted[0].value;
  if (time >= sorted[sorted.length - 1].time) return sorted[sorted.length - 1].value;

  for (let i = 0; i < sorted.length - 1; i++) {
    const p0 = sorted[i];
    const p1 = sorted[i + 1];
    if (time >= p0.time && time <= p1.time) {
      const u = (time - p0.time) / Math.max(1e-5, p1.time - p0.time);
      // Smooth cubic hermite interpolation (zero slope at control points for silky camera motion)
      const h = u * u * (3 - 2 * u);
      return clamp(p0.value + (p1.value - p0.value) * h, 0, 1);
    }
  }
  return 0.5;
}

export const SPEED_CURVE_PRESETS: Record<string, SpeedCurvePoint[]> = {
  Linear: [
    { t: 0, speed: 1 },
    { t: 0.33, speed: 1 },
    { t: 0.66, speed: 1 },
    { t: 1, speed: 1 },
  ],
  Montage: [
    { t: 0, speed: 2.2 },
    { t: 0.3, speed: 0.6 },
    { t: 0.7, speed: 1.8 },
    { t: 1, speed: 1.0 },
  ],
  'Hero Moment': [
    { t: 0, speed: 1.6 },
    { t: 0.4, speed: 0.35 },
    { t: 0.65, speed: 0.4 },
    { t: 1, speed: 2.0 },
  ],
  'Bullet Time': [
    { t: 0, speed: 2.5 },
    { t: 0.25, speed: 0.3 },
    { t: 0.75, speed: 0.3 },
    { t: 1, speed: 2.5 },
  ],
  'Jump Cut': [
    { t: 0, speed: 0.8 },
    { t: 0.5, speed: 3.0 },
    { t: 0.8, speed: 0.7 },
    { t: 1, speed: 1.5 },
  ],
};

export function evaluateSpeedMultiplier(
  baseSpeed: number,
  curve: SpeedCurvePoint[] | undefined,
  normalizedProgress: number
): number {
  const clampedBase = clamp(baseSpeed, 0.25, 4);
  if (!curve || curve.length < 2) return clampedBase;
  const p = clamp(normalizedProgress, 0, 1);
  const sorted = [...curve].sort((a, b) => a.t - b.t);
  if (p <= sorted[0].t) return clamp(sorted[0].speed * clampedBase, 0.25, 4);
  if (p >= sorted[sorted.length - 1].t) {
    return clamp(sorted[sorted.length - 1].speed * clampedBase, 0.25, 4);
  }
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (p >= a.t && p <= b.t) {
      const u = (p - a.t) / Math.max(1e-5, b.t - a.t);
      const val = a.speed + (b.speed - a.speed) * u;
      return clamp(val * clampedBase, 0.25, 4);
    }
  }
  return clampedBase;
}

export function createTrack(type: TrackType, index: number): TimelineTrack {
  const labels: Record<TrackType, { label: string; subtitle: string }> = {
    video: { label: `Video Layer ${index}`, subtitle: 'Empty Video Track' },
    overlay: { label: `Overlay/VFX ${index}`, subtitle: 'PIP / Alpha Layer' },
    text: { label: `Text/Subtitles ${index}`, subtitle: 'Title Track' },
    audio: { label: `Audio/SFX ${index}`, subtitle: 'Stereo Bus' },
    camera: { label: `Camera/AI ${index}`, subtitle: 'Motion Curve' },
  };
  const info = labels[type];
  return {
    id: `track_${type}_${Date.now()}_${index}`,
    type,
    label: info.label,
    subtitle: info.subtitle,
    locked: false,
    visible: true,
    muted: false,
    clips: [],
    cameraNodes:
      type === 'camera'
        ? [
            { id: `cam_n1_${index}`, time: 0, value: 0.4 },
            { id: `cam_n2_${index}`, time: 5, value: 0.65 },
            { id: `cam_n3_${index}`, time: 12, value: 0.35 },
          ]
        : undefined,
  };
}

export function createHistory<T>(initial: T): HistoryStack<T> {
  return {
    past: [],
    present: initial,
    future: [],
  };
}

export function pushHistory<T>(history: HistoryStack<T>, next: T): HistoryStack<T> {
  const past = [...history.past, history.present].slice(-MAX_HISTORY_SIZE);
  return {
    past,
    present: next,
    future: [],
  };
}

export function undoHistory<T>(history: HistoryStack<T>): HistoryStack<T> {
  if (history.past.length === 0) return history;
  const previous = history.past[history.past.length - 1];
  const past = history.past.slice(0, -1);
  return {
    past,
    present: previous,
    future: [history.present, ...history.future].slice(0, MAX_HISTORY_SIZE),
  };
}

export function redoHistory<T>(history: HistoryStack<T>): HistoryStack<T> {
  if (history.future.length === 0) return history;
  const next = history.future[0];
  const future = history.future.slice(1);
  return {
    past: [...history.past, history.present].slice(-MAX_HISTORY_SIZE),
    present: next,
    future,
  };
}

export function findClipById(project: StudioProject, clipId: string | null): TimelineClip | null {
  if (!clipId) return null;
  for (const track of project.tracks) {
    const found = track.clips.find((c) => c.id === clipId);
    if (found) return found;
  }
  return null;
}

export function updateClipInProject(
  project: StudioProject,
  clipId: string,
  updater: (clip: TimelineClip) => TimelineClip
): StudioProject {
  const tracks = project.tracks.map((track) => ({
    ...track,
    clips: track.clips.map((c) => (c.id === clipId ? updater(c) : c)),
  }));
  return {
    ...project,
    tracks,
    duration: computeProjectDuration(tracks, project.duration),
    updatedAt: Date.now(),
  };
}

export function duplicateClip(
  clip: TimelineClip,
  idSuffix: string = Math.random().toString(36).slice(2, 7)
): TimelineClip {
  return {
    ...clip,
    id: `${clip.id}_dup_${idSuffix}`,
    name: `${clip.name} Copy`,
    startTime: Number((clip.startTime + clip.duration).toFixed(3)),
    keyframes: clip.keyframes.map((k, idx) => ({
      ...k,
      id: `${k.id}_dup_${idx}_${idSuffix}`,
    })),
    textStyle: clip.textStyle ? { ...clip.textStyle } : undefined,
    speedCurve: clip.speedCurve ? clip.speedCurve.map((p) => ({ ...p })) : [],
    waveform: clip.waveform ? [...clip.waveform] : undefined,
  };
}

export function trimClipEdgeToPlayhead(
  clip: TimelineClip,
  playheadTime: number,
  edge: 'start' | 'end'
): TimelineClip | null {
  const clipEnd = clip.startTime + clip.duration;
  if (edge === 'start') {
    if (playheadTime <= clip.startTime || playheadTime >= clipEnd - MIN_CLIP_DURATION) {
      return null;
    }
    return trimClip(clip, playheadTime, clipEnd - playheadTime);
  }
  if (playheadTime >= clipEnd || playheadTime <= clip.startTime + MIN_CLIP_DURATION) {
    return null;
  }
  return trimClip(clip, clip.startTime, playheadTime - clip.startTime);
}

export function snapTimeToTargets(
  rawTime: number,
  targets: number[],
  thresholdSeconds: number = 0.18
): number {
  let best = rawTime;
  let minDist = thresholdSeconds;
  for (const target of targets) {
    const dist = Math.abs(rawTime - target);
    if (dist < minDist) {
      minDist = dist;
      best = target;
    }
  }
  return Math.max(0, Number(best.toFixed(3)));
}

export function splitClipOnBeats(
  clip: TimelineClip,
  intervalSeconds: number = 3.0
): TimelineClip[] {
  const safeInterval = Math.max(1.0, intervalSeconds);
  const result: TimelineClip[] = [];
  let current: TimelineClip | null = clip;
  let cutTime = clip.startTime + safeInterval;
  let idx = 1;

  while (current && cutTime < current.startTime + current.duration - MIN_CLIP_DURATION) {
    const split = splitClipAtTime(current, cutTime, `beat${idx}`);
    if (!split) break;
    result.push(split[0]);
    current = {
      ...split[1],
      transitionIn: idx % 2 === 1 ? 'flash-cut' : 'cross-dissolve',
      transitionDuration: 0.3,
    };
    cutTime += safeInterval;
    idx += 1;
  }
  if (current) result.push(current);
  return result;
}

export interface TextSnapResult {
  x: number;
  y: number;
  snappedX: boolean;
  snappedY: boolean;
}

/**
 * Clamps text position (x%, y%) within safe canvas bounds [5..95] and applies
 * CapCut / Premiere Pro magnetic snapping to horizontal & vertical center (50%).
 */
export function clampAndSnapTextPosition(
  rawX: number,
  rawY: number,
  snapThreshold: number = 2.2
): TextSnapResult {
  let x = Math.max(5, Math.min(95, rawX));
  let y = Math.max(5, Math.min(95, rawY));
  let snappedX = false;
  let snappedY = false;

  if (Math.abs(x - 50) <= snapThreshold) {
    x = 50;
    snappedX = true;
  }
  if (Math.abs(y - 50) <= snapThreshold) {
    y = 50;
    snappedY = true;
  }

  return {
    x: Number(x.toFixed(1)),
    y: Number(y.toFixed(1)),
    snappedX,
    snappedY,
  };
}

