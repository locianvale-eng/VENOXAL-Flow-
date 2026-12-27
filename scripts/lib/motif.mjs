// The few notes a channel is known by, played on the biggest moment. Real single notes, recorded at the University of Iowa
// (Musical Instrument Samples: "freely available ... may be downloaded and used for any projects, without restrictions"); this file only
// chooses which recording comes when, no tone is made here. The notes move to the key of the music, so that they never clash with it.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { IOWA } from './library.mjs';

const BASE = 'https://theremin.music.uiowa.edu/', PAGE = `${BASE}MISpiano.html`, NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'], SHARP = { 'C#': 'Db', 'D#': 'Eb', 'F#': 'Gb', 'G#': 'Ab', 'A#': 'Bb' };
export const MOTIF = { notes: ['A3', 'E4', 'C5', 'B4'], step: 0.3 };
export const midi = (n) => { const m = /^([A-G][b#]?)(\d)$/.exec(String(n)); if (!m) return NaN; return NAMES.indexOf(SHARP[m[1]] ?? m[1]) + (Number(m[2]) + 1) * 12; };
export const noteName = (m) => `${NAMES[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`;
export function badMotif(m) { if (m === undefined || typeof m === 'boolean') return ''; if (!m || typeof m !== 'object') return 'motif is true or {"notes": ["A3", "E4", "C5", "B4"]}.'; const n = m.notes ?? MOTIF.notes; if (!Array.isArray(n) || n.length < 2 || n.length > 5 || n.some((x) => !(midi(x) >= 36 && midi(x) <= 96))) return 'motif: notes is a list of 2 to 5 notes between C2 and C7, such as ["A3", "E4", "C5", "B4"].'; return ''; }

/** key of a piece from its samples: { root: 0..11, minor, sure } (how much of each of the twelve notes there is, against the usual pattern of a key) */
export function keyOf(pcm, rate) {
  const N = 4096, had = new Float64Array(12), win = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)), n = Math.floor(pcm.length / 2);
  const hop = Math.max(N, Math.floor((n - N) / 60)); for (let a = 0; a + N <= n; a += hop) for (let m = 45; m < 81; m++) { const w = (2 * Math.PI * 440 * 2 ** ((m - 69) / 12)) / rate, c = 2 * Math.cos(w); let p = 0, q = 0; for (let i = 0; i < N; i++) { const s = (pcm.readInt16LE((a + i) * 2) / 32768) * win[i] + c * p - q; q = p; p = s; } had[m % 12] += Math.sqrt(Math.max(0, p * p + q * q - c * p * q)); }
  const MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], MIN = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17], corr = (p, r) => { const x = [...had], y = x.map((_, i) => p[(i - r + 12) % 12]), mx = x.reduce((s, v) => s + v, 0) / 12, my = y.reduce((s, v) => s + v, 0) / 12; let a = 0, b = 0, c = 0; for (let i = 0; i < 12; i++) { a += (x[i] - mx) * (y[i] - my); b += (x[i] - mx) ** 2; c += (y[i] - my) ** 2; } return a / Math.sqrt(b * c || 1); };
  const all = []; for (let r = 0; r < 12; r++) all.push({ root: r, minor: false, sure: corr(MAJ, r) }, { root: r, minor: true, sure: corr(MIN, r) }); return all.sort((a, b) => b.sure - a.sure)[0];
}
/** the notes moved to a key: the first note is the sixth of the major or the root of the minor key, whichever way is shorter */
export function inKey(notes, key) { if (!key || !(key.sure > 0.45)) return notes; const root = key.minor ? key.root : (key.root + 9) % 12, first = midi(notes[0]); let d = (((root - first) % 12) + 12) % 12; if (d > 6) d -= 12; return notes.map((n) => noteName(midi(n) + d)); }

/** the recording of one note, fetched once into the library; null when the site cannot be reached */
export function noteItem(lib, note, log = () => {}) {
  const id = `note-piano-${note.toLowerCase()}`, have = lib.get(id); if (have && fs.existsSync(lib.filePath(have))) return have;
  const file = `media/sfx/notes/piano-${note}.wav`, full = path.join(lib.root, file); fs.mkdirSync(path.dirname(full), { recursive: true });
  if (!fs.existsSync(full)) {
    const tmp = `${full}.aiff`, r = spawnSync('curl', ['-sS', '--fail', '--retry', '2', '--max-time', '60', '-o', tmp, `${BASE}sound%20files/MIS/Piano_Other/piano/Piano.mf.${note}.aiff`], { encoding: 'utf8' }); if (r.status) { log(`motif: the recording of ${note} could not be fetched (${String(r.stderr).trim().slice(0, 90)}). Allow theremin.music.uiowa.edu in the network settings`); return null; }
    // only cut and copied: silence before the key is pressed goes, the long end fades out
    const c = spawnSync('ffmpeg', ['-y', '-v', 'error', '-i', tmp, '-af', 'silenceremove=start_periods=1:start_threshold=-46dB,atrim=0:5,afade=t=out:st=3:d=2', '-ar', '48000', '-ac', '2', full], { encoding: 'utf8' }); fs.rmSync(tmp, { force: true }); if (c.status) { fs.rmSync(full, { force: true }); log(`motif: ${String(c.stderr).slice(0, 120)}`); return null; }
  }
  return lib.add({ id, type: 'audio', file, title: `Piano ${note}, single note`, author: 'University of Iowa Electronic Music Studios', license: IOWA, source: PAGE, tags: ['note', 'piano'], attribution: 'Piano notes: University of Iowa Musical Instrument Samples' });
}
/** audio entries of the motif from second T on; voiceDb = level of the speech */
export function motifEntries(lib, field, T, { voiceDb = -20, key = null, marks, log = () => {} }) {
  const o = typeof field === 'object' ? field : {}, notes = inKey(o.notes ?? MOTIF.notes, key), items = notes.map((n) => noteItem(lib, n, log)); if (items.some((i) => !i)) return [];
  log(`motif: ${notes.join(' ')} on a real piano at ${T.toFixed(1)} s${key?.sure > 0.45 ? `, in the key of the music (${NAMES[key.root]} ${key.minor ? 'minor' : 'major'})` : ''}`);
  return items.map((it, i) => { const m = marks(lib, it); return { file: lib.filePath(it), role: 'sfx', start: +(T + 0.06 + i * (o.step ?? MOTIF.step)).toFixed(3), volume: +Math.min(1.6, 10 ** ((voiceDb - (i === notes.length - 1 ? 7 : 9)) / 20) / Math.max(0.002, m.loud)).toFixed(3), duration: +Math.min(m.dur, i === notes.length - 1 ? 4 : 2.4).toFixed(2), fadeOut: 1.2, id: it.id, kind: 'note', motif: true }; });
}
