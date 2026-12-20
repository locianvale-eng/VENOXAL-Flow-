/**
 * Ready-made title designs for English titles (the default), and Hindi
 * (Devanagari) or Hinglish ones, with the free bundled fonts (every font has
 * both English and Devanagari letters). Pure: adds or restyles text clips on a project, so
 * the editor can commit the result as one undo step.
 */
import type { StudioProject, TextAnimation, TextStyle, TimelineClip } from '../types/studio';
import { findFont, HINDI_FONTS, nearestWeight } from './hindiFonts';
import { computeProjectDuration, createTrack, SPEED_CURVE_PRESETS } from './timelineEngine';

export interface TitleStyle {
  id: string;
  name: string;
  /** When to use it. */
  use: string;
  fontFamily: string;
  fontWeight: number;
  fontSize: number;
  color: string;
  backgroundColor: string;
  strokeColor?: string;
  strokeWidth?: number;
  animation: TextAnimation;
  /** Default vertical position, 0-100 % of the frame. */
  y: number;
  /** Default seconds on screen. */
  duration: number;
}

const NO_BG = 'rgba(0, 0, 0, 0)';

export const TITLE_STYLES: TitleStyle[] = [
  // English-first styles come first; the Hindi-flavoured ones follow.
  { id: 'clean-title', name: 'Clean Title', use: 'Default English title or hook: modern, clean, works on any video', fontFamily: 'Mukta', fontWeight: 800, fontSize: 58, color: '#FFFFFF', backgroundColor: NO_BG, strokeColor: '#0B0B0F', strokeWidth: 4, animation: 'slide-up', y: 42, duration: 3 },
  { id: 'reel-caption', name: 'Reel Caption', use: 'Spoken-word captions on 9:16 reels, word by word', fontFamily: 'Mukta', fontWeight: 800, fontSize: 40, color: '#FFFFFF', backgroundColor: NO_BG, strokeColor: '#000000', strokeWidth: 6, animation: 'word-by-word', y: 70, duration: 2.5 },
  { id: 'clean-subtitle', name: 'Clean Subtitle', use: 'Plain subtitles at the bottom', fontFamily: 'Noto Sans Devanagari', fontWeight: 600, fontSize: 34, color: '#FFFFFF', backgroundColor: 'rgba(0, 0, 0, 0.6)', animation: 'fade', y: 86, duration: 3 },
  { id: 'bold-impact', name: 'Bold Impact', use: 'Sports, gym, motivation, countdowns', fontFamily: 'Teko', fontWeight: 600, fontSize: 84, color: '#FFFFFF', backgroundColor: NO_BG, strokeColor: '#DC2626', strokeWidth: 4, animation: 'scale-pop', y: 46, duration: 2 },
  { id: 'lower-third', name: 'Lower Third', use: 'Name and place of a speaker', fontFamily: 'Hind', fontWeight: 600, fontSize: 32, color: '#FFFFFF', backgroundColor: 'rgba(15, 17, 21, 0.8)', animation: 'slide-up', y: 84, duration: 4 },
  { id: 'cinematic-serif', name: 'Cinematic Serif', use: 'Documentary or film chapter titles', fontFamily: 'Martel', fontWeight: 800, fontSize: 50, color: '#F8FAFC', backgroundColor: NO_BG, animation: 'wipe', y: 50, duration: 3.5 },
  { id: 'quote-card', name: 'Quote Card', use: 'Quotes, tips and key facts on a dark box', fontFamily: 'Martel', fontWeight: 700, fontSize: 42, color: '#FFFFFF', backgroundColor: 'rgba(10, 11, 15, 0.7)', animation: 'fade', y: 50, duration: 4 },
  { id: 'handwritten-note', name: 'Handwritten Note', use: 'Vlogs, diary style and personal stories', fontFamily: 'Kalam', fontWeight: 700, fontSize: 44, color: '#FFFFFF', backgroundColor: NO_BG, strokeColor: '#1F2937', strokeWidth: 2, animation: 'typewriter', y: 30, duration: 3.5 },
  { id: 'breaking-news', name: 'Breaking News', use: 'News-style lower third or alert', fontFamily: 'Khand', fontWeight: 700, fontSize: 40, color: '#FFFFFF', backgroundColor: 'rgba(220, 38, 38, 0.92)', animation: 'wipe', y: 82, duration: 4 },
  { id: 'desi-pop', name: 'Desi Pop', use: 'Fun reels and YouTube hooks, thumbnail style (great for Hinglish)', fontFamily: 'Baloo 2', fontWeight: 800, fontSize: 60, color: '#FFE600', backgroundColor: NO_BG, strokeColor: '#000000', strokeWidth: 6, animation: 'bounce', y: 40, duration: 2.5 },
  { id: 'bollywood-gold', name: 'Bollywood Gold', use: 'Big film-poster title or hook (great for Hindi)', fontFamily: 'Rozha One', fontWeight: 400, fontSize: 66, color: '#FFD24A', backgroundColor: NO_BG, strokeColor: '#3B0A0A', strokeWidth: 5, animation: 'scale-pop', y: 42, duration: 3 },
  { id: 'festival', name: 'Festival', use: 'Diwali, Holi, wedding and celebration greetings', fontFamily: 'Yatra One', fontWeight: 400, fontSize: 62, color: '#FF4FA3', backgroundColor: NO_BG, strokeColor: '#FFFFFF', strokeWidth: 3, animation: 'bounce', y: 44, duration: 3.5 },
  { id: 'devotional', name: 'Devotional', use: 'Bhajan, aarti, festival wishes, spiritual quotes (Hindi)', fontFamily: 'Tiro Devanagari Hindi', fontWeight: 400, fontSize: 54, color: '#FF9933', backgroundColor: NO_BG, strokeColor: '#3A1400', strokeWidth: 3, animation: 'glow', y: 45, duration: 4 },
  { id: 'shayari', name: 'Shayari', use: 'Poetry, quotes and romantic lines, word by word (Hindi / Urdu)', fontFamily: 'Amita', fontWeight: 700, fontSize: 46, color: '#FDE68A', backgroundColor: 'rgba(10, 10, 20, 0.35)', animation: 'word-by-word', y: 50, duration: 5 },
];

