/**
 * Script to video: Claude writes the scenes (what is said, what is seen), the
 * server records the voice, and this builds the whole timeline in one go:
 * pictures timed to the voice, a title, on-screen text, captions of the spoken
 * words, music under the voice, canvas shape, grade and transitions.
 *
 * Pure: returns a new project for the editor to commit as one undo step.
 */
import type {
  AspectRatioOption,
  FrameRateOption,
  MediaAsset,
  ResolutionOption,
  StudioProject,
  TextStyle,
  TimelineClip,
  TimelineTrack,
  TransitionType,
} from '../types/studio';
import { FILTER_PRESETS } from './colorGrading';
import { createTrack, SPEED_CURVE_PRESETS } from './timelineEngine';
import { defaultCaptionStyle, type AutoCaptionStyle } from './review/captionCues';
import {
  makeVoiceoverCaptionClips,
  makeVoiceoverClip,
  stripUndefined,
  voiceCaptionCues,
  VOICEOVER_CAPTION_TRACK_LABEL,
  VOICEOVER_CLIP_PREFIX,
  VOICEOVER_TRACK_LABEL,
  type VoiceLine,
} from './voiceover';

import { chainMaps, expandScene, naturalSpec, syncLabels, type Order } from './scenes/presets';
import { fillOwn } from './geoFiles';
import { overlaySpec, sceneClip } from './scenes/sceneClips';

export const SCRIPT_VIDEO_PREFIX = 'clip_sv_';

const r3 = (n: number) => Number(n.toFixed(3));

export interface ScriptSceneInput {
  /** Recorded lines of this scene, in order, each with its audio asset and length. */
  voice: { asset: MediaAsset; text: string; duration: number }[];
  /** Pictures for the scene (video or image assets). Shown one after another, sharing the scene's time. */
  media: MediaAsset[];
  /** A ready-made scene (map, chart, timeline...) instead of pictures. */
  scene?: Order;
  /** Short text on screen for this scene (a headline, not the whole narration). */
  onScreenText?: string;
  /** Seconds to hold the picture after the last spoken line. */
  holdAfter?: number;
}

export interface BuildScriptVideoOptions {
  title?: string;
  /** Seconds before the first word (title shows here). Default 0.6, or 1.6 with a title. */
  leadIn?: number;
  /** Pause between spoken lines. Default 0.25 s. */
  lineGap?: number;
  /** Extra seconds at the end of each scene. Default 0.35 s. */
  sceneGap?: number;
  endText?: string;
  endSeconds?: number;
  aspectRatio?: AspectRatioOption;
  resolution?: ResolutionOption;
  frameRate?: FrameRateOption;
  gradeId?: string;
  gradeIntensity?: number;
  transition?: TransitionType;
  transitionDuration?: number;
  /** Slow zoom on photos (Ken Burns). Default true. */
  photoMotion?: boolean;
  music?: MediaAsset;
  /** Music volume under the voice, 0-1. Default 0.18. */
  musicVolume?: number;
  /** Look of the ready-made scenes. */
  look?: string;
  captions?: boolean;
  captionMaxLines?: number;
  captionStyle?: AutoCaptionStyle;
}

export interface ScriptVideoScene {
  index: number;
  start: number;
  duration: number;
  lines: VoiceLine[];
  shots: number;
}

export interface BuildScriptVideoResult {
  project: StudioProject;
  durationSec: number;
  scenes: ScriptVideoScene[];
  captionCount: number;
  notes: string[];
}

function textStyleFor(aspect: AspectRatioOption, kind: 'title' | 'headline' | 'end'): Omit<TextStyle, 'content'> {
  const vertical = aspect === '9:16';
  const base = {
    fontFamily: 'Plus Jakarta Sans',
    color: '#FFFFFF',
    x: 50,
    textAlign: 'center' as const,
    strokeColor: '#000000',
  };
  if (kind === 'title') {
    return { ...base, fontSize: vertical ? 54 : 60, y: vertical ? 40 : 44, backgroundColor: 'rgba(0, 0, 0, 0)', strokeWidth: 4, animation: 'scale-pop' };
  }
  if (kind === 'end') {
    return { ...base, fontSize: vertical ? 42 : 46, y: 50, backgroundColor: 'rgba(15, 17, 21, 0.6)', strokeWidth: 0, animation: 'fade' };
  }
  return { ...base, fontSize: vertical ? 40 : 44, y: vertical ? 22 : 16, backgroundColor: 'rgba(0, 0, 0, 0)', strokeWidth: 3, animation: 'slide-up' };
}

