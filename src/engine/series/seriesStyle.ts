/**
 * A saved look for a channel series, and how it is put on an episode: shape, grade, title and caption style, and the
 * intro/outro cards. The cards sit ON the first/last seconds (nothing is shifted), so there is no blank lead-in, and
 * running it again replaces them. Pure (tested); files are read and written by server/seriesTools.ts.
 */
import type { AspectRatioOption, StudioProject, TextStyle, TimelineClip, TimelineTrack } from '../../types/studio';
import { FILTER_PRESETS } from '../colorGrading';
import { isAutoCaption, type AutoCaptionStyle } from '../review/captionCues';
import { createTrack } from '../timelineEngine';
import { fitTitleText } from '../titleFit';
import { addStyledTitle, findTitleStyle, styleWithPreset } from '../titleStyles';
import { VOICEOVER_CAPTION_TRACK_LABEL } from '../voiceover';

export interface SeriesCard { text: string; subtitle?: string; seconds: number; styleId?: string; background?: string }
export interface SeriesEpisode { number: number; title: string; madeAt: string; video?: string; project?: string }
export interface SeriesStyle {
  name: string;
  slug: string;
  description?: string;
  aspectRatio: AspectRatioOption;
  titleStyleId: string;
  captionStyle?: AutoCaptionStyle;
  gradeId?: string;
  gradeIntensity?: number;
  musicMood?: string;
  musicVolume?: number;
  voice?: string;
  language?: string;
  templateId?: string;
  intro?: SeriesCard;
  outro?: SeriesCard;
  episodeTitleFormat: string;
  nextEpisode: number;
  episodes: SeriesEpisode[];
  updatedAt: string;
}

export const SERIES_TRACK_LABEL = 'Series cards';
const CARD_PREFIX = 'clip_title_series_';
const DEFAULT_CARD_BG = 'rgba(10, 11, 15, 0.92)';
const r3 = (n: number) => Math.round(n * 1000) / 1000;

export function seriesSlug(name: string): string {
  const slug = name.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  if (!slug) throw new Error('The series name needs at least one letter or number.');
  return slug;
}

export function fillTemplate(format: string, v: { series: string; n: number; title: string }): string {
  return format.replace(/\{(series|n|title)\}/g, (_, k: 'series' | 'n' | 'title') => String(v[k]));
}

export function newSeriesStyle(partial: Partial<SeriesStyle> & { name: string }, now: Date = new Date()): SeriesStyle {
  return {
    aspectRatio: '9:16',
    titleStyleId: 'clean-title',
    episodeTitleFormat: '{series} #{n}: {title}',
    nextEpisode: 1,
    episodes: [],
    ...partial,
    slug: seriesSlug(partial.name),
    updatedAt: now.toISOString(),
  };
}

const isCaption = (track: TimelineTrack, clip: TimelineClip) => isAutoCaption(clip) || track.label === VOICEOVER_CAPTION_TRACK_LABEL || track.label === 'Auto captions';
const isCard = (clip: TimelineClip) => clip.id.startsWith(CARD_PREFIX);

/** The look of the open video, as a starting point for a new series. */
export function styleFromProject(project: StudioProject): Partial<SeriesStyle> {
  const out: Partial<SeriesStyle> = { aspectRatio: project.exportSettings.aspectRatio };
  if (project.activeFilterPreset && project.activeFilterPreset !== 'original') {
    out.gradeId = project.activeFilterPreset;
    out.gradeIntensity = project.filterIntensity;
  }
  for (const track of project.tracks) {
    if (track.type !== 'text') continue;
    for (const clip of track.clips) {
      const s = clip.textStyle;
      if (!s || isCard(clip)) continue;
      if (isCaption(track, clip)) out.captionStyle ??= { fontSize: s.fontSize, y: s.y, color: s.color, backgroundColor: s.backgroundColor };
      else out.titleStyleId ??= ['clean-title', 'desi-pop', 'breaking-news', 'quote-card'].find((id) => sameLook(s, id)) ?? undefined;
    }
  }
  if (!out.titleStyleId) delete out.titleStyleId;
  return out;
}
function sameLook(s: TextStyle, id: string): boolean {
  const p = findTitleStyle(id);
  return !!p && p.fontFamily === s.fontFamily && p.color.toLowerCase() === s.color.toLowerCase();
}

/** Makes one music clip cover the whole video (trimmed, or looped when it is shorter) with a fade at the end. */
export function fitMusicClip(project: StudioProject, clipId: string, durationSec: number, volume: number): StudioProject {
  const total = Math.max(0.5, durationSec);
  let found = false;
  const tracks = project.tracks.map((t) => {
    const clip = t.clips.find((c) => c.id === clipId);
    if (!clip) return t;
    found = true;
    const len = Math.max(0.5, clip.sourceDuration || clip.duration);
    const parts: TimelineClip[] = [];
    for (let at = 0, i = 0; at < total - 0.05 && i < 200; at += len, i++) {
      const duration = Math.min(len, total - at), last = at + duration >= total - 0.05;
      parts.push({
        ...clip, id: i ? `${clip.id}_loop${i}` : clip.id, startTime: r3(at), duration: r3(duration), mediaOffset: 0, speed: 1, volume, muted: false,
        fadeIn: i ? 0.05 : 0.5, fadeOut: last ? Math.min(1.5, duration / 2) : 0.05,
      });
    }
    return { ...t, clips: [...t.clips.filter((c) => c.id !== clipId && !c.id.startsWith(`${clipId}_loop`)), ...parts] };
  });
  if (!found) throw new Error(`Music clip "${clipId}" is not in the video.`);
  return { ...project, tracks, duration: r3(total) };
}

