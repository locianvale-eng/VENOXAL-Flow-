/**
 * Caption translation, the pure part: which languages and free models exist,
 * which text clips count as captions, re-wrapping translated lines, putting the
 * translation on the timeline (in place, or as a second line under/over the
 * original) and SRT files.
 *
 * The model itself runs on the server (server/translator.ts) with
 * Transformers.js, so it is free and offline after the first download.
 * This file is browser/server safe and unit tested.
 */
import type { AspectRatioOption, StudioProject, TextStyle, TimelineClip } from '../../types/studio';
import { computeProjectDuration, createTrack } from '../timelineEngine';
import { getCanvasDimensions } from '../exportEstimator';
import { AUTO_CAPTION_ID_PREFIX, cuesToSrt, defaultCharsPerLine, wrapLines, type CaptionCue } from '../review/captionCues';

export type TranslationEngine = 'opus' | 'm2m100' | 'nllb';
export const TRANSLATION_ENGINES = ['auto', 'opus', 'm2m100', 'nllb'] as const;
export type TranslationEngineChoice = (typeof TRANSLATION_ENGINES)[number];

export interface CaptionLanguage {
  code: string;
  name: string;
  /** Transformers.js Opus-MT model (small and fast, one model per language), when one exists. */
  opus?: string;
  /** Code for M2M100 (one model, 100 languages). */
  m2m?: string;
  /** Code for NLLB-200 (one model, 200 languages, best quality, non-commercial licence). */
  nllb: string;
  /** Written without spaces between words (wrap by characters). */
  noSpaces?: boolean;
  /** Right-to-left script. */
  rtl?: boolean;
}

/** Languages offered for captions. English is the source. */
export const CAPTION_LANGUAGES: CaptionLanguage[] = [
  { code: 'hi', name: 'Hindi', opus: 'Xenova/opus-mt-en-hi', m2m: 'hi', nllb: 'hin_Deva' },
  { code: 'es', name: 'Spanish', opus: 'Xenova/opus-mt-en-es', m2m: 'es', nllb: 'spa_Latn' },
  { code: 'fr', name: 'French', opus: 'Xenova/opus-mt-en-fr', m2m: 'fr', nllb: 'fra_Latn' },
  { code: 'de', name: 'German', opus: 'Xenova/opus-mt-en-de', m2m: 'de', nllb: 'deu_Latn' },
  { code: 'it', name: 'Italian', opus: 'Xenova/opus-mt-en-it', m2m: 'it', nllb: 'ita_Latn' },
  { code: 'pt', name: 'Portuguese', m2m: 'pt', nllb: 'por_Latn' },
  { code: 'ru', name: 'Russian', opus: 'Xenova/opus-mt-en-ru', m2m: 'ru', nllb: 'rus_Cyrl' },
  { code: 'uk', name: 'Ukrainian', opus: 'Xenova/opus-mt-en-uk', m2m: 'uk', nllb: 'ukr_Cyrl' },
  { code: 'ar', name: 'Arabic', opus: 'Xenova/opus-mt-en-ar', m2m: 'ar', nllb: 'arb_Arab', rtl: true },
  { code: 'ur', name: 'Urdu', m2m: 'ur', nllb: 'urd_Arab', rtl: true },
  { code: 'bn', name: 'Bengali', m2m: 'bn', nllb: 'ben_Beng' },
  { code: 'mr', name: 'Marathi', m2m: 'mr', nllb: 'mar_Deva' },
  { code: 'gu', name: 'Gujarati', m2m: 'gu', nllb: 'guj_Gujr' },
  { code: 'pa', name: 'Punjabi', m2m: 'pa', nllb: 'pan_Guru' },
  { code: 'ta', name: 'Tamil', m2m: 'ta', nllb: 'tam_Taml' },
  { code: 'te', name: 'Telugu', nllb: 'tel_Telu' },
  { code: 'kn', name: 'Kannada', m2m: 'kn', nllb: 'kan_Knda' },
  { code: 'ml', name: 'Malayalam', m2m: 'ml', nllb: 'mal_Mlym' },
  { code: 'ne', name: 'Nepali', m2m: 'ne', nllb: 'npi_Deva' },
  { code: 'zh', name: 'Chinese (Simplified)', opus: 'Xenova/opus-mt-en-zh', m2m: 'zh', nllb: 'zho_Hans', noSpaces: true },
  { code: 'ja', name: 'Japanese', opus: 'Xenova/opus-mt-en-jap', m2m: 'ja', nllb: 'jpn_Jpan', noSpaces: true },
  { code: 'ko', name: 'Korean', m2m: 'ko', nllb: 'kor_Hang' },
  { code: 'id', name: 'Indonesian', opus: 'Xenova/opus-mt-en-id', m2m: 'id', nllb: 'ind_Latn' },
  { code: 'vi', name: 'Vietnamese', opus: 'Xenova/opus-mt-en-vi', m2m: 'vi', nllb: 'vie_Latn' },
  { code: 'th', name: 'Thai', m2m: 'th', nllb: 'tha_Thai', noSpaces: true },
  { code: 'tr', name: 'Turkish', m2m: 'tr', nllb: 'tur_Latn' },
  { code: 'fa', name: 'Persian', m2m: 'fa', nllb: 'pes_Arab', rtl: true },
  { code: 'nl', name: 'Dutch', opus: 'Xenova/opus-mt-en-nl', m2m: 'nl', nllb: 'nld_Latn' },
  { code: 'sv', name: 'Swedish', opus: 'Xenova/opus-mt-en-sv', m2m: 'sv', nllb: 'swe_Latn' },
  { code: 'pl', name: 'Polish', m2m: 'pl', nllb: 'pol_Latn' },
  { code: 'ro', name: 'Romanian', opus: 'Xenova/opus-mt-en-ro', m2m: 'ro', nllb: 'ron_Latn' },
  { code: 'cs', name: 'Czech', opus: 'Xenova/opus-mt-en-cs', m2m: 'cs', nllb: 'ces_Latn' },
  { code: 'sw', name: 'Swahili', m2m: 'sw', nllb: 'swh_Latn' },
  { code: 'fil', name: 'Filipino', m2m: 'tl', nllb: 'tgl_Latn' },
];

