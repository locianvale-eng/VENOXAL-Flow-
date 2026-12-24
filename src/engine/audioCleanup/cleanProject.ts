/**
 * Puts cleaned sound into the project. An audio clip simply plays the cleaned
 * file instead. A video clip keeps its picture but is muted, and a matching
 * clip of its cleaned sound goes on a "Clean audio" track, cut and timed the
 * same way. Running clean_audio again replaces those clips.
 */
import type { MediaAsset, StudioProject, TimelineClip, TimelineTrack } from '../../types/studio';
import { computeProjectDuration, createTrack } from '../timelineEngine';

export const CLEAN_TRACK_LABEL = 'Clean audio';
const COMPANION_PREFIX = 'clip_clean_';

export interface CleanTarget {
  clip: TimelineClip;
  /** The file whose sound gets cleaned (the original, never an earlier cleaned copy). */
  sourceAssetId: string;
}

export interface CleanedSound {
  clipId: string;
  /** New audio asset with the cleaned sound. */
  assetId: string;
  durationSec: number;
}

export function companionId(videoClipId: string): string {
  return `${COMPANION_PREFIX}${videoClipId}`;
}

function allClips(project: StudioProject): { clip: TimelineClip; track: TimelineTrack }[] {
  return project.tracks.flatMap((track) => track.clips.map((clip) => ({ clip, track })));
}

/**
 * Which clips to clean. Named clips must be video or audio clips with media on an
 * unlocked track; with no names, every video clip from a real video file.
 * `originalOf` maps a cleaned asset back to the file it came from.
 */
export function pickCleanTargets(
  project: StudioProject,
  assets: Record<string, MediaAsset>,
  clipIds: string[] | undefined,
  originalOf: (assetId: string) => string = (id) => id
): { targets: CleanTarget[]; skipped: { clipId: string; why: string }[] } {
  const skipped: { clipId: string; why: string }[] = [];
  const targets: CleanTarget[] = [];
  const entries = allClips(project);

  const consider = (clip: TimelineClip, track: TimelineTrack, named: boolean) => {
    const why = (w: string) => named && skipped.push({ clipId: clip.id, why: w });
    if (track.locked) return why('Its track is locked.');
    if (clip.kind !== 'video' && clip.kind !== 'audio') return why('Only video and audio clips have sound to clean.');
    if (clip.id.startsWith(COMPANION_PREFIX)) return why('This is already cleaned sound; clean its video clip instead.');
    if (!clip.assetId) return why('This clip has no media file.');
    const asset = assets[clip.assetId];
    if (!asset || !asset.objectUrl) return why('Its media is not loaded in the editor.');
    if (clip.kind === 'video' && asset.kind !== 'video') return why('A photo or generated scene has no sound.');
    if (clip.kind === 'audio' && asset.kind !== 'audio') return why('Not an audio file.');
    targets.push({ clip, sourceAssetId: originalOf(clip.assetId) });
  };

  if (clipIds && clipIds.length > 0) {
    for (const id of clipIds) {
      const found = entries.find((e) => e.clip.id === id);
      if (!found) skipped.push({ clipId: id, why: 'No clip with this id.' });
      else consider(found.clip, found.track, true);
    }
  } else {
    const ids = new Set(entries.map((e) => e.clip.id));
    for (const { clip, track } of entries) {
      if (clip.kind !== 'video') continue;
      // A video the user muted on purpose stays silent, unless it was muted by an earlier clean.
      if ((clip.muted || clip.volume <= 0) && !ids.has(companionId(clip.id))) continue;
      consider(clip, track, false);
    }
  }
  return { targets, skipped };
}

function previousVolume(project: StudioProject, clip: TimelineClip): number {
  const old = allClips(project).find((e) => e.clip.id === companionId(clip.id));
  if (old) return old.clip.volume;
  return clip.muted ? 1 : clip.volume;
}

/** Applies cleaned sounds to the project (pure). */
export function applyCleanedSound(project: StudioProject, cleaned: CleanedSound[], seed = Date.now().toString(36)): StudioProject {
  const byClip = new Map(cleaned.map((c) => [c.clipId, c]));
  const companions: TimelineClip[] = [];
  const replacedCompanions = new Set<string>();

  let tracks = project.tracks.map((track) => ({
    ...track,
    clips: track.clips.map((clip) => {
      const c = byClip.get(clip.id);
      if (!c) return clip;
      if (clip.kind === 'audio') return { ...clip, assetId: c.assetId, name: clip.name.startsWith('Clean · ') ? clip.name : `Clean · ${clip.name}` };
      // Video: mute its own sound and add the cleaned copy, cut the same way.
      const id = companionId(clip.id);
      replacedCompanions.add(id);
      companions.push({
        id,
        trackId: '',
        assetId: c.assetId,
        name: `Clean · ${clip.name}`,
        kind: 'audio',
        startTime: clip.startTime,
        duration: clip.duration,
        mediaOffset: clip.mediaOffset,
        sourceDuration: c.durationSec,
        speed: clip.speed,
        speedCurvePreset: clip.speedCurvePreset,
        speedCurve: clip.speedCurve.map((p) => ({ ...p })),
        opacity: 1,
        blendMode: 'source-over',
        volume: previousVolume(project, clip),
        muted: false,
        fadeIn: clip.fadeIn,
        fadeOut: clip.fadeOut,
        transitionIn: 'none',
        transitionOut: 'none',
        transitionDuration: 0,
        keyframes: [],
      });
      return { ...clip, muted: true };
    }),
  }));

  if (companions.length > 0) {
    // Drop earlier cleaned copies of the same clips.
    tracks = tracks.map((t) => ({ ...t, clips: t.clips.filter((c) => !replacedCompanions.has(c.id)) }));
    let cleanTrack = tracks.find((t) => t.type === 'audio' && t.label === CLEAN_TRACK_LABEL && !t.locked);
    if (!cleanTrack) {
      cleanTrack = { ...createTrack('audio', tracks.length + 1), id: `track_clean_${seed}`, label: CLEAN_TRACK_LABEL, subtitle: 'Noise removed (RNNoise)' };
      tracks = [...tracks, cleanTrack];
    }
    const trackId = cleanTrack.id;
    tracks = tracks.map((t) => (t.id === trackId ? { ...t, clips: [...t.clips, ...companions.map((c) => ({ ...c, trackId }))] } : t));
  }

  return { ...project, tracks, duration: computeProjectDuration(tracks, project.duration) };
}
