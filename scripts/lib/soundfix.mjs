// Sound that repairs itself: Whisper listens to the voice alone and to the finished mix. Where a word is lost, exactly the sounds that lie on it are
// moved a little or made quieter, then the sound is mixed and heard again, up to three times. Used by scripts/fixsound.mjs.
import path from 'node:path';
import { dipGain } from './audio.mjs';
import { diffAt } from './mixcheck.mjs';

const RATE = 48000, db = (x) => 20 * Math.log10(Math.max(1e-6, x)), r3 = (x) => +x.toFixed(3);
/** farthest a sound may be moved: more would no longer fit its picture */
export const MOVE_MAX = 0.15;
export const ROUNDS = 3;
export const nameOf = (e) => (e.role === 'music' ? 'music' : String(e.kind ?? e.id ?? path.basename(e.file)));

/** words of the voice that are heard differently in the mix: [{ said, heard, start, end }]. voice, mix = [{ word, start, end }] */
export function lostWords(voice, mix) {
  const text = (l) => l.map((w) => w.word ?? w.text);
  return diffAt(text(voice), text(mix)).map(({ voice: said, mix: heard, at, n }) => {
    if (n) return { said, heard, start: voice[at].start, end: voice[at + n - 1].end };
    const a = voice[at - 1]?.end ?? 0, b = voice[at]?.start ?? a + 0.4; return { said: '', heard, start: a, end: Math.max(b, a + 0.1) };   // a word that nobody said: something in the gap sounds like one
  });
}

/** loudness (dB) of an entry between two seconds of the video, as it goes into the mix; pcm = stereo floats of its file at 48 kHz */
export function levelIn(e, pcm, from, to) {
  const s = e.start ?? 0, len = pcm.length / 2, own = Math.min(e.duration ?? Infinity, e.loop ? Infinity : len / RATE - (e.offset ?? 0)), a = Math.max(from, s), b = Math.min(to, s + own); if (b - a < 0.01 || !len) return -120;
  let sum = 0, n = 0; for (let t = a; t < b; t += 1 / 6000) { let i = Math.floor((t - s + (e.offset ?? 0)) * RATE); if (e.loop) i %= len; if (i >= len) break; const g = dipGain(e.dips, t), v = (pcm[i * 2] + pcm[i * 2 + 1]) * 0.5 * g; sum += v * v; n++; }
  return n ? db(Math.sqrt(sum / n) * (e.volume ?? 1)) : -120;
}

/** which entries cover this word: loud enough beside the voice, and not far below the loudest of them. `pcmOf(entry)` gives the samples */
export function coveredBy(entries, word, pcmOf) {
  const from = word.start - 0.06, to = word.end + 0.06, voice = Math.max(-120, ...entries.filter((e) => e.role === 'voice').map((e) => levelIn(e, pcmOf(e), from, to)));
  // music is brought to its own distance under the voice by the mixer, whatever its file and volume say
  const list = entries.filter((e) => e.role !== 'voice').map((e) => { const raw = levelIn(e, pcmOf(e), from, to); return { e, level: raw <= -100 ? -120 : e.role === 'music' ? voice - (e.level ?? 15) + db(dipGain(e.dips, (word.start + word.end) / 2)) : raw }; }).filter((x) => x.level > voice - 24);
  const top = Math.max(-120, ...list.map((x) => x.level)); return list.filter((x) => x.level > top - 9).sort((a, b) => b.level - a.level).map((x) => x.e);
}

const long = (e, pcm) => e.role === 'music' || e.bed || e.loop || Math.min(e.duration ?? Infinity, pcm.length / 2 / RATE - (e.offset ?? 0)) > 1.6;
/** where the loud part of a short sound could go so that it lies on no word; null when there is no room near */
function moveTo(e, pcm, words) {
  const len = Math.min(e.duration ?? Infinity, pcm.length / 2 / RATE - (e.offset ?? 0)), body = Math.min(len, 0.22), free = (s) => s >= 0 && !words.some((w) => w.start < s + body - 0.01 && w.end > s + 0.01);
  for (let d = 0.02; d <= MOVE_MAX + 1e-9; d += 0.01) for (const k of [1, -1]) if (free(e.start + k * d)) return r3(k * d); return null;
}
/** changes the entries (in place) so that these words come through; returns what was done, in words. round = 1, 2, 3 */
export function repair(entries, lost, words, pcmOf, round = 1) {
  const said = [], done = new Set();
  for (const w of lost) {
    const label = `"${w.said || w.heard}" at ${w.start.toFixed(1)} s`, guilty = coveredBy(entries, w, pcmOf); if (!guilty.length) { said.push({ word: label, what: null }); continue; }
    for (const e of guilty) {
      const pcm = pcmOf(e), n = nameOf(e);
      // holes add up: a second round never opens what the first one closed
      if (long(e, pcm)) { const from = r3(Math.max(0, w.start - 0.08)), to = r3(w.end + 0.08); e.dips = [...(e.dips ?? []), { from, to, gain: 0.45, edge: 0.15, why: 'word' }]; said.push({ word: label, what: `${n} ${Math.round(-db(dipGain(e.dips, (w.start + w.end) / 2)))} dB quieter there` }); continue; }
      if (done.has(e)) continue; done.add(e); /* a pop stays: moved, it could come too near to the next one */ const d = round === 1 && !e.pop ? moveTo(e, pcm, words) : null;
      if (d !== null) { e.start = r3(e.start + d); said.push({ word: label, what: `${n} moved ${Math.abs(d).toFixed(2)} s ${d > 0 ? 'later' : 'earlier'}` }); } else { e.volume = r3((e.volume ?? 1) * 0.5); said.push({ word: label, what: `${n} (${(e.start ?? 0).toFixed(1)} s) 6 dB quieter` }); }
    }
  }
  return said;
}

/**
 * The whole loop. mix(entries) -> file, hear(file) -> [{word, start, end}], pcmOf(entry) -> samples. The entries are changed in place.
 * Stops when every word is heard, when no sound is to blame, or after three rounds; the best state wins.
 */
export async function fixSound({ entries, voice, mix, hear, pcmOf, rounds = ROUNDS, say = () => {} }) {
  const keep = () => entries.map((e) => ({ start: e.start, volume: e.volume, dips: e.dips })), put = (s) => entries.forEach((e, i) => { for (const k of ['start', 'volume', 'dips']) if (s[i][k] === undefined) delete e[k]; else e[k] = s[i][k]; });
  let lost = lostWords(voice, await hear(await mix(entries))), best = { n: lost.length, state: keep(), lost, log: [] }; const first = lost, log = [];
  for (let round = 1; round <= rounds && lost.length; round++) {
    const did = repair(entries, lost, voice, pcmOf, round), real = did.filter((d) => d.what); if (!real.length) { say('no sound lies on the words that are heard differently: the listener is unsure there, nothing was changed'); break; }
    for (const d of real) { log.push(`${d.word}: ${d.what}`); say(`round ${round}: ${d.word}: ${d.what}`); }
    lost = lostWords(voice, await hear(await mix(entries))); if (lost.length < best.n) best = { n: lost.length, state: keep(), lost, log: [...log] };
  }
  put(best.state); return { before: first, after: best.lost, changes: best.log };
}
