/**
 * Beat sync: turn a list of beat times into cuts on the main video track.
 *
 *   mode "cut"     splits the clips that are already there on every Nth beat.
 *   mode "montage" lays the video track's clips back to back so every cut lands
 *                  on a beat, cycling through the clips (and further into each
 *                  source) until the music section is filled.
 *
 * Pure functions: they return a new project, so the editor can commit the
 * result as one undo step.
 */
import type { MediaAsset, StudioProject, TimelineClip, TimelineTrack, TransitionType } from '../types/studio';
import { computeProjectDuration, splitClipAtTime } from './timelineEngine';

export const BEAT_SYNC_MODES = ['montage', 'cut'] as const;
export type BeatSyncMode = (typeof BEAT_SYNC_MODES)[number];

/** 'alternate' mixes hard cuts with short flash cuts, which reads well on beats. */
export type BeatTransition = TransitionType | 'alternate';

export interface BeatSyncOptions {
  mode?: BeatSyncMode;
  /** Cut every N beats (1 = every beat). */
  beatsPerCut?: number;
  transition?: BeatTransition;
  transitionDuration?: number;
  /** Timeline section to sync (seconds). Defaults: first beat .. last beat. */
  startTime?: number;
  endTime?: number;
  /** Which video track; defaults to the first unlocked video track that has clips. */
  trackId?: string;
}

export interface BeatSyncResult {
  project: StudioProject;
  cuts: number;
  segments: number;
  trackId: string | null;
  message: string;
}

const MIN_SEGMENT = 0.3;
const r3 = (n: number) => Number(n.toFixed(3));

export function findMainVideoTrack(project: StudioProject, trackId?: string): TimelineTrack | null {
  if (trackId) {
    const t = project.tracks.find((tr) => tr.id === trackId);
    return t && !t.locked ? t : null;
  }
  return (
    project.tracks.find((t) => t.type === 'video' && !t.locked && t.clips.length > 0) ??
    project.tracks.find((t) => t.type === 'video' && !t.locked) ??
    null
  );
}

/** Boundaries [start, ...every Nth beat..., end], dropping beats that would leave slivers. */
export function cutPointsFromBeats(beats: number[], beatsPerCut: number, start: number, end: number): number[] {
  const step = Math.max(1, Math.round(beatsPerCut));
  const sorted = [...beats].filter((b) => Number.isFinite(b)).sort((a, b) => a - b);
  // Count beats from the start of the section, so "every 4 beats" means bars when the section starts on a beat.
  const inside = sorted.filter((b) => b >= start - 1e-6 && b < end);
  const points = [start];
  for (let i = 0; i < inside.length; i += step) {
    if (inside[i] - points[points.length - 1] >= MIN_SEGMENT) points.push(r3(inside[i]));
  }
  if (end - points[points.length - 1] < MIN_SEGMENT && points.length > 1) points.pop();
  points.push(r3(end));
  return points;
}

/** Evenly spaced boundaries, for when there is no music to follow. */
export function uniformCutPoints(start: number, end: number, cutSeconds: number): number[] {
  const len = Math.max(MIN_SEGMENT, cutSeconds);
  const count = Math.max(1, Math.round((end - start) / len));
  const step = (end - start) / count;
  return Array.from({ length: count + 1 }, (_, i) => r3(start + i * step));
}

function transitionFor(i: number, transition: BeatTransition, duration: number): { type: TransitionType; dur: number } {
  if (i === 0) return { type: 'none', dur: 0 };
  if (transition === 'alternate') return i % 2 === 1 ? { type: 'flash-cut', dur: Math.min(duration, 0.2) } : { type: 'none', dur: 0 };
  return { type: transition, dur: transition === 'none' ? 0 : duration };
}

function hasUnlimitedSource(clip: TimelineClip, assets: Record<string, MediaAsset>): boolean {
  const asset = clip.assetId ? assets[clip.assetId] : undefined;
  if (!asset) return true; // procedural / generated layers
  return asset.kind !== 'video';
}

/**
 * Lays `sources` out back to back on `boundaries`, cycling through them. Each reuse of
 * a source continues where its previous segment stopped in the media; a source that is
 * too short for its segment restarts from the beginning, and is slowed down only if the
 * whole source is still shorter than the segment.
 */