export const M2M100_MODEL = 'Xenova/m2m100_418M';
export const NLLB_MODEL = 'Xenova/nllb-200-distilled-600M';

const ALIASES: Record<string, string> = {
  hindi: 'hi',
  spanish: 'es',
  espanol: 'es',
  español: 'es',
  french: 'fr',
  german: 'de',
  italian: 'it',
  portuguese: 'pt',
  russian: 'ru',
  arabic: 'ar',
  urdu: 'ur',
  bengali: 'bn',
  bangla: 'bn',
  marathi: 'mr',
  gujarati: 'gu',
  punjabi: 'pa',
  tamil: 'ta',
  telugu: 'te',
  kannada: 'kn',
  malayalam: 'ml',
  nepali: 'ne',
  chinese: 'zh',
  mandarin: 'zh',
  japanese: 'ja',
  korean: 'ko',
  indonesian: 'id',
  vietnamese: 'vi',
  thai: 'th',
  turkish: 'tr',
  persian: 'fa',
  farsi: 'fa',
  dutch: 'nl',
  swedish: 'sv',
  polish: 'pl',
  romanian: 'ro',
  czech: 'cs',
  swahili: 'sw',
  filipino: 'fil',
  tagalog: 'fil',
  ukrainian: 'uk',
  'pt-br': 'pt',
  'zh-cn': 'zh',
  'zh-hans': 'zh',
  tl: 'fil',
};

/** Finds a language by code ("hi") or English name ("Hindi"). */
export function findCaptionLanguage(input: string): CaptionLanguage | undefined {
  const key = input.trim().toLowerCase();
  const code = ALIASES[key] ?? key;
  return CAPTION_LANGUAGES.find((l) => l.code === code);
}

export interface ModelChoice {
  engine: TranslationEngine;
  model: string;
  /** Language codes for engines that take them (M2M100, NLLB). */
  srcLang?: string;
  tgtLang?: string;
}

