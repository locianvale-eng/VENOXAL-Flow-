/**
 * Sizes and wraps a big title (hook, intro/outro card) so it fits inside the
 * frame width, without a lonely last word. Pure (tested).
 */
import type { AspectRatioOption } from '../types/studio';
import { defaultCharsPerLine, wrapLines } from './review/captionCues';

/** Largest title size that still reads well on each shape. */
export function maxTitleSize(aspect: AspectRatioOption): number {
  return aspect === '9:16' ? 58 : aspect === '1:1' ? 64 : 72;
}

/** Wraps words to maxChars, then moves a word down when the last line is a single short word. */
export function balancedWrap(text: string, maxChars: number): string[] {
  const lines = wrapLines(text.split(/\s+/).filter(Boolean), maxChars);
  if (lines.length >= 2) {
    const last = lines[lines.length - 1];
    const prev = lines[lines.length - 2].split(' ');
    if (!last.includes(' ') && last.length <= 4 && prev.length > 1) {
      const moved = prev.pop()!;
      lines[lines.length - 2] = prev.join(' ');
      lines[lines.length - 1] = `${moved} ${last}`;
    }
  }
  return lines;
}

/** Each given line is wrapped on its own; returns the text with "\n" and the font size to use. */
export function fitTitleText(lines: string[], presetSize: number, aspect: AspectRatioOption): { content: string; fontSize: number } {
  const fontSize = Math.min(presetSize, maxTitleSize(aspect));
  // Caption lines hold defaultCharsPerLine characters at size 34; scale for the title size.
  const maxChars = Math.max(8, Math.floor((defaultCharsPerLine(aspect) * 34) / fontSize));
  const out = lines.filter((l) => l.trim()).flatMap((l) => balancedWrap(l, maxChars));
  return { content: out.join('\n'), fontSize };
}
