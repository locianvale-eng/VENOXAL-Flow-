/**
 * Ready-made video formats (Reel, YouTube Short, Teaser, ...) so one request can
 * turn imported media into a finished edit: canvas shape and export settings,
 * cut rhythm (on the music's beats when there is music), transitions, color
 * grade, a title, captions and an end card.
 *
 * Pure: applyTemplate returns a new project for the editor to commit as one undo step.
 */
import type {
  AspectRatioOption,
  FrameRateOption,
  MediaAsset,
  ResolutionOption,
  StudioProject,
  TextAnimation,
  TextStyle,
  TimelineClip,
  TimelineTrack,
} from '../types/studio';
import { FILTER_PRESETS } from './colorGrading';
import { createTrack, SPEED_CURVE_PRESETS } from './timelineEngine';
import { cutPointsFromBeats, findMainVideoTrack, layoutMontage, uniformCutPoints, type BeatTransition } from './beatSync';

interface TextLook {
  fontSize: number;
  y: number;
  color: string;
  backgroundColor: string;
  strokeColor?: string;
  strokeWidth?: number;
  animation: TextAnimation;
}

export interface VideoTemplate {
  id: string;
  name: string;
  description: string;
  aspectRatio: AspectRatioOption;
  resolution: ResolutionOption;
  frameRate: FrameRateOption;
  /** Default length in seconds (the music or the footage can make it shorter). */
  targetDuration: number;
  maxDuration: number;
  /** Shot length when there is no music to follow. */
  cutSeconds: number;
  /** Shot length in beats when there is music. */
  beatsPerCut: number;
  transition: BeatTransition;
  transitionDuration: number;
  gradeId: string;
  gradeIntensity: number;
  titleSeconds: number;
  title: TextLook;
  caption: TextLook;
  endCard: TextLook & { seconds: number; defaultText: string };
}

const WHITE = '#FFFFFF';
const NO_BG = 'rgba(0, 0, 0, 0)';

