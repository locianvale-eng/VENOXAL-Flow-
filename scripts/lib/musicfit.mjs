// Music that fits the cuts: chooses the second of the track to begin at so that its own build lands on the twist (last third of the story) and its strong
// beats fall on the big moments, and lets it step back for a breath just before the biggest one. Only when the person did not choose the place in the track ("from", "drop").
import { spawnSync } from 'node:child_process';

const RATE = 11025, HOP = 0.01;
/** how near a beat must be to count as "on" the moment (picture and sound are taken together up to here) */
export const ON_BEAT = 0.06;
/** the breath before the biggest moment: `BREATH` seconds, 8 dB softer (never silent: that sounds like a fault), faded over `BREATH_EDGE` seconds on both sides */
export const BREATH = 0.65, BREATH_GAIN = 0.4, BREATH_EDGE = 0.2;
/** the twist of a story lies in this part of it */
export const TWIST = [0.6, 0.95];

/** strength of the beat (0 to 1.5) in every hundredth of a second, and the loudness (dB) there */
export function beatTrack(pcm, rate = RATE) {
  const w = Math.round(rate * HOP), n = Math.floor(pcm.length / 2 / w), full = new Float32Array(n), low = new Float32Array(n); let y = 0; const k = 1 - Math.exp((-2 * Math.PI * 180) / rate);
  for (let i = 0; i < n; i++) { let a = 0, b = 0; for (let j = i * w; j < (i + 1) * w; j++) { const v = pcm.readInt16LE(j * 2) / 32768; y += k * (v - y); a += v * v; b += y * y; } full[i] = Math.sqrt(a / w); low[i] = Math.sqrt(b / w); }
  const top = (x) => [...x].sort((a, b) => a - b)[Math.floor(x.length * 0.95)] || 1e-6, tf = top(full), tl = top(low), rise = (x, i, t) => { let m = 0; for (let j = 1; j <= 6; j++) m += x[Math.max(0, i - j)]; return Math.max(0, (Math.max(x[i], x[Math.min(n - 1, i + 1)]) - m / 6) / t); };
  const raw = new Float32Array(n); for (let i = 1; i < n; i++) raw[i] = rise(full, i, tf) + 0.8 * rise(low, i, tl); const order = [...raw].sort((a, b) => a - b), s = Math.max(order[Math.floor(n * 0.992)], (order[n - 1] ?? 0) * 0.3) || 1;
  return { beat: raw.map((v) => Math.min(1.5, v / s)), loud: full.map((v) => 20 * Math.log10(v + 1e-5)) };
}
export function readBeats(file) { const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(RATE), '-t', '600', '-f', 's16le', '-'], { maxBuffer: 1 << 28 }); return beatTrack(r.stdout ?? Buffer.alloc(0)); }

/** events of the story -> [{t, w}] , at most one per half second, the strongest first counted */
const WEIGHT = [[/^(boom|hit|crack|thunder)$/, 3], [/^(thud|stamp|eraser|drum)$/, 2.2], [/^(cut|move:l)$/, 1.6], [/^(ding|ring|ruler|number)$/, 1.2]];
export function bigMoments(events, starts, total) {
  const all = [...events.map((e) => ({ t: e.land ?? e.t, w: (WEIGHT.find(([r]) => r.test(e.kind)) ?? [0, 0])[1] + (e.land !== undefined ? 0.6 : 0) })), ...starts.slice(1).map((t) => ({ t, w: 1.6 }))].filter((m) => m.w > 0 && m.t > 0.4 && m.t < total - 0.3).sort((a, b) => b.w - a.w || a.t - b.t), out = [];
  for (const m of all) if (!out.some((o) => Math.abs(o.t - m.t) < 0.5)) out.push(m); return out.sort((a, b) => a.t - b.t);
}
/** the biggest moment, the twist: the strongest of the last third; between equals the one nearest to two thirds of the video. An earlier one only when nothing happens there. null when nothing stands out or it comes too early for a breath */
export function biggest(moments, total) {
  const ok = moments.filter((m) => m.t > Math.max(3, total * 0.35) && m.t < total - 1.5); if (!ok.length) return null; const score = (m) => m.w - Math.abs(m.t / total - 0.67) * 0.9 - (m.t / total < TWIST[0] || m.t / total > TWIST[1] ? 1.8 : 0); return ok.reduce((a, b) => (score(b) > score(a) ? b : a));
}

const near = (beat, t) => { let m = 0; const i = Math.round(t / HOP), r = Math.round(ON_BEAT / HOP); for (let k = i - r; k <= i + r; k++) if (beat[k] > m) m = beat[k]; return m; };
export const onBeat = (beat, offset, moments) => moments.filter((m) => near(beat, offset + m.t) >= 0.5).length;
/** second of the track to begin at. need = length of the music in the video; moments in seconds after its beginning; top = the biggest of them;
 * twist = where the track should have grown to its full size (default: top) */
