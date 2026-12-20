/**
 * Free voices for voiceover. Piper voices (MIT, run offline after a one-time
 * download from the rhasspy/piper-voices library) sound the most natural; the
 * computer's own voices (Windows, macOS, espeak-ng on Linux) need no download.
 */

export interface PiperVoice {
  id: string;
  language: string;
  label: string;
  gender: 'female' | 'male';
}

/** Hand-picked Piper voices. Any other name from the Piper voice list works too. */
export const PIPER_VOICES: PiperVoice[] = [
  { id: 'hi_IN-priyamvada-medium', language: 'hi', label: 'Hindi, Priyamvada', gender: 'female' },
  { id: 'hi_IN-pratham-medium', language: 'hi', label: 'Hindi, Pratham', gender: 'male' },
  { id: 'hi_IN-rohan-medium', language: 'hi', label: 'Hindi, Rohan', gender: 'male' },
  { id: 'en_US-lessac-medium', language: 'en', label: 'English (US), Lessac', gender: 'female' },
  { id: 'en_US-amy-medium', language: 'en', label: 'English (US), Amy', gender: 'female' },
  { id: 'en_US-ryan-medium', language: 'en', label: 'English (US), Ryan', gender: 'male' },
  { id: 'en_GB-alan-medium', language: 'en', label: 'English (UK), Alan', gender: 'male' },
  { id: 'en_GB-cori-medium', language: 'en', label: 'English (UK), Cori', gender: 'female' },
];

export const PIPER_VOICE_BASE_URL = 'https://huggingface.co/rhasspy/piper-voices/resolve/main';

/** Piper voice names look like "hi_IN-pratham-medium": locale, speaker, quality. */
export function parsePiperVoiceId(id: string): { lang: string; locale: string; speaker: string; quality: string } | null {
  const m = /^([a-z]{2,3})_([A-Z]{2})-([A-Za-z0-9_]+)-(x_low|low|medium|high)$/.exec(id.trim());
  if (!m) return null;
  return { lang: m[1], locale: `${m[1]}_${m[2]}`, speaker: m[3], quality: m[4] };
}

/** Download URLs of a Piper voice's model and its config. */
export function piperVoiceUrls(id: string, base = PIPER_VOICE_BASE_URL): { model: string; config: string } {
  const p = parsePiperVoiceId(id);
  if (!p) throw new Error(`"${id}" is not a Piper voice name (example: hi_IN-pratham-medium).`);
  const dir = `${base}/${p.lang}/${p.locale}/${p.speaker}/${p.quality}/${id}`;
  return { model: `${dir}.onnx`, config: `${dir}.onnx.json` };
}

/** Two-letter language code from "hindi", "Hindi", "hi", "hi-IN", "en_US"... */
export function normalizeLanguage(language?: string): string | undefined {
  if (!language) return undefined;
  const l = language.trim().toLowerCase();
  const names: Record<string, string> = { hindi: 'hi', english: 'en', urdu: 'ur', bengali: 'bn', bangla: 'bn', tamil: 'ta', telugu: 'te', marathi: 'mr', gujarati: 'gu', punjabi: 'pa', nepali: 'ne', spanish: 'es', french: 'fr', german: 'de' };
  if (names[l]) return names[l];
  const m = /^([a-z]{2,3})(?:[-_][a-z]{2})?$/.exec(l);
  return m ? m[1] : undefined;
}

/** Guesses the language of a script from its letters: Devanagari means Hindi. */
export function detectScriptLanguage(text: string): string {
  const deva = (text.match(/[\u0900-\u097F]/g) ?? []).length;
  const latin = (text.match(/[A-Za-z]/g) ?? []).length;
  return deva > latin * 0.3 ? 'hi' : 'en';
}

export function defaultPiperVoice(language: string, gender?: 'female' | 'male'): string | undefined {
  const list = PIPER_VOICES.filter((v) => v.language === language);
  return (gender ? list.find((v) => v.gender === gender) : undefined)?.id ?? list[0]?.id;
}

/** Voice names the computer's own speech uses for a language (first one installed wins). */
export const SYSTEM_VOICE_HINTS: Record<string, { mac: string[]; windowsCulture: string; espeak: string }> = {
  hi: { mac: ['Lekha', 'Kiyara', 'Rishi (Enhanced)', 'Rishi'], windowsCulture: 'hi-IN', espeak: 'hi' },
  en: { mac: ['Samantha', 'Alex', 'Daniel'], windowsCulture: 'en-US', espeak: 'en-us' },
};
