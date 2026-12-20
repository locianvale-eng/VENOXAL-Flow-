/**
 * Auto reframe on a project: which clips to follow, and writing the planned
 * camera into them together with the new aspect ratio (one undo step).
 */
import type { AspectRatioOption, KeyframeTransform, MediaAsset, StudioProject, TimelineClip } from '../../types/studio';

export const REFRAME_ASPECTS = ['9:16', '1:1', '16:9'] as const;
export type ReframeAspect = (typeof REFRAME_ASPECTS)[number];

export interface ReframeTarget {
  clip: TimelineClip;
  asset: MediaAsset;
}

/**
 * Clips the camera follows: video-track clips showing a real video or photo,
 * on unlocked tracks. `clipIds` narrows it down.
 */
export function reframeTargets(
  project: StudioProject,
  assets: Record<string, MediaAsset>,
  clipIds?: string[]
): { targets: ReframeTarget[]; skipped: { clipId: string; why: string }[] } {
  const wanted = clipIds && clipIds.length ? new Set(clipIds) : null;
  const targets: ReframeTarget[] = [];
  const skipped: { clipId: string; why: string }[] = [];
  for (const track of project.tracks) {
    if (track.type !== 'video') continue;
    for (const clip of track.clips) {
      if (wanted && !wanted.has(clip.id)) continue;
      const asset = clip.assetId ? assets[clip.assetId] : undefined;
      if (track.locked) skipped.push({ clipId: clip.id, why: 'Track is locked.' });
      else if (!asset || (asset.kind !== 'video' && asset.kind !== 'image'))
        skipped.push({ clipId: clip.id, why: 'Not a video or photo (built-in scenes fill any frame already).' });
      else targets.push({ clip, asset });
    }
  }
  if (wanted) {
    const seen = new Set([...targets.map((t) => t.clip.id), ...skipped.map((s) => s.clipId)]);
    for (const id of wanted) if (!seen.has(id)) skipped.push({ clipId: id, why: 'No clip with this id on a video track.' });
  }
  return { targets, skipped };
}

/** Timeline times (seconds from the clip start) to look at, `fps` per second, at most `max`. */
export function sampleTimes(duration: number, fps: number, max = 240): number[] {
  const step = Math.max(1 / Math.max(0.1, fps), duration / Math.max(2, max));
  const out: number[] = [];
  for (let t = 0; t < duration - 1e-6; t += step) out.push(Math.round(t * 1000) / 1000);
  const end = Math.max(0, Math.round((duration - 0.04) * 1000) / 1000);
  if (out.length === 0 || end - out[out.length - 1] > step / 2) out.push(end);
  return out;
}

/** Sets the aspect ratio and replaces each listed clip's keyframes with its camera path. */
export function applyReframe(
  project: StudioProject,
  aspectRatio: AspectRatioOption,
  paths: Record<string, KeyframeTransform[]>
): StudioProject {
  const tracks = project.tracks.map((t) => {
    if (!t.clips.some((c) => paths[c.id])) return t;
    return {
      ...t,
      clips: t.clips.map((c) =>
        paths[c.id] ? { ...c, keyframes: paths[c.id], pipX: 50, pipY: 50, pipScale: 1, pipRotation: 0 } : c
      ),
    };
  });
  return {
    ...project,
    tracks,
    exportSettings: { ...project.exportSettings, aspectRatio },
    updatedAt: Date.now(),
  };
}
