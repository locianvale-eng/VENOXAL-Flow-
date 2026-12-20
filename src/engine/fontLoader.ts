/**
 * Browser only: registers the bundled Hindi fonts (@font-face from
 * @fontsource, Devanagari + Latin subsets) and makes sure the fonts a project
 * uses are loaded before a frame is drawn for capture or export. Canvas text
 * drawn before a font has loaded silently falls back to another font.
 */
import '@fontsource/noto-sans-devanagari/devanagari-400.css';
import '@fontsource/noto-sans-devanagari/latin-400.css';
import '@fontsource/noto-sans-devanagari/devanagari-600.css';
import '@fontsource/noto-sans-devanagari/latin-600.css';
import '@fontsource/noto-sans-devanagari/devanagari-700.css';
import '@fontsource/noto-sans-devanagari/latin-700.css';
import '@fontsource/noto-sans-devanagari/devanagari-800.css';
import '@fontsource/noto-sans-devanagari/latin-800.css';
import '@fontsource/mukta/devanagari-400.css';
import '@fontsource/mukta/latin-400.css';
import '@fontsource/mukta/devanagari-600.css';
import '@fontsource/mukta/latin-600.css';
import '@fontsource/mukta/devanagari-700.css';
import '@fontsource/mukta/latin-700.css';
import '@fontsource/mukta/devanagari-800.css';
import '@fontsource/mukta/latin-800.css';
import '@fontsource/hind/devanagari-400.css';
import '@fontsource/hind/latin-400.css';
import '@fontsource/hind/devanagari-600.css';
import '@fontsource/hind/latin-600.css';
import '@fontsource/hind/devanagari-700.css';
import '@fontsource/hind/latin-700.css';
import '@fontsource/baloo-2/devanagari-500.css';
import '@fontsource/baloo-2/latin-500.css';
import '@fontsource/baloo-2/devanagari-700.css';
import '@fontsource/baloo-2/latin-700.css';
import '@fontsource/baloo-2/devanagari-800.css';
import '@fontsource/baloo-2/latin-800.css';
import '@fontsource/khand/devanagari-500.css';
import '@fontsource/khand/latin-500.css';
import '@fontsource/khand/devanagari-600.css';
import '@fontsource/khand/latin-600.css';
import '@fontsource/khand/devanagari-700.css';
import '@fontsource/khand/latin-700.css';
import '@fontsource/teko/devanagari-500.css';
import '@fontsource/teko/latin-500.css';
import '@fontsource/teko/devanagari-600.css';
import '@fontsource/teko/latin-600.css';
import '@fontsource/teko/devanagari-700.css';
import '@fontsource/teko/latin-700.css';
import '@fontsource/martel/devanagari-400.css';
import '@fontsource/martel/latin-400.css';
import '@fontsource/martel/devanagari-700.css';
import '@fontsource/martel/latin-700.css';
import '@fontsource/martel/devanagari-800.css';
import '@fontsource/martel/latin-800.css';
import '@fontsource/tiro-devanagari-hindi/devanagari-400.css';
import '@fontsource/tiro-devanagari-hindi/latin-400.css';
import '@fontsource/rozha-one/devanagari-400.css';
import '@fontsource/rozha-one/latin-400.css';
import '@fontsource/yatra-one/devanagari-400.css';
import '@fontsource/yatra-one/latin-400.css';
import '@fontsource/kalam/devanagari-400.css';
import '@fontsource/kalam/latin-400.css';
import '@fontsource/kalam/devanagari-700.css';
import '@fontsource/kalam/latin-700.css';
import '@fontsource/amita/devanagari-400.css';
import '@fontsource/amita/latin-400.css';
import '@fontsource/amita/devanagari-700.css';
import '@fontsource/amita/latin-700.css';
import type { StudioProject } from '../types/studio';
import { findFont, nearestWeight } from './hindiFonts';

const SAMPLE = 'हिंदी शीर्षक Aa';

/** Font families (with weights) used by the text clips of a project. */
export function projectTextFonts(project: StudioProject): Array<{ family: string; weight: number }> {
  const seen = new Map<string, { family: string; weight: number }>();
  for (const t of project.tracks) {
    for (const c of t.clips) {
      const s = c.textStyle;
      if (!s) continue;
      const weight = s.fontWeight ?? 700;
      seen.set(`${s.fontFamily}|${weight}`, { family: s.fontFamily, weight });
    }
  }
  return [...seen.values()];
}

/** Loads the given fonts (bundled ones only; others are left to the system), waiting at most timeoutMs. */
export async function ensureFontsLoaded(fonts: Array<{ family: string; weight: number }>, timeoutMs = 4000): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  const loads = fonts
    .map(({ family, weight }) => {
      const font = findFont(family);
      if (!font) return null;
      return document.fonts.load(`${nearestWeight(font, weight)} 48px "${font.family}"`, SAMPLE).catch(() => []);
    })
    .filter(Boolean);
  if (loads.length === 0) return;
  await Promise.race([Promise.all(loads), new Promise((r) => setTimeout(r, timeoutMs))]);
}

export function ensureProjectFonts(project: StudioProject, timeoutMs?: number): Promise<void> {
  return ensureFontsLoaded(projectTextFonts(project), timeoutMs);
}