export const TITLE_STYLE_IDS = TITLE_STYLES.map((s) => s.id) as [string, ...string[]];

export function findTitleStyle(id: string): TitleStyle | undefined {
  return TITLE_STYLES.find((s) => s.id === id);
}

/** Text style fields a preset sets (position and content are left alone). */
export function presetTextStyle(preset: TitleStyle): Omit<TextStyle, 'content' | 'x' | 'y'> {
  return {
    fontFamily: preset.fontFamily,
    fontWeight: preset.fontWeight,
    fontSize: preset.fontSize,
    color: preset.color,
    backgroundColor: preset.backgroundColor,
    strokeColor: preset.strokeColor,
    strokeWidth: preset.strokeWidth ?? 0,
    textAlign: 'center',
    animation: preset.animation,
  };
}

export interface TitleOverrides {
  fontFamily?: string;
  fontSize?: number;
  color?: string;
  animation?: TextAnimation;
  x?: number;
  y?: number;
}

/** Applies a preset (plus overrides) to an existing text style. */
export function styleWithPreset(base: TextStyle, preset: TitleStyle, o: TitleOverrides = {}): TextStyle {
  const next: TextStyle = { ...base, ...presetTextStyle(preset) };
  if (o.fontFamily) {
    const font = findFont(o.fontFamily);
    next.fontFamily = font?.family ?? o.fontFamily;
    if (font) next.fontWeight = nearestWeight(font, next.fontWeight ?? 700);
  }
  if (o.fontSize !== undefined) next.fontSize = Math.max(12, Math.min(200, o.fontSize));
  if (o.color) next.color = o.color;
  if (o.animation) next.animation = o.animation;
  if (o.x !== undefined) next.x = Math.max(0, Math.min(100, o.x));
  if (o.y !== undefined) next.y = Math.max(0, Math.min(100, o.y));
  return next;
}