export const VIDEO_TEMPLATES: VideoTemplate[] = [
  {
    id: 'reel',
    name: 'Instagram Reel',
    description: 'Vertical 9:16, about 15 s, fast cuts every 2 beats with flash cuts, vivid grade, bold centered captions.',
    aspectRatio: '9:16',
    resolution: '1080p',
    frameRate: 30,
    targetDuration: 15,
    maxDuration: 90,
    cutSeconds: 1.5,
    beatsPerCut: 2,
    transition: 'alternate',
    transitionDuration: 0.2,
    gradeId: 'anime-vivid',
    gradeIntensity: 70,
    titleSeconds: 2.2,
    title: { fontSize: 52, y: 42, color: WHITE, backgroundColor: NO_BG, strokeColor: '#000000', strokeWidth: 4, animation: 'scale-pop' },
    caption: { fontSize: 34, y: 70, color: WHITE, backgroundColor: NO_BG, strokeColor: '#000000', strokeWidth: 3, animation: 'scale-pop' },
    endCard: { seconds: 1.8, defaultText: 'Follow for more', fontSize: 40, y: 50, color: WHITE, backgroundColor: 'rgba(15, 17, 21, 0.6)', animation: 'fade' },
  },
  {
    id: 'youtube-short',
    name: 'YouTube Short',
    description: 'Vertical 9:16, about 30 s, a hook title at the top for the first 3 s, cuts every 4 beats, cinematic grade, lower captions.',
    aspectRatio: '9:16',
    resolution: '1080p',
    frameRate: 30,
    targetDuration: 30,
    maxDuration: 60,
    cutSeconds: 2.5,
    beatsPerCut: 4,
    transition: 'whip-pan',
    transitionDuration: 0.25,
    gradeId: 'cinematic',
    gradeIntensity: 60,
    titleSeconds: 3,
    title: { fontSize: 46, y: 16, color: WHITE, backgroundColor: 'rgba(220, 38, 38, 0.85)', animation: 'slide-up' },
    caption: { fontSize: 32, y: 76, color: WHITE, backgroundColor: 'rgba(15, 17, 21, 0.65)', animation: 'slide-up' },
    endCard: { seconds: 2, defaultText: 'Subscribe for more', fontSize: 38, y: 50, color: WHITE, backgroundColor: 'rgba(220, 38, 38, 0.85)', animation: 'scale-pop' },
  },
  {
    id: 'teaser',
    name: 'Cinematic teaser',
    description: 'Widescreen 2.39:1, about 20 s, slower cuts every 4 beats with fade-to-black, strong cinematic grade, centered title cards, "Coming soon" end card.',
    aspectRatio: '2.39:1',
    resolution: '1080p',
    frameRate: 24,
    targetDuration: 20,
    maxDuration: 120,
    cutSeconds: 2.2,
    beatsPerCut: 4,
    transition: 'fade-black',
    transitionDuration: 0.5,
    gradeId: 'cinematic',
    gradeIntensity: 85,
    titleSeconds: 2.5,
    title: { fontSize: 44, y: 50, color: WHITE, backgroundColor: NO_BG, animation: 'fade' },
    caption: { fontSize: 30, y: 50, color: WHITE, backgroundColor: NO_BG, animation: 'typewriter' },
    endCard: { seconds: 2.5, defaultText: 'Coming soon', fontSize: 40, y: 50, color: WHITE, backgroundColor: NO_BG, animation: 'fade' },
  },
  {
    id: 'youtube-video',
    name: 'YouTube video',
    description: 'Widescreen 16:9, 60 s unless you give a length (up to 2 hours), relaxed cuts every 8 beats with cross-dissolves, warm grade, lower-third title and captions.',
    aspectRatio: '16:9',
    resolution: '1080p',
    frameRate: 30,
    targetDuration: 60,
    maxDuration: 7200,
    cutSeconds: 5,
    beatsPerCut: 8,
    transition: 'cross-dissolve',
    transitionDuration: 0.5,
    gradeId: 'golden-dusk',
    gradeIntensity: 45,
    titleSeconds: 4,
    title: { fontSize: 40, y: 80, color: WHITE, backgroundColor: 'rgba(15, 17, 21, 0.7)', animation: 'slide-up' },
    caption: { fontSize: 30, y: 86, color: WHITE, backgroundColor: 'rgba(15, 17, 21, 0.65)', animation: 'fade' },
    endCard: { seconds: 3, defaultText: 'Thanks for watching', fontSize: 44, y: 50, color: WHITE, backgroundColor: 'rgba(15, 17, 21, 0.6)', animation: 'fade' },
  },
  {
    id: 'square-post',
    name: 'Square post',
    description: 'Square 1:1 for feeds, about 12 s, cuts every 4 beats with cross-dissolves, golden grade, centered captions.',
    aspectRatio: '1:1',
    resolution: '1080p',
    frameRate: 30,
    targetDuration: 12,
    maxDuration: 60,
    cutSeconds: 2,
    beatsPerCut: 4,
    transition: 'cross-dissolve',
    transitionDuration: 0.35,
    gradeId: 'golden-dusk',
    gradeIntensity: 60,
    titleSeconds: 2,
    title: { fontSize: 48, y: 46, color: WHITE, backgroundColor: NO_BG, strokeColor: '#000000', strokeWidth: 3, animation: 'scale-pop' },
    caption: { fontSize: 32, y: 80, color: WHITE, backgroundColor: 'rgba(15, 17, 21, 0.6)', animation: 'fade' },
    endCard: { seconds: 1.8, defaultText: '', fontSize: 40, y: 50, color: WHITE, backgroundColor: NO_BG, animation: 'fade' },
  },
];

export const VIDEO_TEMPLATE_IDS = VIDEO_TEMPLATES.map((t) => t.id) as [string, ...string[]];

export function getVideoTemplate(id: string): VideoTemplate | undefined {
  return VIDEO_TEMPLATES.find((t) => t.id === id);
}

export interface TemplateCaption {
  text: string;
  startTime?: number;
  duration?: number;
}

export interface ApplyTemplateOptions {
  title?: string;
  captions?: (string | TemplateCaption)[];
  /** End card text; '' for none. Defaults to the template's. */
  endText?: string;
  durationSec?: number;
  /** Beat times on the timeline; when given, cuts follow them. */
  beats?: number[];
}

export interface ApplyTemplateResult {
  project: StudioProject;
  durationSec: number;
  shots: number;
  textClips: number;
  usedBeats: boolean;
  notes: string[];
}

/** Text clips a template adds carry this prefix so re-applying replaces them instead of stacking. */
export const TEMPLATE_TEXT_PREFIX = 'clip_tpl_';

