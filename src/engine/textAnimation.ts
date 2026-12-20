/**
 * How an animated text clip looks at a moment: pure math, used by the canvas
 * compositor. Text is split by grapheme (what a reader sees as one letter), so
 * Hindi conjuncts and vowel signs (क्ष, ि, ं) never get cut in half.
 */
import type { TextAnimation } from '../types/studio';

export const TEXT_ANIMATIONS: Array<{ id: TextAnimation; label: string; description: string }> = [
  { id: 'none', label: 'Static', description: 'No movement.' },
  { id: 'fade', label: 'Fade', description: 'Fades in and out.' },
  { id: 'slide-up', label: 'Slide Up', description: 'Rises into place.' },
  { id: 'scale-pop', label: 'Scale Pop', description: 'Grows quickly into place.' },
  { id: 'typewriter', label: 'Typewriter', description: 'Letters appear one by one (Hindi-safe).' },
  { id: 'word-by-word', label: 'Word by Word', description: 'Words appear one after another, like reels captions.' },
  { id: 'bounce', label: 'Bounce', description: 'Springs in with an overshoot.' },
  { id: 'glow', label: 'Glow', description: 'Fades in with a soft pulsing glow in the text colour.' },
  { id: 'wipe', label: 'Wipe', description: 'Revealed from left to right.' },
];

export const TEXT_ANIMATION_IDS = TEXT_ANIMATIONS.map((a) => a.id) as [TextAnimation, ...TextAnimation[]];

export interface TextAnimationState {
  alpha: number;
  offsetY: number;
  scale: number;
  visibleText: string;
  /** 0-1: how much of the text box is revealed from the left (wipe). */
  reveal: number;
  /** 0-1: glow strength. */
  glow: number;
}

type Segmenter = { segment(input: string): Iterable<{ segment: string }> };

let segmenter: Segmenter | null | undefined;

/** Splits text into graphemes (user-perceived letters). */
export function splitGraphemes(text: string): string[] {
  if (segmenter === undefined) {
    const Ctor = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => Segmenter }).Segmenter;
    segmenter = Ctor ? new Ctor(undefined, { granularity: 'grapheme' }) : null;
  }
  if (segmenter) return Array.from(segmenter.segment(text), (s) => s.segment);
  // Fallback: keep combining marks (incl. Devanagari matras, virama, nukta) with the letter before.
  const out: string[] = [];
  for (const ch of Array.from(text)) {
    if (out.length > 0 && (/\p{M}/u.test(ch) || out[out.length - 1].endsWith('\u094D') || ch === '\u200D')) out[out.length - 1] += ch;
    else out.push(ch);
  }
  return out;
}

/** First n words of the text, keeping its spaces and line breaks. */
export function firstWords(text: string, n: number): string {
  if (n <= 0) return '';
  const parts = text.split(/(\s+)/);
  let words = 0;
  let out = '';
  for (const p of parts) {
    if (p === '') continue;
    if (/^\s+$/.test(p)) {
      if (words >= n) break;
      out += p;
      continue;
    }
    if (words >= n) break;
    out += p;
    words++;
  }
  return out.replace(/\s+$/, '');
}

export function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const easeOutCubic = (p: number) => 1 - Math.pow(1 - p, 3);
function easeOutBack(p: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
}

/** Look of a text clip `relTime` seconds after it starts. */
export function textAnimationState(
  animation: TextAnimation,
  content: string,
  relTime: number,
  duration: number
): TextAnimationState {
  const t = Math.max(0, relTime);
  const timeLeft = Math.max(0, duration - t);
  const out: TextAnimationState = { alpha: 1, offsetY: 0, scale: 1, visibleText: content, reveal: 1, glow: 0 };
  const outFade = (secs: number) => clamp01(timeLeft / secs);

  switch (animation) {
    case 'fade':
      out.alpha = Math.min(clamp01(t / 0.5), outFade(0.5));
      break;
    case 'slide-up': {
      const p = clamp01(t / 0.45);
      out.offsetY = (1 - easeOutCubic(p)) * 26;
      out.alpha = Math.min(p, outFade(0.35));
      break;
    }
    case 'scale-pop': {
      const p = clamp01(t / 0.35);
      out.scale = 0.72 + 0.28 * easeOutCubic(p);
      out.alpha = Math.min(p, outFade(0.35));
      break;
    }
    case 'typewriter': {
      const g = splitGraphemes(content);
      const span = Math.max(0.1, Math.min(1.8, duration));
      const n = Math.max(1, Math.floor((t / span) * g.length));
      out.visibleText = g.slice(0, n).join('');
      break;
    }
    case 'word-by-word': {
      const words = countWords(content);
      const span = Math.max(0.1, Math.min(words * 0.32, duration * 0.7));
      const n = Math.max(1, Math.ceil((t / span) * words));
      out.visibleText = firstWords(content, Math.min(words, n));
      out.alpha = outFade(0.25);
      break;
    }
    case 'bounce': {
      const p = clamp01(t / 0.55);
      out.scale = 0.3 + 0.7 * easeOutBack(p);
      out.offsetY = (1 - easeOutCubic(p)) * -30;
      out.alpha = Math.min(clamp01(t / 0.15), outFade(0.3));
      break;
    }
    case 'glow': {
      out.alpha = Math.min(clamp01(t / 0.6), outFade(0.5));
      out.glow = 0.65 + 0.35 * Math.sin(t * Math.PI * 1.6);
      break;
    }
    case 'wipe': {
      out.reveal = easeOutCubic(clamp01(t / 0.7));
      out.alpha = outFade(0.35);
      break;
    }
    default:
      break;
  }
  return out;
}
