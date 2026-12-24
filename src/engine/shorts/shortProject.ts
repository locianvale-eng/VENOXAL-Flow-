/**
 * Cuts one Short out of a long project: keeps only the chosen time range,
 * moves it to the start, makes it vertical, and adds captions from the
 * transcript and a hook title at the top. Pure (tested); the camera follow
 * (auto_reframe) runs afterwards in the browser.
 */
import type { AspectRatioOption, StudioProject, TimelineClip, TimelineTrack } from '../../types/studio';
import {
  applyAutoCaptions,
  buildCaptionCues,
  defaultCueOptions,
  isAutoCaption,
  type AutoCaptionStyle,
  type TranscriptWord,
} from '../review/captionCues';
import { addStyledTitle, findTitleStyle } from '../titleStyles';
import { fitTitleText } from '../titleFit';

export interface ShortRange {
  start: number;
  end: number;
}

export interface BuildShortOptions {
  /** Id and title for the new project. */
  id: string;
  title: string;
  aspectRatio?: AspectRatioOption;
  /** Transcript of the whole long video (absolute times). */
  words?: TranscriptWord[];
  captions?: boolean;
  captionStyle?: AutoCaptionStyle;
  captionMaxLines?: 1 | 2;
  hook?: string;
  hookStyleId?: string;
  hookSeconds?: number;
  /** 0-100, vertical centre of the hook (top of the frame by default). */
  hookY?: number;
  /** Short fade at both ends. */
  fadeSeconds?: number;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** The part of one clip that falls inside the range, moved so the range starts at 0. */
export function cutClip(clip: TimelineClip, range: ShortRange): TimelineClip | null {
  const cs = clip.startTime;
  const ce = clip.startTime + clip.duration;
  const os = Math.max(cs, range.start);
  const oe = Math.min(ce, range.end);
  if (oe - os < 0.05) return null;
  const cutHead = os - cs;
  const isText = clip.kind === 'text';
  const keyframes = clip.keyframes
    .filter((k) => k.time >= cutHead - 1e-6 && k.time <= cutHead + (oe - os) + 1e-6)
    .map((k) => ({ ...k, time: r3(k.time - cutHead) }));
  return {
    ...clip,
    startTime: r3(os - range.start),
    duration: r3(oe - os),
    mediaOffset: isText ? clip.mediaOffset : r3(clip.mediaOffset + cutHead * clip.speed),
    keyframes,
    transitionIn: os > cs ? 'none' : clip.transitionIn,
    transitionOut: oe < ce ? 'none' : clip.transitionOut,
    fadeIn: os > cs ? 0 : clip.fadeIn,
    fadeOut: oe < ce ? 0 : clip.fadeOut,
  };
}

/** Words inside the range, moved to start at 0. */
export function wordsInRange(words: TranscriptWord[], range: ShortRange): TranscriptWord[] {
  return words
    .filter((w) => w.end > range.start + 0.05 && w.start < range.end - 0.05)
    .map((w) => ({ text: w.text, start: r3(Math.max(0, w.start - range.start)), end: r3(Math.min(range.end, w.end) - range.start) }));
}

export function buildShortProject(source: StudioProject, range: ShortRange, opts: BuildShortOptions): StudioProject {
  const start = Math.max(0, range.start);
  const end = Math.min(source.duration, range.end);
  if (end - start < 1) throw new Error(`The range ${range.start}-${range.end}s is shorter than 1 second or outside the video (${source.duration}s).`);
  const dur = r3(end - start);
  const r = { start, end };
  const addCaptions = opts.captions !== false && !!opts.words?.length;

  const tracks: TimelineTrack[] = source.tracks.map((t) => ({
    ...t,
    clips: t.clips
      // The long video's own auto captions are rebuilt for the new frame.
      .filter((c) => !(addCaptions && isAutoCaption(c)))
      .map((c) => cutClip(c, r))
      .filter((c): c is TimelineClip => c !== null),
    cameraNodes: t.cameraNodes
      ?.filter((n) => n.time >= start && n.time <= end)
      .map((n) => ({ ...n, time: r3(n.time - start) })),
  }))
    // An emptied captions track would otherwise catch the hook title.
    .filter((t) => !(addCaptions && t.type === 'text' && t.label === 'Auto captions' && t.clips.length === 0));

  // Gentle fade on the picture at both ends so the loop does not pop.
  const fade = Math.max(0, Math.min(1, opts.fadeSeconds ?? 0.2));
  const mainVideo = tracks.find((t) => t.type === 'video' && t.clips.length);
  if (mainVideo && fade > 0) {
    const sorted = [...mainVideo.clips].sort((a, b) => a.startTime - b.startTime);
    const first = sorted[0].id;
    const last = sorted[sorted.length - 1].id;
    mainVideo.clips = mainVideo.clips.map((c) => ({
      ...c,
      fadeIn: c.id === first && c.startTime < 0.05 ? Math.max(c.fadeIn, fade) : c.fadeIn,
      fadeOut: c.id === last ? Math.max(c.fadeOut, fade) : c.fadeOut,
    }));
  }

  const aspect = opts.aspectRatio ?? '9:16';
  let project: StudioProject = {
    ...source,
    id: opts.id,
    title: opts.title,
    duration: dur,
    tracks,
    thumbnailDataUrl: undefined,
    exportSettings: { ...source.exportSettings, aspectRatio: aspect },
    updatedAt: Date.now(),
  };

  // Hook first, so it gets its own text track and never sits on the captions' track.
  const hook = opts.hook?.trim();
  if (hook) {
    const hookSeconds = Math.max(1, Math.min(dur, opts.hookSeconds ?? 3));
    const styleId = opts.hookStyleId ?? 'clean-title';
    const fitted = fitTitleText([hook], findTitleStyle(styleId)?.fontSize ?? 58, aspect);
    project = addStyledTitle(project, {
      text: fitted.content,
      styleId,
      startTime: 0,
      duration: hookSeconds,
      y: opts.hookY ?? 20,
      fontSize: fitted.fontSize,
      idSeed: `hook_${opts.id}`,
    }).project;
  }
  if (addCaptions) {
    const cueOpts = defaultCueOptions(aspect);
    if (opts.captionMaxLines) cueOpts.maxLines = opts.captionMaxLines;
    const cues = buildCaptionCues(wordsInRange(opts.words!, r), cueOpts);
    if (cues.length) project = applyAutoCaptions(project, cues, { replace: true, style: opts.captionStyle });
  }

  // Text and audio clips can not run past the cut.
  project = { ...project, duration: dur };
  return project;
}