function textClip(trackId: string, id: string, content: string, start: number, duration: number, style: Omit<TextStyle, 'content'>): TimelineClip {
  return {
    id,
    trackId,
    name: content.slice(0, 18) || 'Text',
    kind: 'text',
    startTime: r3(start),
    duration: r3(duration),
    mediaOffset: 0,
    sourceDuration: duration,
    speed: 1,
    speedCurvePreset: 'Linear',
    speedCurve: [...SPEED_CURVE_PRESETS.Linear],
    opacity: 1,
    blendMode: 'source-over',
    volume: 0,
    muted: true,
    fadeIn: 0.2,
    fadeOut: 0.2,
    transitionIn: 'none',
    transitionOut: 'none',
    transitionDuration: 0,
    keyframes: [],
    textStyle: { ...style, content },
  };
}

function pictureClip(
  trackId: string,
  id: string,
  asset: MediaAsset,
  start: number,
  duration: number,
  opts: { transition: TransitionType; transitionDuration: number; motion: 'in' | 'out' | null; offset: number }
): TimelineClip {
  const isVideo = asset.kind === 'video';
  const srcDur = isVideo ? Math.max(0.1, asset.duration) : 3600;
  // A clip shorter than its slot is slowed down (never below 0.5x), else it loops from its start.
  let speed = 1;
  let offset = opts.offset;
  if (isVideo) {
    if (offset + duration > srcDur) offset = 0;
    if (duration > srcDur) speed = Math.max(0.5, srcDur / duration);
  }
  const keyframes =
    opts.motion && !isVideo
      ? [
          { id: `${id}_k0`, time: 0, x: 0, y: 0, scale: opts.motion === 'in' ? 1 : 1.15, rotation: 0, opacity: 1 },
          { id: `${id}_k1`, time: r3(duration), x: 0, y: 0, scale: opts.motion === 'in' ? 1.15 : 1, rotation: 0, opacity: 1 },
        ]
      : [];
  return {
    id,
    trackId,
    assetId: asset.id,
    name: asset.name,
    kind: 'video',
    startTime: r3(start),
    duration: r3(duration),
    mediaOffset: r3(offset),
    sourceDuration: srcDur,
    speed: Number(speed.toFixed(3)),
    speedCurvePreset: 'Linear',
    speedCurve: [...SPEED_CURVE_PRESETS.Linear],
    opacity: 1,
    blendMode: 'source-over',
    maskShape: 'none',
    pipX: 50,
    pipY: 50,
    pipScale: 1,
    pipRotation: 0,
    volume: isVideo ? 0.25 : 1,
    muted: false,
    fadeIn: 0,
    fadeOut: 0,
    transitionIn: opts.transition,
    transitionOut: 'none',
    transitionDuration: opts.transition === 'none' ? 0 : opts.transitionDuration,
    keyframes,
  };
}

function musicClips(trackId: string, asset: MediaAsset, total: number, volume: number, stamp: string): TimelineClip[] {
  const len = Math.max(1, asset.duration);
  const out: TimelineClip[] = [];
  for (let start = 0, i = 0; start < total - 0.05 && i < 1000; start += len, i++) {
    const duration = Math.min(len, total - start);
    out.push({
      id: `${SCRIPT_VIDEO_PREFIX}music_${stamp}_${i}`,
      trackId,
      assetId: asset.id,
      name: asset.name,
      kind: 'audio',
      startTime: r3(start),
      duration: r3(duration),
      mediaOffset: 0,
      sourceDuration: len,
      speed: 1,
      speedCurvePreset: 'Linear',
      speedCurve: [...SPEED_CURVE_PRESETS.Linear],
      opacity: 1,
      blendMode: 'source-over',
      volume,
      muted: false,
      fadeIn: i === 0 ? 0.5 : 0.05,
      fadeOut: start + duration >= total - 0.05 ? Math.min(1.5, duration / 2) : 0.05,
      transitionIn: 'none',
      transitionOut: 'none',
      transitionDuration: 0,
      keyframes: [],
      waveform: asset.waveform,
    });
  }
  return out;
}

function namedTrack(type: TimelineTrack['type'], label: string, subtitle: string, index: number, stamp: string): TimelineTrack {
  const t = createTrack(type, index);
  return { ...t, id: `${t.id}_${stamp}_${index}`, label, subtitle, clips: [] };
}

/**
 * Builds the full timeline for a narrated video. Clears every unlocked track
 * (the demo project included) and lays out: pictures, voiceover, music, title
 * and headline text, and captions of the spoken words.
 */
