// Music that does not hurt in the ear. Two tracks of the same loudness can differ by 20 dB between 2 and 6 kHz, where the ear is most sensitive
// (brass, shrill strings, synths), and by 10 dB and more between their quiet and their loud passages. Every track is measured where it plays; only what
// is too much is taken away, so a gentle piano stays as it is. Used by audio.mjs for every mix and by music.mjs when a track is chosen.
import { spawnSync } from 'node:child_process';

const RATE = 32000, HOP = 0.05;
/** 2 to 6 kHz in the sharpest moments against the whole track (dB): more than this stings. Gentle pieces the owner liked lie between -26 and -15 */
export const STING_LIMIT = -15;
/** the same for 6 to 15 kHz: hiss of cymbals and synths */
export const AIR_LIMIT = -24;
/** so much (dB) a track may still grow between its quiet and its loud parts: a build is heard, a jump is not */
export const STEADY = 6;
/** never take away more than this: a track has to stay itself */
export const MAX_CUT = [11, 8];

/** one filter of second order over the samples (RBJ), in a new array */
function filter(x, kind, hz, q = Math.SQRT1_2) {
  const w = (2 * Math.PI * hz) / RATE, c = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al, k = kind === 'low' ? 1 - c : 1 + c, b0 = k / 2 / a0, b1 = (kind === 'low' ? k : -k) / a0, a1 = (-2 * c) / a0, a2 = (1 - al) / a0, y = new Float32Array(x.length); let p = 0, r = 0;
  for (let i = 0; i < x.length; i++) { const v = x[i], o = b0 * v + p; p = b1 * v - a1 * o + r; r = b0 * v - a2 * o; y[i] = o; } return y;
}
const twice = (x, kind, hz) => filter(filter(x, kind, hz), kind, hz), db = (v) => 10 * Math.log10(v + 1e-12);
const power = (x) => { const w = Math.round(RATE * HOP), out = []; for (let i = 0; i + w <= x.length; i += w) { let s = 0; for (let j = i; j < i + w; j++) s += x[j] * x[j]; out.push(s / w); } return out; };
const at = (list, p) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * p))], mean = (l) => l.reduce((a, b) => a + b, 0) / Math.max(1, l.length);
/** samples (mono, 32 kHz) -> { sting, air: dB against the whole, range: dB between its quiet and its loud 3 seconds, loud: dB of the loud ones, rms: dB } ; null when silent */
export function earOfSamples(x) {
  const body = filter(x, 'high', 100), all = power(body), total = mean(all); if (all.length < 10 || total < 1e-9) return null;   // the lowest notes say nothing about how loud it feels
  const mid = power(twice(twice(x, 'high', 2000), 'low', 6000)), air = power(twice(x, 'high', 6000)), three = [], n = Math.min(all.length, Math.round(3 / HOP)); for (let i = 0; i + n <= all.length; i += 10) three.push(mean(all.slice(i, i + n)));
  return { sting: +(db(at(mid, 0.95)) - db(total)).toFixed(1), air: +(db(at(air, 0.95)) - db(total)).toFixed(1), range: +(db(at(three, 0.95)) - db(at(three, 0.1))).toFixed(1), loud: +db(at(three, 0.95)).toFixed(1), rms: +db(total).toFixed(1) };
}
/** the same for the part of a file that plays; pre = ffmpeg filters before it */
export function earOf(file, { offset = 0, duration = 60, loop = false, pre = '' } = {}) {
  const r = spawnSync('ffmpeg', ['-v', 'error', ...(loop ? ['-stream_loop', '-1'] : []), '-ss', String(offset), '-t', String(Math.min(duration, 180)), '-i', file, '-vn', ...(pre ? ['-af', pre] : []), '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 }), b = r.stdout; if (!b?.length) return null;
  return earOfSamples(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~3))));
}
/** how much (dB) is taken from the sharp range and from the top */
export const cutsFor = (k) => [Math.min(MAX_CUT[0], Math.max(0, k.sting - STING_LIMIT)), Math.min(MAX_CUT[1], Math.max(0, k.air - AIR_LIMIT))].map((v) => +v.toFixed(1));
/**
 * ffmpeg filters for a track with these values: loud passages come down slowly (nobody hears it work), the sharp range and the top get softer, and a
 * single shrill note is held back at the moment it sounds. `id` makes the names inside the graph unique.
 */
export function smoothChain(k, id = 's') {
  if (!k) return []; const lin = (v) => Math.max(0.001, Math.min(1, 10 ** (v / 20))).toFixed(5), [mid, top] = cutsFor(k), f = [];
  const span = Math.min(16, k.range); if (span > STEADY) f.push(`acompressor=threshold=${lin(k.loud - span + STEADY / 2)}:ratio=${((span - STEADY / 2) / (STEADY / 2)).toFixed(2)}:attack=300:release=1500:knee=4:makeup=1:detection=rms`);
  if (mid >= 0.5) f.push(`equalizer=f=3400:t=o:w=2.2:g=${-mid}`); if (top >= 0.5) f.push(`treble=f=8000:t=q:w=0.6:g=${-top}`);
  // between 2 and 7 kHz everything above the limit is pressed down fast, the rest of the track is not touched
  f.push(`acrossover=split=2000 7000:order=4th[${id}l][${id}m][${id}h];[${id}m]acompressor=threshold=${lin(k.rms + STING_LIMIT)}:ratio=4:attack=3:release=120:knee=6:makeup=1:detection=rms[${id}n];[${id}l][${id}n][${id}h]amix=inputs=3:normalize=0`);
  return f;
}