export function fitStart({ beat, loud }, need, moments, top = null, { max = Infinity, twist = top?.t ?? null } = {}) {
  const dur = beat.length * HOP, last = Math.min(max, Math.max(0, dur - need)); if ((!moments.length && twist === null) || dur < 5) return { offset: 0, on: 0, before: 0, build: null };
  const sum = new Float64Array(loud.length + 1); for (let i = 0; i < loud.length; i++) sum[i + 1] = sum[i] + loud[i]; const mean = (a, b) => { const i = Math.max(0, Math.round(a / HOP)), j = Math.min(loud.length, Math.round(b / HOP)); return j > i ? (sum[j] - sum[i]) / (j - i) : -90; }, usual = [...loud].sort((a, b) => a - b)[Math.floor(loud.length / 2)], W = moments.reduce((s, m) => s + m.w, 0) || 1;
  // how much bigger the track is after the twist than on the way to it (dB): the step there, and the whole climb
  const step = (o) => mean(o + twist, o + twist + 3) - mean(o + twist - 3, o + twist - 0.1), climb = (o) => mean(o + twist, o + Math.min(need, twist + 10)) - mean(o, o + twist - 0.1), unit = (x) => Math.max(-1, Math.min(1, x / 8));
  let best = null; for (let k = 0; k <= Math.round(last / HOP); k++) {
    const o = k * HOP; let s = 0; for (const m of moments) s += (m.w * (m === top ? 2 : 1) * Math.min(1, near(beat, o + m.t))) / W;
    if (twist !== null) s += 0.5 * unit(step(o)) + 1.1 * unit(climb(o));   // the natural build of the track lands there; that counts more than single beats
    s -= 0.4 * Math.max(0, Math.min(1, (usual - 9 - mean(o, o + 4)) / 12)); if (!best || s > best.s + 1e-6) best = { s, o };        // no start in a hole of the track
  }
  const offset = +best.o.toFixed(2); return { offset, on: onBeat(beat, offset, moments), before: onBeat(beat, 0, moments), build: twist === null ? null : +climb(offset).toFixed(1) };
}

/** changes the music entries in place; big = seconds of the biggest moment when the story says it, breath: false = the music does not step back */
export function fitMusic(entries, { events = [], starts = [0], total, big = null, parts = [], log = () => {}, read = readBeats }) {
  const list = entries.filter((e) => e.role === 'music'), all = bigMoments(events, starts, total); if (big !== null && !all.some((m) => Math.abs(m.t - big) < 0.05)) { for (let i = all.length - 1; i >= 0; i--) if (Math.abs(all[i].t - big) < 0.5) all.splice(i, 1); all.push({ t: big, w: 3.6 }); }
  const top = big !== null ? all.find((m) => Math.abs(m.t - big) < 0.05) : biggest(all, total), twist = top?.t ?? total * 0.7;   // nothing stands out: the music still grows towards the last third
  list.forEach((e, i) => {
    const p = parts[i] ?? {}, a = e.start ?? 0, z = Math.min(total, a + (e.duration ?? Infinity)), mine = all.filter((m) => m.t > a + 0.3 && m.t < z - 0.3);
    if (p.fit !== false && p.from === undefined && p.offset === undefined && p.drop === undefined && (mine.length || (total >= 10 && twist > a + 3 && twist < z - 1))) {
      const rel = mine.map((m) => ({ t: m.t - a, w: m.w, src: m })), r = fitStart(read(e.file), z - a, rel, rel.find((m) => m.src === top) ?? null, twist > a + 3 && twist < z - 1 ? { twist: twist - a } : {});
      if (r.offset) e.offset = r.offset; else delete e.offset; if (e.loop && r.offset) e.loop = false; log(`music${list.length > 1 ? ` ${i + 1}` : ''}: begins at ${r.offset.toFixed(1)} s of the track: ${r.on} of ${mine.length} big moments fall on a strong beat (${r.before} from its start)${r.build === null ? '' : `, ${Math.abs(r.build)} dB ${r.build >= 0 ? 'bigger' : 'softer'} from the twist at ${twist.toFixed(1)} s on`}`);
    }
    if (top && p.breath !== false && top.t > a + 2 && top.t < z) { e.dips = [...(e.dips ?? []), { from: +(top.t - BREATH + BREATH_EDGE).toFixed(3), to: +(top.t - BREATH_EDGE).toFixed(3), gain: BREATH_GAIN, edge: BREATH_EDGE, why: 'breath' }]; log(`music: steps back for a breath before ${top.t.toFixed(1)} s, the biggest moment`); }
  });
  return top;
}