export function buildScriptVideo(
  project: StudioProject,
  scenesIn: ScriptSceneInput[],
  opts: BuildScriptVideoOptions = {},
  stamp: string = Date.now().toString(36)
): BuildScriptVideoResult {
  if (scenesIn.length === 0) throw new Error('A script video needs at least one scene.');
  const notes: string[] = [];
  const aspect = opts.aspectRatio ?? project.exportSettings.aspectRatio;
  const title = opts.title?.trim();
  const leadIn = Math.max(0, opts.leadIn ?? (title ? 1.6 : 0.6));
  const lineGap = Math.max(0, opts.lineGap ?? 0.25);
  const sceneGap = Math.max(0, opts.sceneGap ?? 0.35);
  const transition = opts.transition ?? 'cross-dissolve';
  const transitionDuration = Math.max(0, Math.min(1.5, opts.transitionDuration ?? 0.4));
  const photoMotion = opts.photoMotion ?? true;
  const endText = opts.endText?.trim() ?? '';
  const endSeconds = endText ? Math.max(1, Math.min(5, opts.endSeconds ?? 2)) : 0;

  // Fresh tracks: keep locked and camera tracks as they are, drop the rest.
  const kept = project.tracks.filter((t) => t.locked || t.type === 'camera').map((t) => (t.type === 'camera' ? { ...t, clips: [] } : t));
  let n = kept.length;
  const videoTrack = namedTrack('video', 'Video', 'Scenes', ++n, stamp);
  const overlayTrack = namedTrack('overlay', 'Overlays', 'Name strips, numbers', ++n, stamp);
  const voiceTrack = namedTrack('audio', VOICEOVER_TRACK_LABEL, 'Narration', ++n, stamp);
  const musicTrack = namedTrack('audio', 'Music', opts.music?.name ?? 'Music', ++n, stamp);
  const textTrack = namedTrack('text', 'Titles', 'Title and headlines', ++n, stamp);
  const capTrack = namedTrack('text', VOICEOVER_CAPTION_TRACK_LABEL, 'Spoken words', ++n, stamp);

  const scenes: ScriptVideoScene[] = [];
  const allLines: VoiceLine[] = [];
  let t = leadIn;
  let sceneStart = 0;
  let lastMap: Parameters<typeof chainMaps>[0][number] | null = null;
  scenesIn.forEach((scene, si) => {
    if (!scene.scene) lastMap = null;
    const lines: VoiceLine[] = [];
    scene.voice.forEach((v, li) => {
      const line = { text: v.text, start: r3(t), duration: r3(Math.max(0.05, v.duration)) };
      lines.push(line);
      voiceTrack.clips.push(makeVoiceoverClip(voiceTrack.id, v.asset, line, `${VOICEOVER_CLIP_PREFIX}${stamp}_${si}_${li}`));
      t = line.start + line.duration + (li < scene.voice.length - 1 ? lineGap : 0);
    });
    if (scene.voice.length === 0) t += 2.5; // a silent scene still gets screen time
    t += Math.max(0, scene.holdAfter ?? 0) + sceneGap;
    const sceneEnd = r3(t);
    const dur = sceneEnd - sceneStart;

    // Pictures share the scene time evenly.
    const media = scene.media.filter((m) => m.kind === 'video' || m.kind === 'image');
    if (scene.scene) {
      const id = `${SCRIPT_VIDEO_PREFIX}scene_${stamp}_${si}`, base = { look: opts.look, captions: opts.captions }, spec = expandScene(scene.scene, r3(dur), base), now = { spec, dur: r3(dur), order: scene.scene, transition: scene.scene.transition }, fly = lastMap ? chainMaps([lastMap, now])[1] : false;
      lastMap = now;
      syncLabels(spec, lines.flatMap((l) => { const ws = l.text.split(/\s+/).filter(Boolean), all = ws.reduce((a, w) => a + w.length + 1, 0); let at = 0; return ws.map((w) => { const o = { text: w, start: l.start - sceneStart + (l.duration * at) / all }; at += w.length + 1; return o; }); }));
      if (spec.scene === 'map') { naturalSpec(spec); fillOwn(spec, () => { throw new Error('own map files are read by the story tools (scripts/make.mjs), not by the open editor'); }); }
      videoTrack.clips.push(sceneClip(videoTrack.id, id, scene.scene.use, sceneStart, dur, spec, 'video', fly || si === 0 || scene.scene.transition === 'none' ? 'none' : transition, transitionDuration));
      const ov = overlaySpec(scene.scene, opts.look);
      if (ov) overlayTrack.clips.push(sceneClip(overlayTrack.id, `${id}_ov`, 'overlay', sceneStart, dur, ov, 'overlay'));
    } else if (media.length === 0) notes.push(`Scene ${si + 1} has no picture.`);
    const offsets = new Map<string, number>();
    media.forEach((asset, mi) => {
      const shotStart = sceneStart + (dur * mi) / media.length;
      const shotDur = dur / media.length;
      const firstShot = si === 0 && mi === 0;
      const offset = offsets.get(asset.id) ?? 0;
      offsets.set(asset.id, offset + shotDur);
      videoTrack.clips.push(
        pictureClip(videoTrack.id, `${SCRIPT_VIDEO_PREFIX}shot_${stamp}_${si}_${mi}`, asset, shotStart, shotDur, {
          transition: firstShot ? 'none' : transition,
          transitionDuration,
          motion: photoMotion ? ((si + mi) % 2 === 0 ? 'in' : 'out') : null,
          offset,
        })
      );
    });

    const headline = scene.onScreenText?.trim();
    if (headline) {
      const hStart = si === 0 && title ? Math.min(sceneEnd - 0.5, leadIn) : sceneStart + 0.2;
      textTrack.clips.push(
        textClip(textTrack.id, `${SCRIPT_VIDEO_PREFIX}head_${stamp}_${si}`, headline.slice(0, 80), hStart, Math.max(0.8, sceneEnd - hStart - 0.2), textStyleFor(aspect, 'headline'))
      );
    }
    scenes.push({ index: si, start: r3(sceneStart), duration: r3(dur), lines, shots: scene.scene ? 1 : media.length });
    allLines.push(...lines);
    sceneStart = sceneEnd;
  });

  // End card: extend the last scene's picture to cover it.
  let total = sceneStart;
  if (endSeconds > 0) {
    const last = videoTrack.clips[videoTrack.clips.length - 1];
    if (last) {
      last.duration = r3(last.duration + endSeconds);
      if (last.keyframes.length) last.keyframes[last.keyframes.length - 1].time = last.duration;
    }
    textTrack.clips.push(textClip(textTrack.id, `${SCRIPT_VIDEO_PREFIX}end_${stamp}`, endText.slice(0, 60), total, endSeconds, textStyleFor(aspect, 'end')));
    total += endSeconds;
  }
  total = r3(total);

  if (title) {
    const firstLine = allLines[0]?.start ?? total;
    textTrack.clips.push(
      textClip(textTrack.id, `${SCRIPT_VIDEO_PREFIX}title_${stamp}`, title.slice(0, 80), 0, Math.max(1, Math.min(firstLine + 1.2, total / 2)), textStyleFor(aspect, 'title'))
    );
    textTrack.clips.sort((a, b) => a.startTime - b.startTime);
  }

  if (opts.music) musicTrack.clips.push(...musicClips(musicTrack.id, opts.music, total, Math.max(0, Math.min(1, opts.musicVolume ?? 0.18)), stamp));

  let captionCount = 0;
  if ((opts.captions ?? true) && allLines.length > 0) {
    const cues = voiceCaptionCues(allLines, aspect, { maxLines: opts.captionMaxLines });
    const style = { ...defaultCaptionStyle(aspect), ...stripUndefined(opts.captionStyle ?? {}) };
    capTrack.clips.push(...makeVoiceoverCaptionClips(capTrack.id, cues, style, stamp));
    captionCount = cues.length;
  }

  const tracks = [...kept, videoTrack, overlayTrack, textTrack, capTrack, voiceTrack, musicTrack].filter(
    (tr) => tr.clips.length > 0 || tr.type === 'camera' || tr.locked || tr.id === videoTrack.id
  );
  // A fresh video starts from neutral colours unless a grade is asked for.
  const gradeId = opts.gradeId ?? 'original';
  const grade = FILTER_PRESETS.find((p) => p.id === gradeId);
  if (!grade) notes.push(`Unknown grade "${opts.gradeId}", left the colours as they were.`);

  return {
    project: {
      ...project,
      title: title || project.title,
      tracks,
      duration: total,
      exportSettings: {
        ...project.exportSettings,
        aspectRatio: aspect,
        ...(opts.resolution ? { resolution: opts.resolution } : {}),
        ...(opts.frameRate ? { frameRate: opts.frameRate } : {}),
      },
      ...(grade
        ? { activeFilterPreset: grade.id, filterIntensity: opts.gradeIntensity ?? (gradeId === 'original' ? 100 : 60), adjustments: { ...grade.adjustments } }
        : {}),
    },
    durationSec: total,
    scenes,
    captionCount,
    notes,
  };
}

/** Background colour pairs for scenes without footage (top, bottom). */
export const SCENE_BACKGROUNDS: [string, string][] = [
  ['#1E1B4B', '#7C3AED'],
  ['#0F172A', '#0EA5E9'],
  ['#3B0764', '#DB2777'],
  ['#052E16', '#16A34A'],
  ['#431407', '#EA580C'],
  ['#172554', '#14B8A6'],
];
