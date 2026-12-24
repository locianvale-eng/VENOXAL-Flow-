/** Music under a voice: quiet while someone speaks, softly up again in pauses and after the last word. */
export const UNDER_VOICE_DB = 22;
export const PAUSE_LIFT_DB = 11;
const STEP = 0.05;

/** RMS every 50 ms of one sound placed on the timeline, added into `env` (power). */
export function addPower(env: Float32Array, data: Float32Array, rate: number, o: { start: number; offset: number; duration: number; speed: number; volume: number }): void {
  const a = Math.max(0, Math.floor(o.start / STEP)), b = Math.min(env.length, Math.ceil((o.start + o.duration) / STEP));
  for (let i = a; i < b; i++) {
    const s0 = Math.floor((o.offset + (i * STEP - o.start) * o.speed) * rate), s1 = Math.min(data.length, s0 + Math.floor(STEP * o.speed * rate));
    let s = 0, n = 0; for (let k = Math.max(0, s0); k < s1; k += 3) { s += data[k] * data[k]; n++; }
    if (n) env[i] += (s / n) * o.volume * o.volume;
  }
}
export const envelopeFor = (duration: number) => new Float32Array(Math.max(1, Math.ceil(duration / STEP)));
const activeLevel = (env: Float32Array) => { const v = Array.from(env).filter((x) => x > 1e-7).sort((x, y) => x - y); return v.length ? v[Math.floor(v.length * 0.7)] : 0; };

/** Gain changes for the music: [{t, gain}]; between two of them the gain glides. Empty when there is no voice. */
export function duckingPlan(voice: Float32Array, music: Float32Array): { t: number; gain: number }[] {
  const v = activeLevel(voice), m = activeLevel(music); if (!v || !m) return [];
  const db = 10 * Math.log10(v / m);                                  // how much louder the voice is already
  const low = Math.min(1, 10 ** ((db - UNDER_VOICE_DB) / 20)), high = Math.min(1, low * 10 ** (PAUSE_LIFT_DB / 20));
  const speaking = Array.from(voice, (x) => x > v * 0.01);            // within 20 dB of normal speech
  const hold = Math.round(0.45 / STEP), ahead = Math.round(0.15 / STEP), on = speaking.map((_, i) => { for (let k = Math.max(0, i - hold); k <= Math.min(speaking.length - 1, i + ahead); k++) if (speaking[k]) return true; return false; });
  const out: { t: number; gain: number }[] = [{ t: 0, gain: on[0] ? low : high }];
  for (let i = 1; i < on.length; i++) if (on[i] !== on[i - 1]) out.push({ t: i * STEP, gain: on[i] ? low : high });
  return out;
}
/** Puts the plan on a gain: down in about 0.1 s, up in about 0.7 s. */
export function applyDucking(param: AudioParam, plan: { t: number; gain: number }[]): void {
  plan.forEach((p, i) => { if (!i) param.setValueAtTime(p.gain, 0); else param.setTargetAtTime(p.gain, p.t, p.gain < plan[i - 1].gain ? 0.05 : 0.35); });
}