/**
 * Which model translates English into a language. auto = the small Opus-MT
 * model when there is one, else M2M100 (both allow commercial use).
 * NLLB is only used when asked for (best for rare languages, non-commercial licence).
 */
export function chooseModel(lang: CaptionLanguage, engine: TranslationEngineChoice = 'auto'): ModelChoice {
  if (engine === 'nllb') return { engine: 'nllb', model: NLLB_MODEL, srcLang: 'eng_Latn', tgtLang: lang.nllb };
  if ((engine === 'auto' || engine === 'opus') && lang.opus) return { engine: 'opus', model: lang.opus };
  if (lang.m2m) return { engine: 'm2m100', model: M2M100_MODEL, srcLang: 'en', tgtLang: lang.m2m };
  // Only NLLB covers it (e.g. Telugu).
  return { engine: 'nllb', model: NLLB_MODEL, srcLang: 'eng_Latn', tgtLang: lang.nllb };
}

/** The next model to try when one fails to load (e.g. no internet for a new model). */
export function fallbackModel(lang: CaptionLanguage, failed: ModelChoice): ModelChoice | null {
  if (failed.engine === 'opus' && lang.m2m) return { engine: 'm2m100', model: M2M100_MODEL, srcLang: 'en', tgtLang: lang.m2m };
  return null;
}

// ---------------------------------------------------------------------------
// Which clips are captions

export const TRANSLATION_ID_PREFIX = 'clip_tr_';
export const TRANSLATION_TRACK_LABEL = 'Translated captions';

export interface SourceCaption {
  clipId: string;
  start: number;
  end: number;
  /** The original (English) text, lines joined with a space. */
  text: string;
  /** Lines as on screen. */
  lines: number;
}

const isTranslationClip = (c: TimelineClip) => c.id.startsWith(TRANSLATION_ID_PREFIX);
const isBrandClip = (c: TimelineClip) => c.id.startsWith('clip_brand_');

/** Original text of a caption clip (before any in-place translation). */
export function originalText(clip: TimelineClip): string {
  return clip.textStyle?.originalText ?? clip.textStyle?.content ?? '';
}

/**
 * The text clips to translate: the given ids, else the auto captions, else
 * every text clip on visible text tracks (not brand watermarks or earlier translations).
 */
export function collectCaptions(project: StudioProject, clipIds?: string[]): { captions: SourceCaption[]; unknown: string[] } {
  const textClips = project.tracks
    .filter((t) => t.type === 'text')
    .flatMap((t) => t.clips.map((c) => ({ c, visible: t.visible })))
    .filter(({ c }) => c.kind === 'text' && c.textStyle && !isTranslationClip(c) && !isBrandClip(c));
  let picked: TimelineClip[];
  const unknown: string[] = [];
  if (clipIds && clipIds.length > 0) {
    const byId = new Map(textClips.map(({ c }) => [c.id, c]));
    picked = [];
    for (const id of clipIds) {
      const c = byId.get(id);
      if (c) picked.push(c);
      else unknown.push(id);
    }
  } else {
    const visible = textClips.filter(({ visible }) => visible).map(({ c }) => c);
    const auto = visible.filter((c) => c.id.startsWith(AUTO_CAPTION_ID_PREFIX));
    picked = auto.length > 0 ? auto : visible;
  }
  const captions = picked
    .map((c) => {
      const raw = originalText(c);
      return {
        clipId: c.id,
        start: c.startTime,
        end: Number((c.startTime + c.duration).toFixed(3)),
        text: raw.replace(/\s*\n\s*/g, ' ').replace(/\s+/g, ' ').trim(),
        lines: Math.max(1, raw.split('\n').length),
      };
    })
    .filter((c) => c.text.length > 0)
    .sort((a, b) => a.start - b.start);
  return { captions, unknown };
}

// ---------------------------------------------------------------------------
// Cleaning and wrapping the model's output