const r2 = (n: number) => Number(n.toFixed(2));

function textClip(trackId: string, id: string, text: string, start: number, duration: number, look: TextLook): TimelineClip {
  const style: TextStyle = {
    content: text,
    fontFamily: 'Plus Jakarta Sans',
    fontSize: look.fontSize,
    color: look.color,
    backgroundColor: look.backgroundColor,
    x: 50,
    y: look.y,
    textAlign: 'center',
    animation: look.animation,
    ...(look.strokeColor ? { strokeColor: look.strokeColor, strokeWidth: look.strokeWidth ?? 2 } : {}),
  };
  return {
    id,
    trackId,
    name: text.slice(0, 18) || 'Text',
    kind: 'text',
    startTime: r2(start),
    duration: r2(duration),
    mediaOffset: 0,
    sourceDuration: 30,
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
    textStyle: style,
  };
}

/** Longest stretch the music on unmuted audio tracks covers, starting at 0. */
function musicEnd(project: StudioProject): number {
  let end = 0;
  for (const t of project.tracks) {
    if (t.type !== 'audio' || t.muted) continue;
    for (const c of t.clips) if (!c.muted) end = Math.max(end, c.startTime + c.duration);
  }
  return end;
}

function trimTrackTo(track: TimelineTrack, end: number): TimelineTrack {
  const clips = track.clips
    .filter((c) => c.startTime < end - 0.05)
    .map((c) => {
      if (c.startTime + c.duration <= end + 1e-6) return c;
      const duration = r2(end - c.startTime);
      return { ...c, duration, fadeOut: track.type === 'audio' ? Math.min(1, duration / 2) : c.fadeOut };
    });
  return { ...track, clips };
}

/** Repeats the music on an audio track until `end`, when it stops too early. */
function repeatMusic(track: TimelineTrack, end: number): TimelineTrack {
  const last = track.clips.filter((c) => !c.muted).reduce<TimelineClip | null>((a, c) => (a && a.startTime + a.duration >= c.startTime + c.duration ? a : c), null);
  if (!last || last.duration < 3) return track;
  const more: TimelineClip[] = [];
  for (let start = last.startTime + last.duration, i = 1; start < end - 0.05; start += last.duration, i++) {
    more.push({ ...last, id: `${last.id}_again${i}`, startTime: r2(start), fadeIn: 0.05 });
  }
  if (more.length === 0) return track;
  return { ...track, clips: [...track.clips.map((c) => (c === last ? { ...c, fadeOut: 0.05 } : c)), ...more.map((c, i) => (i < more.length - 1 ? { ...c, fadeOut: 0.05 } : c))] };
}