export interface AddTitleOptions extends TitleOverrides {
  text: string;
  styleId: string;
  startTime?: number;
  duration?: number;
  /** For stable ids in tests. */
  idSeed?: string;
}

const r2 = (n: number) => Number(n.toFixed(2));

/** Adds a styled title on the first unlocked text track (or a new one). */
export function addStyledTitle(project: StudioProject, opts: AddTitleOptions): { project: StudioProject; clip: TimelineClip } {
  const preset = findTitleStyle(opts.styleId);
  if (!preset) throw new Error(`Unknown title style "${opts.styleId}". Use one of: ${TITLE_STYLE_IDS.join(', ')}.`);
  const text = opts.text.trim();
  if (!text) throw new Error('Title text is empty.');
  const start = r2(Math.max(0, opts.startTime ?? 0));
  const duration = r2(Math.max(0.5, Math.min(30, opts.duration ?? preset.duration)));

  const existing = project.tracks.find((t) => t.type === 'text' && !t.locked);
  const track = existing ?? createTrack('text', project.tracks.length + 1);
  const base: TextStyle = { ...presetTextStyle(preset), content: text, x: 50, y: preset.y };
  const clip: TimelineClip = {
    id: `clip_title_${opts.idSeed ?? `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`}`,
    trackId: track.id,
    name: text.slice(0, 18),
    kind: 'text',
    startTime: start,
    duration,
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
    textStyle: styleWithPreset(base, preset, opts),
  };
  const tracks = existing
    ? project.tracks.map((t) => (t.id === existing.id ? { ...t, clips: [...t.clips, clip] } : t))
    : [...project.tracks, { ...track, clips: [clip] }];
  return { project: { ...project, tracks, duration: computeProjectDuration(tracks, project.duration) }, clip };
}

/** Restyles existing text clips with a preset. Locked tracks and non-text clips are skipped. */
export function restyleTextClips(
  project: StudioProject,
  clipIds: string[] | 'all',
  styleId: string,
  o: TitleOverrides = {}
): { project: StudioProject; restyled: string[]; skipped: string[] } {
  const preset = findTitleStyle(styleId);
  if (!preset) throw new Error(`Unknown title style "${styleId}". Use one of: ${TITLE_STYLE_IDS.join(', ')}.`);
  const wanted = clipIds === 'all' ? null : new Set(clipIds);
  const restyled: string[] = [];
  const tracks = project.tracks.map((t) => {
    let changed = false;
    const clips = t.clips.map((c) => {
      if (wanted && !wanted.has(c.id)) return c;
      if (t.locked || !c.textStyle) return c;
      changed = true;
      restyled.push(c.id);
      // Keep each clip's own position unless one was given.
      return { ...c, textStyle: styleWithPreset(c.textStyle, preset, { ...o, x: o.x ?? c.textStyle.x, y: o.y ?? c.textStyle.y }) };
    });
    return changed ? { ...t, clips } : t;
  });
  const skipped = wanted ? [...wanted].filter((id) => !restyled.includes(id)) : [];
  return { project: restyled.length ? { ...project, tracks } : project, restyled, skipped };
}

/** What Claude sees from list_title_styles. */
export function describeTitleStyles() {
  return {
    styles: TITLE_STYLES.map((s) => ({
      id: s.id,
      name: s.name,
      use: s.use,
      font: s.fontFamily,
      animation: s.animation,
      color: s.color,
      defaultY: s.y,
      defaultDuration: s.duration,
    })),
    fonts: HINDI_FONTS.map((f) => ({ family: f.family, feel: f.feel, weights: f.weights })),
    note: 'All fonts are free (SIL Open Font License) and bundled, so they work offline and in exports. Every font has English and Hindi (Devanagari) letters. Titles are English by default; write Hindi in Devanagari when you want Hindi.',
  };
}
