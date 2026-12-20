/**
 * Free Devanagari (Hindi) fonts bundled with the app. All are from Google Fonts
 * under the SIL Open Font License 1.1, installed from npm (@fontsource/*), so
 * they work offline and in exported videos. The @font-face rules are loaded by
 * fontLoader.ts (browser only); this file is the plain catalog.
 */

export interface AppFont {
  /** CSS font-family name. */
  family: string;
  /** Short name shown in the editor. */
  label: string;
  /** Weights bundled (Devanagari + Latin). */
  weights: number[];
  /** Weight that looks best for titles. */
  titleWeight: number;
  /** What it looks like, so Claude can choose. */
  feel: string;
  devanagari: boolean;
  license: string;
}

const OFL = 'SIL Open Font License 1.1 (free, commercial use allowed)';

export const HINDI_FONTS: AppFont[] = [
  { family: 'Noto Sans Devanagari', label: 'Noto Sans (हिंदी)', weights: [400, 600, 700, 800], titleWeight: 700, feel: 'clean, neutral, very readable; safe default for Hindi subtitles', devanagari: true, license: OFL },
  { family: 'Mukta', label: 'Mukta (हिंदी)', weights: [400, 600, 700, 800], titleWeight: 700, feel: 'friendly modern sans; great for captions', devanagari: true, license: OFL },
  { family: 'Hind', label: 'Hind (हिंदी)', weights: [400, 600, 700], titleWeight: 700, feel: 'compact sans for small text, lower thirds and reels captions', devanagari: true, license: OFL },
  { family: 'Baloo 2', label: 'Baloo 2 (हिंदी)', weights: [500, 700, 800], titleWeight: 800, feel: 'round, bubbly, playful; YouTube thumbnails and fun reels', devanagari: true, license: OFL },
  { family: 'Khand', label: 'Khand (हिंदी)', weights: [500, 600, 700], titleWeight: 700, feel: 'tall condensed; news tickers and sports', devanagari: true, license: OFL },
  { family: 'Teko', label: 'Teko (हिंदी)', weights: [500, 600, 700], titleWeight: 600, feel: 'tall, punchy, techy; big impact titles', devanagari: true, license: OFL },
  { family: 'Martel', label: 'Martel (हिंदी)', weights: [400, 700, 800], titleWeight: 800, feel: 'elegant serif; documentary and cinematic titles', devanagari: true, license: OFL },
  { family: 'Tiro Devanagari Hindi', label: 'Tiro Hindi', weights: [400], titleWeight: 400, feel: 'classic book serif; devotional, poetry, literature', devanagari: true, license: OFL },
  { family: 'Rozha One', label: 'Rozha One', weights: [400], titleWeight: 400, feel: 'heavy high-contrast display; Bollywood poster titles', devanagari: true, license: OFL },
  { family: 'Yatra One', label: 'Yatra One', weights: [400], titleWeight: 400, feel: 'hand-painted festive brush; festivals, travel, street style', devanagari: true, license: OFL },
  { family: 'Kalam', label: 'Kalam', weights: [400, 700], titleWeight: 700, feel: 'handwriting; vlogs, notes, personal stories', devanagari: true, license: OFL },
  { family: 'Amita', label: 'Amita', weights: [400, 700], titleWeight: 700, feel: 'calligraphic; shayari, weddings, romantic', devanagari: true, license: OFL },
];

export const HINDI_FONT_FAMILIES = HINDI_FONTS.map((f) => f.family);

export function findFont(family: string): AppFont | undefined {
  const k = family.trim().toLowerCase();
  return HINDI_FONTS.find((f) => f.family.toLowerCase() === k);
}

/** True when the text has Devanagari letters (Hindi, Marathi, Nepali, Sanskrit…). */
export function hasDevanagari(text: string): boolean {
  return /[\u0900-\u097F\uA8E0-\uA8FF]/.test(text);
}

/** Nearest bundled weight to the one asked for. */
export function nearestWeight(font: AppFont, wanted: number): number {
  return font.weights.reduce((best, w) => (Math.abs(w - wanted) < Math.abs(best - wanted) ? w : best), font.weights[0]);
}
