/** Fonts of the ready-made scenes (bundled, free). Loaded only when a project uses a scene. */
import '@fontsource/noto-sans/latin-500.css';
import '@fontsource/noto-sans/latin-600.css';
import '@fontsource/noto-sans/latin-700.css';
import '@fontsource/noto-sans/latin-800.css';
import '@fontsource/noto-sans-devanagari/devanagari-700.css';
import '@fontsource/montserrat/latin-700.css';
import '@fontsource/montserrat/latin-800.css';
import '@fontsource/montserrat/latin-900.css';
import '@fontsource/martel/latin-400.css';
import '@fontsource/martel/latin-700.css';
import '@fontsource/martel/latin-800.css';
import '@fontsource/martel/latin-900.css';
import '@fontsource/martel/devanagari-800.css';

export async function loadSceneFonts(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  const want = [[500, 'Noto Sans'], [600, 'Noto Sans'], [700, 'Noto Sans'], [800, 'Noto Sans'], [700, 'Noto Sans Devanagari'], [700, 'Montserrat'], [800, 'Montserrat'], [900, 'Montserrat'], [400, 'Martel'], [700, 'Martel'], [800, 'Martel'], [900, 'Martel']];
  await Promise.all(want.map(([w, f]) => document.fonts.load(`${w} 40px "${f}"`, 'Aaअ')));
}