/** Model output tidy-up: whitespace, stray spaces before punctuation, glossary fixes. */
export function cleanTranslation(text: string, glossary: Record<string, string> = {}): string {
  let out = text.replace(/\s+/g, ' ').replace(/\s+([,.!?;:।،。、！？])/g, '$1').trim();
  for (const [from, to] of Object.entries(glossary)) {
    if (!from.trim()) continue;
    const escaped = from.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(escaped, 'giu'), to);
  }
  return out;
}

/** Breaks a no-space script (Chinese, Japanese, Thai) into lines of maxChars characters. */
function wrapChars(text: string, maxChars: number): string[] {
  const chars = [...text];
  const lines: string[] = [];
  for (let i = 0; i < chars.length; i += maxChars) lines.push(chars.slice(i, i + maxChars).join('').trim());
  return lines.filter(Boolean);
}

/**
 * Wraps a translated caption into at most two lines that fit the frame.
 * Translations are often longer than English, so the line may be widened a
 * little rather than adding a third line.
 */
export function wrapTranslated(text: string, lang: CaptionLanguage, aspect: AspectRatioOption, maxLines = 2): string {
  const clean = text.trim();
  if (!clean) return '';
  const base = defaultCharsPerLine(aspect);
  if (lang.noSpaces) {
    // Wide characters: about half as many fit on a line.
    const per = Math.max(6, Math.round(base * 0.55));
    const lines = wrapChars(clean.replace(/\s+/g, ''), Math.max(per, Math.ceil([...clean].length / maxLines)));
    return lines.join('\n');
  }
  const words = clean.split(/\s+/);
  for (const width of [base, Math.round(base * 1.2), Math.round(base * 1.4)]) {
    const lines = wrapLines(words, width);
    if (lines.length <= maxLines) return lines.join('\n');
  }
  // Still too long: balance into maxLines lines.
  return wrapLines(words, Math.ceil(clean.length / maxLines) + 2).join('\n');
}

export interface TranslatedCaption {
  clipId: string;
  start: number;
  end: number;
  text: string;
}

/** Reading speed check: more than ~20 characters a second is hard to read. */
export function readingSpeedWarnings(captions: TranslatedCaption[], maxCps = 20): string[] {
  return captions
    .filter((c) => c.end > c.start && c.text.replace(/\s+/g, '').length / (c.end - c.start) > maxCps)
    .map(
      (c) =>
        `${c.clipId} (${c.start}s): ${Math.round(c.text.replace(/\s+/g, '').length / (c.end - c.start))} characters/second is fast to read; shorten it or give the caption more time.`
    );
}

// ---------------------------------------------------------------------------
// Putting translations on the timeline

export type BurnInMode = 'replace' | 'dual' | 'none';

export interface ApplyTranslationOptions {
  language: string;
  captions: TranslatedCaption[];
  mode: BurnInMode;
}

/**
 * replace: each caption clip shows the translation instead of the original,
 *   keeping its position and style (the original is kept in textStyle.originalText).
 * dual: the original stays and the translation is added on its own track,
 *   just above the original caption, a little smaller.
 * Earlier translations are removed first, so running it again does not stack.
 * Pure: returns a new project.
 */
