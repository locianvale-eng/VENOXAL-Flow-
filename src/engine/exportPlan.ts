import type { MediaAsset, ProceduralAudioStyle, StudioProject, TimelineClip } from '../types/studio';
import { getCanvasDimensions } from './exportEstimator';

/**
 * Pure, DOM-free planning for the video exporter: frame timing, output size, codec preferences
 * and the audio mixdown schedule. Kept separate so it can be unit-tested in Node.
 */

export type ExportContainer = 'mp4' | 'mov' | 'gif';
export type PlannedVideoCodec = 'avc' | 'hevc' | 'vp9' | 'av1';

export interface ExportPlan {
  container: ExportContainer;
  width: number;
  height: number;
  fps: number;
  /** Seconds of timeline rendered, starting at 0. */
  duration: number;
  totalFrames: number;
  /** Target video bitrate in bits per second. */
  videoBitrate: number;
  /** Video codecs to try, best first. The first one the browser can encode is used. */
  videoCodecs: PlannedVideoCodec[];
  includeAudio: boolean;
}

export const EXPORT_AUDIO_SAMPLE_RATE = 48000;
export const EXPORT_AUDIO_CHANNELS = 2;
/** GIF frames are capped to this many per second and this long side, which keeps files usable. */
export const GIF_MAX_FPS = 15;
export const GIF_MAX_LONG_SIDE = 960;

export interface PlanOptions {
  /** When set, render only the first N seconds (quick preview). */
  previewSeconds?: number;
}

export function planExport(project: StudioProject, options: PlanOptions = {}): ExportPlan {
  const settings = project.exportSettings;
  const container: ExportContainer =
    settings.format === 'GIF' ? 'gif' : settings.format === 'MOV' ? 'mov' : 'mp4';

  let { width, height } = getCanvasDimensions(settings.resolution, settings.aspectRatio, 1);
  let fps: number = settings.frameRate;

  if (container === 'gif') {
    const longSide = Math.max(width, height);
    if (longSide > GIF_MAX_LONG_SIDE) {
      const k = GIF_MAX_LONG_SIDE / longSide;
      width = Math.max(2, Math.round((width * k) / 2) * 2);
      height = Math.max(2, Math.round((height * k) / 2) * 2);
    }
    fps = Math.min(fps, GIF_MAX_FPS);
  }

  const projectDuration = Math.max(0.1, project.duration);
  const duration =
    options.previewSeconds && options.previewSeconds > 0
      ? Math.min(projectDuration, options.previewSeconds)
      : projectDuration;
  const totalFrames = Math.max(1, Math.ceil(duration * fps - 1e-6));

  const videoCodecs: PlannedVideoCodec[] =
    settings.codec === 'H.265' ? ['hevc', 'avc', 'vp9', 'av1'] : ['avc', 'hevc', 'vp9', 'av1'];

  return {
    container,
    width,
    height,
    fps,
    duration,
    totalFrames,
    videoBitrate: Math.max(500_000, Math.round(settings.bitrateMbps * 1_000_000)),
    videoCodecs,
    includeAudio: container !== 'gif',
  };
}

/** Timeline time of frame `index` (seconds). */
export function frameTime(index: number, fps: number): number {
  return index / fps;
}

/** Same visibility test the compositor uses, so exporter and renderer agree on which clips draw. */
export function isClipActiveAt(clip: TimelineClip, time: number): boolean {
  return time >= clip.startTime && time <= clip.startTime + clip.duration;
}

/** Volume envelope (0..1) of a clip at clip-local time, including fade in/out. */
export function clipFadeEnvelope(clip: Pick<TimelineClip, 'duration' | 'fadeIn' | 'fadeOut'>, localTime: number): number {
  let env = 1;
  if (clip.fadeIn > 0 && localTime < clip.fadeIn) {
    env *= Math.max(0, localTime / clip.fadeIn);
  }
  const remaining = clip.duration - localTime;
  if (clip.fadeOut > 0 && remaining < clip.fadeOut) {
    env *= Math.max(0, remaining / clip.fadeOut);
  }
  return Math.max(0, Math.min(1, env));
}