export function applySeriesStyle(
  project: StudioProject,
  style: SeriesStyle,
  ep: { episodeNumber: number; episodeTitle: string }
): { project: StudioProject; title: string; changes: string[] } {
  const vars = { series: style.name, n: ep.episodeNumber, title: ep.episodeTitle };
  const title = fillTemplate(style.episodeTitleFormat, vars);
  const changes: string[] = [];
  const total = project.duration;
  const preset = findTitleStyle(style.titleStyleId);

  // Restyle, dropping the cards of an earlier run.
  let tracks = project.tracks
    .map((t) => ({
      ...t,
      clips: t.clips.filter((c) => !isCard(c)).map((c) => {
        if (t.type !== 'text' || t.locked || !c.textStyle) return c;
        if (isCaption(t, c)) return style.captionStyle ? { ...c, textStyle: { ...c.textStyle, ...definedOnly(style.captionStyle) } } : c;
        return preset ? { ...c, textStyle: { ...styleWithPreset(c.textStyle, preset), fontSize: c.textStyle.fontSize, x: c.textStyle.x, y: c.textStyle.y } } : c;
      }),
    }))
    .filter((t) => !(t.label === SERIES_TRACK_LABEL && t.clips.length === 0));
  if (style.captionStyle) changes.push('caption look');
  if (preset) changes.push(`title style ${preset.id}`);

  let next: StudioProject = { ...project, title, tracks, exportSettings: { ...project.exportSettings, aspectRatio: style.aspectRatio } };
  if (project.exportSettings.aspectRatio !== style.aspectRatio) changes.push(`shape ${style.aspectRatio}`);
  const grade = FILTER_PRESETS.find((p) => p.id === style.gradeId);
  if (grade) {
    next = { ...next, activeFilterPreset: grade.id, filterIntensity: style.gradeIntensity ?? (grade.id === 'original' ? 100 : 60), adjustments: { ...grade.adjustments } };
    changes.push(`grade ${grade.id}`);
  }

  // Cards never cover more than 40 % of the video each.
  const place = (card: SeriesCard | undefined, which: 'intro' | 'outro') => {
    if (!card) return;
    const seconds = r3(Math.min(card.seconds ?? 2, total * 0.4));
    if (seconds < 0.5) { changes.push(`${which} card skipped (video too short)`); return; }
    const styleId = card.styleId ?? style.titleStyleId, start = which === 'intro' ? 0 : r3(total - seconds);
    const lines = [fillTemplate(card.text, vars), card.subtitle ? fillTemplate(card.subtitle, vars) : ''];
    const fitted = fitTitleText(lines, findTitleStyle(styleId)?.fontSize ?? 58, style.aspectRatio);
    let track = tracks.find((t) => t.label === SERIES_TRACK_LABEL);
    if (!track) { track = { ...createTrack('text', next.tracks.length + 1), id: `track_series_cards_${style.slug}`, label: SERIES_TRACK_LABEL, subtitle: style.name, clips: [] }; }
    const made = addStyledTitle({ ...next, tracks: [track] }, { text: fitted.content, styleId, startTime: start, duration: seconds, y: 45, fontSize: fitted.fontSize, idSeed: `series_${which}` });
    const clip = { ...made.clip, duration: seconds, textStyle: { ...made.clip.textStyle!, backgroundColor: card.background ?? DEFAULT_CARD_BG } };
    // titles and captions would sit under the card: they wait until it is gone (or stop when it starts)
    const cleared = next.tracks.filter((t) => t.id !== track!.id).map((t) => (t.type !== 'text' || t.locked ? t : { ...t, clips: t.clips.flatMap((c) => clearOf(c, start, start + seconds, which)) }));
    tracks = [...cleared, { ...track, clips: [...track.clips, clip] }];
    next = { ...next, tracks };
    changes.push(`${which} card`);
  };
  place(style.intro, 'intro');
  place(style.outro, 'outro');
  return { project: { ...next, duration: total }, title, changes };
}

/** Trims a non-caption title that would be covered by a card; captions stay (they belong to the voice and sit lower). */
function clearOf(c: TimelineClip, a: number, b: number, which: 'intro' | 'outro'): TimelineClip[] {
  const end = c.startTime + c.duration, y = c.textStyle?.y ?? 50;
  if (end <= a || c.startTime >= b || y < 25 || y > 65) return [c];
  const from = which === 'intro' ? Math.max(c.startTime, b) : c.startTime, to = which === 'outro' ? Math.min(end, a) : end;
  return to - from < 0.4 ? [] : [{ ...c, startTime: r3(from), duration: r3(to - from) }];
}
const definedOnly = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
