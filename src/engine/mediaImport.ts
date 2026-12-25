/**
 * Placing imported media (video, photos, music) on the timeline. Pure, so it is
 * shared by the Claude bridge and tests; the browser side only reads metadata.
 */
import type { MediaAsset, StudioProject, TimelineClip, TrackType } from '../types/studio';
import { computeProjectDuration, createTrack, SPEED_CURVE_PRESETS } from './timelineEngine';

export type ImportKind = 'video' | 'image' | 'audio';
export type ImportTrackChoice = 'auto' | 'video' | 'overlay' | 'audio';

const EXT_KIND: Record<string, ImportKind> = {
  mp4: 'video', mov: 'video', m4v: 'video', webm: 'video', mkv: 'video', ogv: 'video',
  png: 'image', jpg: 'image', jpeg: 'image', webp: 'image', gif: 'image', bmp: 'image', avif: 'image',
  amr: 'audio', '3gp': 'video', weba: 'audio', aif: 'audio', aiff: 'audio', mp3: 'audio', wav: 'audio', m4a: 'audio', aac: 'audio', ogg: 'audio', oga: 'audio', flac: 'audio', opus: 'audio',
};

const EXT_MIME: Record<string, string> = {
  mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska', ogv: 'video/ogg',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', avif: 'image/avif',
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', oga: 'audio/ogg', flac: 'audio/flac', opus: 'audio/opus',
};

export const IMPORTABLE_EXTENSIONS = Object.keys(EXT_KIND);

function ext(name: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(name.trim());
  return m ? m[1].toLowerCase() : '';
}

export function mediaKindFromName(name: string, mimeType = ''): ImportKind | null {
  const byName = EXT_KIND[ext(name)];
  // phones give no type, or a wrong one (.ogg and .m4a as video): the file name decides for sounds
  if (byName === 'audio') return 'audio';
  if (mimeType.startsWith('video/')) return 'video';
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType.startsWith('audio/')) return 'audio';
  return EXT_KIND[ext(name)] ?? null;
}

export function mimeFromName(name: string): string {
  return EXT_MIME[ext(name)] ?? 'application/octet-stream';
}

export interface ImportPlacement {
  /** Where to put it. 'auto': video and photos on the main video track, music on an audio track. */
  track?: ImportTrackChoice;
  /** Timeline seconds. Default: after the last clip on a video track, 0 on an audio track. */
  startTime?: number;
  /** Seconds on screen for photos (default 3). */
  imageDuration?: number;
  /** Start from a clean timeline: remove every clip on unlocked tracks (demo included) before adding these files. */
  replace?: boolean;
}

export interface PlacedClip {
  clipId: string;
  assetId: string;
  name: string;
  kind: ImportKind | 'model';
  trackId: string;
  startTime: number;
  duration: number;
}

const ROLE_LABEL = { voice: 'Voice', music: 'Music', sfx: 'SFX' } as const;
const r3 = (n: number) => Number(n.toFixed(3));

function baseClip(id: string, trackId: string, asset: MediaAsset, kind: TimelineClip['kind'], start: number, duration: number): TimelineClip {
  return {
    id,
    trackId,
    assetId: asset.id,
    name: asset.name,
    kind,
    startTime: r3(start),
    duration: r3(duration),
    mediaOffset: 0,
    sourceDuration: asset.duration,
    speed: 1,
    speedCurvePreset: 'Linear',
    speedCurve: [...SPEED_CURVE_PRESETS.Linear],
    opacity: 1,
    blendMode: 'source-over',
    volume: kind === 'audio' ? 0.9 : 1,
    muted: false,
    fadeIn: kind === 'audio' ? 0.3 : 0,
    fadeOut: kind === 'audio' ? 0.8 : 0,
    transitionIn: 'none',
    transitionOut: 'none',
    transitionDuration: 0,
    keyframes: [],
    ...(kind === 'audio' ? { waveform: asset.waveform } : { maskShape: 'none' as const, pipX: 50, pipY: 50, pipScale: kind === 'overlay' ? 0.6 : 1, pipRotation: 0 }),
  };
}

function trackEnd(clips: TimelineClip[]): number {
  return clips.reduce((m, c) => Math.max(m, c.startTime + c.duration), 0);
}

function overlaps(clips: TimelineClip[], start: number, end: number): boolean {
  return clips.some((c) => c.startTime < end - 1e-6 && c.startTime + c.duration > start + 1e-6);
}