export function applyTemplate(
  project: StudioProject,
  assets: Record<string, MediaAsset>,
  templateId: string,
  opts: ApplyTemplateOptions = {}
): ApplyTemplateResult {
  const tpl = getVideoTemplate(templateId);
  if (!tpl) throw new Error(`Unknown template "${templateId}". Use one of: ${VIDEO_TEMPLATE_IDS.join(', ')}.`);
  const notes: string[] = [];
  const videoTrack = findMainVideoTrack(project);
  if (!videoTrack || videoTrack.clips.length === 0) {
    throw new Error('The video track is empty. Import video or photos (import_media) before applying a template.');
  }

  // Length: what was asked, else the template default, but not past the music.
  const music = musicEnd(project);
  let duration = opts.durationSec ?? tpl.targetDuration;
  if (opts.durationSec === undefined && music > 3 && music < duration) {
    duration = music;
    notes.push(`Shortened to ${r2(music)} s to match the music.`);
  }
  duration = Math.max(3, Math.min(tpl.maxDuration, duration));

  // Cuts: on the beat when we have beats, otherwise at the template's rhythm.
  const beats = (opts.beats ?? []).filter((b) => b >= 0 && b <= duration);
  const usedBeats = beats.length >= 4;
  const boundaries = usedBeats
    ? cutPointsFromBeats(beats, tpl.beatsPerCut, 0, duration)
    : uniformCutPoints(0, duration, tpl.cutSeconds);
  if (!usedBeats) notes.push('No music beats found, so cuts follow the template rhythm instead.');
  const sources = [...videoTrack.clips].sort((a, b) => a.startTime - b.startTime);
  const shots = layoutMontage(sources, boundaries, assets, {
    trackId: videoTrack.id,
    transition: tpl.transition,
    transitionDuration: tpl.transitionDuration,
  });

  // Text: one track for the template's title, captions and end card.
  const stamp = Date.now().toString(36);
  let textTrack = project.tracks.find((t) => t.type === 'text' && !t.locked);
  const newTextTrack = !textTrack;
  if (!textTrack) textTrack = createTrack('text', project.tracks.length + 1);
  const texts: TimelineClip[] = [];
  const title = opts.title?.trim();
  if (title) texts.push(textClip(textTrack.id, `${TEMPLATE_TEXT_PREFIX}title_${stamp}`, title, 0, Math.min(tpl.titleSeconds, duration / 2), tpl.title));

  const endText = (opts.endText ?? tpl.endCard.defaultText).trim();
  const endSeconds = endText ? Math.min(tpl.endCard.seconds, duration / 4) : 0;
  const captionFrom = title ? Math.min(tpl.titleSeconds, duration / 2) : 0;
  const captionTo = duration - endSeconds;
  const captions = (opts.captions ?? [])
    .map((c) => (typeof c === 'string' ? { text: c } : c))
    .filter((c) => c.text && c.text.trim());
  if (captions.length > 0) {
    const slot = Math.max(0.8, (captionTo - captionFrom) / captions.length);
    captions.forEach((c, i) => {
      const start = c.startTime ?? captionFrom + i * slot;
      const dur = c.duration ?? Math.min(slot * 0.92, 4);
      if (start >= duration - 0.3) {
        notes.push(`Caption "${c.text.slice(0, 30)}" starts after the end and was left out.`);
        return;
      }
      texts.push(
        textClip(textTrack!.id, `${TEMPLATE_TEXT_PREFIX}cap${i}_${stamp}`, c.text.trim().slice(0, 120), start, Math.min(dur, duration - start), tpl.caption)
      );
    });
  }
  if (endText) texts.push(textClip(textTrack.id, `${TEMPLATE_TEXT_PREFIX}end_${stamp}`, endText, duration - endSeconds, endSeconds, tpl.endCard));

  const grade = FILTER_PRESETS.find((p) => p.id === tpl.gradeId);
  let tracks = project.tracks.map((t) => {
    if (t.id === videoTrack.id) return { ...t, clips: shots };
    if (t.id === textTrack!.id) {
      return { ...t, clips: [...t.clips.filter((c) => !c.id.startsWith(TEMPLATE_TEXT_PREFIX)), ...texts] };
    }
    return t;
  });
  if (newTextTrack) tracks = [...tracks, { ...textTrack, clips: texts }];
  if (music > 3 && music < duration - 1) {
    const longest = tracks.filter((t) => t.type === 'audio' && !t.muted && !t.locked).sort((a, b) => Math.max(0, ...b.clips.map((c) => c.startTime + c.duration)) - Math.max(0, ...a.clips.map((c) => c.startTime + c.duration)))[0];
    if (longest) {
      tracks = tracks.map((t) => (t === longest ? repeatMusic(t, duration) : t));
      notes.push(`The music (${r2(music)} s) repeats to fill the video.`);
    }
  }
  tracks = tracks.map((t) => (t.locked || t.type === 'camera' ? t : trimTrackTo(t, duration)));

  return {
    project: {
      ...project,
      tracks,
      duration: r2(duration),
      exportSettings: {
        ...project.exportSettings,
        aspectRatio: tpl.aspectRatio,
        resolution: tpl.resolution,
        frameRate: tpl.frameRate,
      },
      ...(grade
        ? { activeFilterPreset: grade.id, filterIntensity: tpl.gradeIntensity, adjustments: { ...grade.adjustments } }
        : {}),
    },
    durationSec: r2(duration),
    shots: shots.length,
    textClips: texts.length,
    usedBeats,
    notes,
  };
}

/** Compact description for list_templates. */
export function describeTemplates() {
  return VIDEO_TEMPLATES.map((t) => ({
    id: t.id,
    name: t.name,
    description: t.description,
    aspectRatio: t.aspectRatio,
    resolution: t.resolution,
    frameRate: t.frameRate,
    defaultDurationSec: t.targetDuration,
    maxDurationSec: t.maxDuration,
    defaultEndCard: t.endCard.defaultText,
  }));
}