export function layoutMontage(
  sources: TimelineClip[],
  boundaries: number[],
  assets: Record<string, MediaAsset>,
  opts: { trackId: string; transition?: BeatTransition; transitionDuration?: number; idPrefix?: string }
): TimelineClip[] {
  if (sources.length === 0 || boundaries.length < 2) return [];
  const cursors = sources.map((c) => c.mediaOffset);
  const out: TimelineClip[] = [];
  const stamp = opts.idPrefix ?? `bs${Date.now().toString(36)}`;
  for (let i = 0; i < boundaries.length - 1; i++) {
    const start = boundaries[i];
    const dur = r3(boundaries[i + 1] - start);
    if (dur <= 0) continue;
    const si = i % sources.length;
    const src = sources[si];
    let speed = Math.max(0.25, src.speed || 1);
    let offset = cursors[si];
    if (!hasUnlimitedSource(src, assets)) {
      const total = Math.max(0.1, src.sourceDuration);
      if (offset + dur * speed > total + 1e-6) offset = 0;
      if (dur * speed > total + 1e-6) speed = Math.max(0.25, total / dur);
      cursors[si] = offset + dur * speed;
    } else {
      cursors[si] = offset + dur * speed;
    }
    const t = transitionFor(i, opts.transition ?? 'none', opts.transitionDuration ?? 0.3);
    out.push({
      ...src,
      id: `${src.id.split('_m_')[0]}_m_${stamp}_${i}`,
      trackId: opts.trackId,
      startTime: r3(start),
      duration: dur,
      mediaOffset: r3(offset),
      speed: Number(speed.toFixed(3)),
      keyframes: [],
      fadeIn: 0,
      fadeOut: 0,
      transitionIn: t.type,
      transitionOut: 'none',
      transitionDuration: t.dur,
    });
  }
  return out;
}

export function beatSyncProject(
  project: StudioProject,
  assets: Record<string, MediaAsset>,
  beats: number[],
  opts: BeatSyncOptions = {}
): BeatSyncResult {
  const mode = opts.mode ?? 'montage';
  const track = findMainVideoTrack(project, opts.trackId);
  const none = (message: string): BeatSyncResult => ({ project, cuts: 0, segments: 0, trackId: track?.id ?? null, message });
  if (!track) return none('No unlocked video track to sync.');
  if (track.clips.length === 0) return none('The video track is empty. Import some video or photos first.');
  const sorted = [...beats].filter(Number.isFinite).sort((a, b) => a - b);
  if (sorted.length < 2) return none('Not enough beats to sync to.');

  const beatsPerCut = Math.max(1, Math.min(32, Math.round(opts.beatsPerCut ?? 2)));
  const transition = opts.transition ?? 'none';
  const transitionDuration = Math.max(0, Math.min(1, opts.transitionDuration ?? 0.25));

  if (mode === 'cut') {
    const start = opts.startTime ?? 0;
    const end = opts.endTime ?? Infinity;
    const cutTimes = sorted.filter((b) => b >= start && b <= end).filter((_, i) => i % beatsPerCut === 0);
    let cuts = 0;
    let idx = 0;
    const clips = track.clips.flatMap((clip) => {
      const pieces: TimelineClip[] = [];
      let current: TimelineClip | null = clip;
      for (const t of cutTimes) {
        if (!current || t <= current.startTime || t >= current.startTime + current.duration) continue;
        const split = splitClipAtTime(current, t, `beat${idx++}`);
        if (!split) continue;
        pieces.push(split[0]);
        const tr = transitionFor(cuts + 1, transition, transitionDuration);
        current = { ...split[1], transitionIn: tr.type, transitionDuration: tr.dur };
        cuts++;
      }
      if (current) pieces.push(current);
      return pieces;
    });
    const tracks = project.tracks.map((t) => (t.id === track.id ? { ...t, clips } : t));
    return {
      project: { ...project, tracks },
      cuts,
      segments: clips.length,
      trackId: track.id,
      message: cuts > 0 ? `Cut ${cuts} times on the beat.` : 'No beats fell inside the video clips.',
    };
  }

  const start = Math.max(0, opts.startTime ?? 0);
  const end = opts.endTime ?? sorted[sorted.length - 1];
  if (end - start < MIN_SEGMENT * 2) return none('The section to sync is too short.');
  const boundaries = cutPointsFromBeats(sorted, beatsPerCut, start, end);
  const sources = [...track.clips].sort((a, b) => a.startTime - b.startTime);
  const montage = layoutMontage(sources, boundaries, assets, { trackId: track.id, transition, transitionDuration });
  // Keep anything on the track that sits outside the synced section.
  const kept = track.clips.filter((c) => c.startTime + c.duration <= start + 1e-6 || c.startTime >= end - 1e-6);
  const clips = [...kept, ...montage].sort((a, b) => a.startTime - b.startTime);
  const tracks = project.tracks.map((t) => (t.id === track.id ? { ...t, clips } : t));
  return {
    project: { ...project, tracks, duration: computeProjectDuration(tracks, 1) },
    cuts: Math.max(0, montage.length - 1),
    segments: montage.length,
    trackId: track.id,
    message: `Built a ${montage.length}-shot montage from ${r3(start)}s to ${r3(end)}s, cutting every ${beatsPerCut} beat(s).`,
  };
}
