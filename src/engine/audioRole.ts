/** Guesses if an imported sound is a voice, music or a sound effect. The person can change it on the clip. */
import type { AudioRole } from '../types/studio';

export const AUDIO_ROLES: { id: AudioRole; label: string }[] = [{ id: 'voice', label: 'Voice' }, { id: 'music', label: 'Music' }, { id: 'sfx', label: 'SFX' }];
export interface SoundShape { duration: number; /** share of the time that is a pause (0-1) */ pauses: number; /** pauses per second */ pauseRate: number }

const NAME: [AudioRole, RegExp][] = [
  ['sfx', /(sfx|whoosh|swoosh|impact|riser|click|ding|boom|splash|glitch|foley|ambien|sound[-_ ]?effect)/i],
  ['music', /(music|bgm|song|track|beat|lofi|instrumental|soundtrack|orchestral|remix)/i],
  ['voice', /(voice|narrat|speech|record|dialog|vocal|\bvo\b|ptt|\baud \d|memo|podcast|tts)/i],
];
/** Loudness over time -> how much it pauses, like a person who breathes between sentences. */
export function soundShape(samples: Float32Array, rate: number): SoundShape {
  const n = Math.max(1, Math.round(rate * 0.05)), rms: number[] = [];
  for (let i = 0; i + n <= samples.length; i += n) { let s = 0; for (let k = i; k < i + n; k += 4) s += samples[k] * samples[k]; rms.push(Math.sqrt((s * 4) / n)); }
  const loud = [...rms].sort((a, b) => a - b)[Math.floor(rms.length * 0.9)] || 0, quiet = rms.map((x) => x < loud * 0.1);
  let runs = 0, run = 0, inPause = 0;
  for (const q of [...quiet, false]) { if (q) run++; else { if (run >= 3) { runs++; inPause += run; } run = 0; } }   // 0.15 s or longer
  const duration = samples.length / rate;
  return { duration, pauses: rms.length ? inPause / rms.length : 0, pauseRate: duration ? runs / duration : 0 };
}
export function guessAudioRole(name: string, shape: SoundShape): AudioRole {
  const words = name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
  for (const [role, re] of NAME) if (re.test(words)) return role;
  if (shape.pauseRate >= 0.12 && shape.pauses >= 0.05 && shape.pauses < 0.75 && shape.duration > 2.5) return 'voice';
  return shape.duration <= 8 ? 'sfx' : 'music';
}