export function applyTranslatedCaptions(project: StudioProject, opts: ApplyTranslationOptions): StudioProject {
  // Start from the original captions every time.
  let p = restoreOriginalCaptions(project);
  if (opts.mode === 'none') return project;
  const byId = new Map(opts.captions.map((c) => [c.clipId, c]));

  if (opts.mode === 'replace') {
    const tracks = p.tracks.map((t) => ({
      ...t,
      clips: t.clips.map((c) => {
        const tr = byId.get(c.id);
        if (!tr || !c.textStyle) return c;
        const s = c.textStyle;
        // Karaoke draws its word list, which is English: show the translation as plain text meanwhile.
        const karaoke = s.animation === 'karaoke' || !!s.words?.length;
        return {
          ...c,
          textStyle: {
            ...s,
            originalText: s.content,
            content: tr.text,
            language: opts.language,
            ...(karaoke ? { originalWords: s.words, originalAnimation: s.animation, words: undefined, animation: 'fade' as const } : {}),
          },
        };
      }),
    }));
    return { ...p, tracks };
  }

  // dual
  const sources = new Map(p.tracks.flatMap((t) => t.clips).map((c) => [c.id, c]));
  const created = createTrack('text', p.tracks.length + 1);
  const track = { ...created, label: TRANSLATION_TRACK_LABEL, subtitle: `Captions · ${opts.language}` };
  // Font sizes are relative to a 1080 px long side; y is % of the height.
  const { width: W, height: H } = getCanvasDimensions(p.exportSettings.resolution, p.exportSettings.aspectRatio);
  const pxPerUnit = Math.max(W, H) / 1080;
  const clips: TimelineClip[] = [];
  opts.captions.forEach((tr, i) => {
    const src = sources.get(tr.clipId);
    if (!src?.textStyle) return;
    const s = src.textStyle;
    const size = Math.round(s.fontSize * 0.86);
    const srcLines = Math.max(1, s.content.split('\n').length);
    const newLines = Math.max(1, tr.text.split('\n').length);
    // Move up by half of both caption boxes (lines plus padding) and a small gap.
    const box = (lines: number, fs: number) => lines * fs * 1.24 + fs * 0.45;
    const gapPx = ((box(srcLines, s.fontSize) + box(newLines, size)) / 2 + s.fontSize * 0.18) * pxPerUnit;
    const gap = (gapPx / H) * 100;
    const y = Math.max(4, s.y - gap);
    const style: TextStyle = {
      ...s,
      content: tr.text,
      fontSize: size,
      y,
      animation: 'none',
      words: undefined,
      language: opts.language,
      originalText: undefined,
      originalWords: undefined,
      originalAnimation: undefined,
    };
    clips.push({
      ...src,
      id: `${TRANSLATION_ID_PREFIX}${opts.language}_${i}_${Math.round(tr.start * 1000)}`,
      trackId: track.id,
      name: tr.text.replace(/\n/g, ' ').slice(0, 18),
      keyframes: [],
      textStyle: style,
    });
  });
  if (clips.length === 0) return p;
  p = { ...p, tracks: [...p.tracks, { ...track, clips: clips.sort((a, b) => a.startTime - b.startTime) }] };
  return { ...p, duration: computeProjectDuration(p.tracks, p.duration) };
}

/** Puts every caption back to its original text and removes translation tracks. Pure. */
export function restoreOriginalCaptions(project: StudioProject): StudioProject {
  let changed = false;
  const tracks = project.tracks
    .map((t) => {
      const clips = t.clips
        .filter((c) => {
          if (isTranslationClip(c)) {
            changed = true;
            return false;
          }
          return true;
        })
        .map((c) => {
          if (c.textStyle?.originalText === undefined) return c;
          changed = true;
          const { originalText: orig, language: _lang, originalWords, originalAnimation, ...rest } = c.textStyle;
          return {
            ...c,
            textStyle: {
              ...rest,
              content: orig,
              ...(originalAnimation ? { animation: originalAnimation } : {}),
              ...(originalWords ? { words: originalWords } : {}),
            },
          };
        });
      return { ...t, clips };
    })
    .filter((t) => !(t.label === TRANSLATION_TRACK_LABEL && t.clips.length === 0));
  return changed ? { ...project, tracks } : project;
}

/** Which language the captions are showing now ("en" when untranslated). */
export function captionLanguageNow(project: StudioProject): { inPlace?: string; dual?: string } {
  const clips = project.tracks.flatMap((t) => t.clips);
  const inPlace = clips.find((c) => c.textStyle?.originalText !== undefined)?.textStyle?.language;
  const dual = clips.find((c) => isTranslationClip(c))?.textStyle?.language;
  return { inPlace, dual };
}

/** SRT for translated (or original) captions. */
export function captionsToSrt(captions: { start: number; end: number; text: string }[]): string {
  const cues: CaptionCue[] = captions.map((c) => ({ start: c.start, end: c.end, text: c.text }));
  return cuesToSrt(cues);
}