/**
 * Adds one clip per asset to the project, in order, and returns the new project
 * plus where each clip went. Videos and photos follow each other on the track;
 * music goes on the first audio track with room, or a new one.
 */
export function placeImportedMedia(
  project: StudioProject,
  items: { asset: MediaAsset; kind: ImportKind | 'model'; scene3d?: unknown }[],
  placement: ImportPlacement = {},
  idSeed: string = Date.now().toString(36)
): { project: StudioProject; placed: PlacedClip[] } {
  let tracks = project.tracks.map((t) => ({
    ...t,
    clips: placement.replace && !t.locked && t.type !== 'camera' ? [] : [...t.clips],
  }));
  const placed: PlacedClip[] = [];
  let cursor: number | undefined = placement.startTime;

  const ensureTrack = (type: TrackType, predicate: (t: (typeof tracks)[number]) => boolean) => {
    let t = tracks.find((tr) => tr.type === type && !tr.locked && predicate(tr));
    if (!t) {
      t = { ...createTrack(type, tracks.length + 1), clips: [] };
      t.id = `${t.id}_${idSeed}_${tracks.length}`;
      tracks = [...tracks, t];
    }
    return t;
  };

  items.forEach(({ asset, kind, scene3d }, i) => {
    const choice = placement.track ?? 'auto';
    const id = `clip_imp_${idSeed}_${i}`;
    if (kind === 'audio' || choice === 'audio') {
      if (kind !== 'audio') throw new Error(`"${asset.name}" is not an audio file, so it cannot go on an audio track.`);
      const start = placement.startTime ?? 0;
      const dur = Math.max(0.25, asset.duration);
      // a voice, music and effects each have their own track, so one can be changed without the others
      const role = asset.audioRole;
      const track = ensureTrack('audio', (t) => !overlaps(t.clips, start, start + dur) && (!role || t.clips.every((c) => c.audioRole === role)));
      if (role && !track.clips.length) track.label = ROLE_LABEL[role];
      track.clips.push({ ...baseClip(id, track.id, asset, 'audio', start, dur), ...(role ? { audioRole: role, volume: role === 'voice' ? 1 : 0.9, ...(role === 'music' ? {} : { fadeIn: 0, fadeOut: 0 }) } : {}) });
      track.subtitle = asset.name;
      placed.push({ clipId: id, assetId: asset.id, name: asset.name, kind, trackId: track.id, startTime: r3(start), duration: r3(dur) });
      return;
    }

    const type: TrackType = choice === 'overlay' ? 'overlay' : 'video';
    const track = ensureTrack(type, () => true);
    const dur = kind === 'model' ? 6 : kind === 'image' ? Math.max(0.5, placement.imageDuration ?? 3) : Math.max(0.25, asset.duration);
    const start = cursor ?? (type === 'overlay' ? 0 : trackEnd(track.clips));
    const clip = baseClip(id, track.id, asset, type === 'overlay' ? 'overlay' : 'video', start, dur);
    if (kind === 'model') { delete clip.assetId; clip.scene3d = scene3d; clip.sourceDuration = 3600; clip.pipScale = 1; }   // a live 3D scene, as long as wanted
    track.clips.push(clip);
    track.subtitle = asset.name;
    cursor = start + dur;
    placed.push({ clipId: id, assetId: asset.id, name: asset.name, kind, trackId: track.id, startTime: r3(start), duration: r3(dur) });
  });

  const duration = computeProjectDuration(tracks, 1);
  return { project: { ...project, tracks, duration }, placed };
}

/** For file pickers. Types and endings: phones often give .m4a, .opus or .glb no type at all. */
export const AUDIO_ACCEPT = 'audio/*,.mp3,.wav,.m4a,.aac,.ogg,.oga,.opus,.flac,.amr,.weba';
export const IMPORT_ACCEPT = `video/*,image/*,${AUDIO_ACCEPT},.mp4,.mov,.webm,.mkv,.m4v,.glb,.gltf,.obj,.fbx,.zip,.bin,.mtl,.ktx2,application/octet-stream`;

/** Second at which an imported sound begins: the first voice and the first music start with the video, unless the person chose a place with the playhead. */
export function soundStart(project: StudioProject, playhead: number, untouched: boolean, role: MediaAsset['audioRole'], assets: Record<string, MediaAsset>): number {
  if (!untouched) return playhead;
  return project.tracks.some((t) => t.clips.some((c) => c.assetId && assets[c.assetId]?.kind === 'audio' && assets[c.assetId].audioRole === role)) ? playhead : 0;
}