/** A piece of recorded audio (an audio file, or the soundtrack of a video file) placed on the timeline. */
export interface SampleAudioEvent {
  type: 'sample';
  clipId: string;
  assetId: string;
  source: 'audio-file' | 'video-file';
  /** Timeline seconds where the clip starts. */
  startTime: number;
  /** Timeline seconds the clip lasts (clamped to the render range). */
  duration: number;
  /** Seconds into the source where playback begins. */
  offset: number;
  speed: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  /** Full clip duration, used for the fade-out position even when the clip is cut by the render range. */
  clipDuration: number;
  /** voice clips make the music clips quieter while they speak */
  role?: import('../types/studio').AudioRole;
  /** Video soundtracks loop with the picture when the clip outlasts the file. */
  loop: boolean;
}

export interface ProceduralNoteEvent {
  type: 'note';
  clipId: string;
  style: ProceduralAudioStyle;
  /** Timeline seconds. */
  time: number;
  beatIndex: number;
  gain: number;
}

export type AudioMixEvent = SampleAudioEvent | ProceduralNoteEvent;

/** Gain the live engine applies to procedural notes, relative to clip volume. */
const PROCEDURAL_NOTE_GAIN = 0.16;

/** Seconds between procedural notes for a style. Shared by live playback and export. */
export function proceduralStepSeconds(style: ProceduralAudioStyle): number {
  return style === 'lofi-beat' ? 0.5 : style === 'taiko-hit' ? 0.85 : 0.75;
}

/**
 * Everything that should be heard in the export, from audio tracks (uploaded, generated, SFX and
 * built-in procedural music) and from the soundtracks of video clips on video and overlay tracks.
 */
export function collectAudioEvents(
  project: StudioProject,
  assets: Record<string, MediaAsset>,
  renderDuration: number = project.duration
): AudioMixEvent[] {
  const events: AudioMixEvent[] = [];

  for (const track of project.tracks) {
    if (!track.visible || track.muted) continue;
    const isAudioTrack = track.type === 'audio';
    const isVisualTrack = track.type === 'video' || track.type === 'overlay';
    if (!isAudioTrack && !isVisualTrack) continue;

    for (const clip of track.clips) {
      if (clip.muted || clip.volume <= 0) continue;
      if (clip.startTime >= renderDuration) continue;
      const asset = clip.assetId ? assets[clip.assetId] : undefined;
      const duration = Math.min(clip.duration, renderDuration - clip.startTime);
      if (duration <= 0) continue;

      if (isAudioTrack && (!asset || asset.kind === 'procedural-audio')) {
        const style: ProceduralAudioStyle = asset?.audioStyle || 'shrine-koto';
        const step = proceduralStepSeconds(style);
        const firstBeat = Math.ceil(clip.startTime / step - 1e-9);
        const lastTime = clip.startTime + duration;
        for (let beat = firstBeat; beat * step <= lastTime + 1e-9; beat++) {
          const time = beat * step;
          const env = clipFadeEnvelope(clip, time - clip.startTime);
          const gain = clip.volume * env;
          if (gain <= 0.02) continue;
          events.push({
            type: 'note',
            clipId: clip.id,
            style,
            time,
            beatIndex: beat,
            gain: gain * PROCEDURAL_NOTE_GAIN,
          });
        }
        continue;
      }

      if (!asset || !asset.objectUrl) continue;
      const isAudioFile = isAudioTrack && asset.kind === 'audio';
      const isVideoFile = isVisualTrack && asset.kind === 'video';
      if (!isAudioFile && !isVideoFile) continue;

      events.push({
        type: 'sample',
        clipId: clip.id,
        assetId: asset.id,
        source: isAudioFile ? 'audio-file' : 'video-file',
        startTime: clip.startTime,
        duration,
        offset: Math.max(0, clip.mediaOffset),
        speed: Math.max(0.25, Math.min(4, clip.speed || 1)),
        // Up to 2x so Claude can boost quiet sources (set_volume); the mix limiter stops clipping.
        volume: Math.max(0, Math.min(2, clip.volume)),
        fadeIn: Math.max(0, clip.fadeIn),
        fadeOut: Math.max(0, clip.fadeOut),
        clipDuration: clip.duration,
        role: isAudioFile ? clip.audioRole ?? asset.audioRole : undefined,
        loop: isVideoFile,
      });
    }
  }

  return events;
}

export function exportFileName(project: StudioProject, plan: ExportPlan, preview: boolean): string {
  const safeTitle = project.title.replace(/[^a-zA-Z0-9_-]/g, '_') || 'Venoxal_Export';
  const res = plan.container === 'gif' ? `${plan.width}x${plan.height}` : project.exportSettings.resolution;
  const suffix = preview ? '_preview' : '';
  return `${safeTitle}_${res}_${plan.fps}fps${suffix}.${plan.container}`;
}
