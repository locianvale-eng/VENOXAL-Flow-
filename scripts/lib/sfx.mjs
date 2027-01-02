// Sound effects: (1) an original synthesized pack (ffmpeg, our own sounds -> licence cc0, no downloads),
// (2) library lookup by tag (Freesound/etc. items the user fetched), (3) the event -> sfx mapper used by story.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { KIND, bedFor, vehicleSound } from './sounds.mjs';
export { KIND, bedFor, vehicleSound };

// name -> ffmpeg lavfi source + filters.  All are generated, so they are ours (cc0) and work offline.
export const SYNTH = {
  whoosh_s: { tags: ['whoosh', 'swoosh', 'transition'], dur: 0.6, src: 'anoisesrc=d=0.6:c=pink:r=44100:a=0.7', af: 'bandpass=f=1800:w=1.4,afade=t=in:d=0.22,afade=t=out:st=0.22:d=0.38,aecho=0.6:0.5:25:0.3' },
  whoosh_m: { tags: ['whoosh', 'swoosh', 'transition', 'camera'], dur: 1.0, src: 'anoisesrc=d=1.0:c=pink:r=44100:a=0.8', af: 'bandpass=f=1200:w=1.6,afade=t=in:d=0.38,afade=t=out:st=0.38:d=0.62,aecho=0.6:0.5:35:0.3' },
  whoosh_l: { tags: ['whoosh', 'swoosh', 'camera', 'big'], dur: 1.6, src: 'anoisesrc=d=1.6:c=brown:r=44100:a=1.0', af: 'bandpass=f=700:w=1.8,afade=t=in:d=0.7,afade=t=out:st=0.7:d=0.9,aecho=0.6:0.5:50:0.3,volume=1.6' },
  pop: { tags: ['pop', 'ui', 'appear'], dur: 0.18, src: "aevalsrc='sin(2*PI*(1100-4200*t)*t)*exp(-t*28)':d=0.18:s=44100", af: 'volume=0.9' },
  click: { tags: ['click', 'key', 'typing', 'ui'], dur: 0.05, src: "aevalsrc='(random(0)*2-1)*exp(-t*220)':d=0.05:s=44100", af: 'highpass=f=1800,volume=0.8' },
  tick: { tags: ['tick', 'counter', 'ui'], dur: 0.06, src: "aevalsrc='sin(2*PI*2400*t)*exp(-t*160)':d=0.06:s=44100", af: 'volume=0.6' },
  thud: { tags: ['thud', 'impact', 'hit'], dur: 0.7, src: "aevalsrc='sin(2*PI*(95-110*t)*t)*exp(-t*8)':d=0.7:s=44100", af: 'volume=1.4' },
  boom: { tags: ['boom', 'explosion', 'impact', 'big'], dur: 2.2, src: 'anoisesrc=d=2.2:c=brown:r=44100:a=1.0', af: 'lowpass=f=420,afade=t=in:d=0.02,afade=t=out:st=0.1:d=2.1,volume=3.0' },
  ding: { tags: ['ding', 'bell', 'highlight', 'ui'], dur: 1.2, src: "aevalsrc='(sin(2*PI*1320*t)+0.4*sin(2*PI*2640*t))*exp(-t*4)':d=1.2:s=44100", af: 'volume=0.5' },
  riser: { tags: ['riser', 'build', 'tension'], dur: 2.0, src: 'anoisesrc=d=2.0:c=white:r=44100:a=0.5', af: 'highpass=f=600,afade=t=in:d=1.9,afade=t=out:st=1.9:d=0.1' },
  sub: { tags: ['sub', 'low'], dur: 1.4, src: "aevalsrc='sin(2*PI*(58-14*t)*t)*exp(-t*3)+0.25*sin(2*PI*(116-28*t)*t)*exp(-t*5)':d=1.4:s=44100", af: 'volume=0.9' },
  tail: { tags: ['tail'], dur: 2.77, src: 'anoisesrc=d=2.6:c=pink:r=44100:a=0.7', af: 'lowpass=f=1400,highpass=f=120,afade=t=in:d=0.04,afade=t=out:st=0.04:d=2.5:curve=qsin,aecho=0.6:0.5:90|170:0.35|0.2' },
  bed_air: { tags: ['bed'], dur: 12, src: 'anoisesrc=d=12:c=brown:r=44100:a=0.8:seed=5', af: 'lowpass=f=500,highpass=f=60' },
  bed_wind: { tags: ['bed'], dur: 12, src: 'anoisesrc=d=12:c=pink:r=44100:a=0.8:seed=6', af: "bandpass=f=520:w=1.6,volume='0.55+0.45*sin(2*PI*t/6)*sin(2*PI*t/4+1)':eval=frame" },
  bed_sea: { tags: ['bed'], dur: 12, src: 'anoisesrc=d=12:c=pink:r=44100:a=0.8:seed=7', af: "lowpass=f=2600,highpass=f=150,volume='0.35+0.65*pow(sin(PI*t/6),2)':eval=frame" },
  bed_under: { tags: ['bed'], dur: 12, src: 'anoisesrc=d=12:c=brown:r=44100:a=1.0:seed=8', af: "lowpass=f=260,volume='0.7+0.3*sin(2*PI*t/3)':eval=frame" },
  splash: { tags: ['splash', 'water'], dur: 0.9, src: 'anoisesrc=d=0.9:c=white:r=44100:a=0.7', af: 'bandpass=f=3200:w=2,afade=t=in:d=0.02,afade=t=out:st=0.05:d=0.85' },
};

// the same sound a little lower and a little higher, so that it never comes twice in a row
for (const n of ['whoosh_s', 'whoosh_m', 'whoosh_l', 'pop', 'click', 'tick', 'thud', 'ding', 'splash', 'boom']) [0.88, 1.13].forEach((r, i) => { const s = SYNTH[n]; SYNTH[`${n}_${i + 2}`] = { ...s, dur: +(s.dur / r).toFixed(3), af: s.af.replace(/,?(volume=[\d.]+)$/, (m) => `,asetrate=${Math.round(44100 * r)},aresample=44100${m}`).replace(/^(?!.*asetrate)(.*)$/, `$1,asetrate=${Math.round(44100 * r)},aresample=44100`).replace(/^,/, '') }; });

export function synthesize(name, outFile) {
  const s = SYNTH[name];
  if (!s) throw new Error(`unknown synth sfx ${name}`);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const tmp = `${outFile}.${process.pid}.tmp.wav`;   // two videos may be made at the same time
  // one run makes the sound and measures its peak; the second brings every effect to a -3 dB peak, so volumes in KIND are meaningful and nothing clips
  const r = spawnSync('ffmpeg', ['-y', '-hide_banner', '-nostats', '-f', 'lavfi', '-i', s.src, '-af', `${s.af.replace(/,?volume=[\d.]+$/, '') || 'anull'},aresample=44100,aformat=channel_layouts=stereo,volumedetect`, '-ac', '2', '-ar', '44100', tmp], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffmpeg could not make the sound "${name}": ${(r.stderr || r.error?.message || '').trim().split('\n').pop()}`);
  const log = r.stderr;
  const peak = Number(/max_volume: (-?[\d.]+) dB/.exec(log)?.[1] ?? -3);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', tmp, '-af', `volume=${(-3 - peak).toFixed(2)}dB`, outFile]);
  fs.rmSync(tmp);
}

/** Synth files differ byte-wise between ffmpeg versions/machines (random noise sources), so they are checked by
 *  format + duration instead of sha256. Returns null when OK, else the problem. */
export function checkSynthFile(full, dur) {
  if (!fs.existsSync(full)) return 'file missing';
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=format_name,duration:stream=codec_type,sample_rate,channels', '-of', 'json', full], { encoding: 'utf8' });
  if (r.error) return null;   // no ffprobe: can't check, don't fail (doctor reports ffmpeg itself)
  try {
    const j = JSON.parse(r.stdout); const st = (j.streams ?? []).find((x) => x.codec_type === 'audio');
    if (!/wav/.test(j.format?.format_name ?? '') || !st) return 'not a WAV audio file';
    if (dur && Math.abs(Number(j.format.duration) - dur) > 0.1) return `duration ${Number(j.format.duration).toFixed(2)} s, expected ${dur} s`;
    return null;
  } catch { return 'unreadable'; }
}

/** Make the whole synthesized pack and register it in the library (idempotent; force = regenerate all). */
export function ensureSynthPack(lib, { force = false } = {}) {
  const made = [];
  for (const [name, s] of Object.entries(SYNTH)) {
    const id = `sfx-synth-${name}`;
    const rec = lib.get(id);
    const full = path.join(lib.root, `media/sfx/${id}.wav`);
    if (!force && rec && rec.duration === s.dur && !checkSynthFile(full, s.dur)) continue;
    synthesize(name, full);
    lib.add({ id, type: 'audio', title: `Synth ${name}`, file: `media/sfx/${id}.wav`, license: 'cc0', source: 'self-made (ffmpeg synth)', creator: 'Venoxal Flow', tags: ['sfx', ...s.tags], duration: s.dur, check: 'synth', sha256: null }, undefined);
    made.push(id);
  }
  return made;
}

const norm = (t) => String(t).toLowerCase().replace(/[^a-z0-9]+/g, '-');
/** tags, title and file name of a recording in one string: "-scissors-cut-..." */
const wordsOf = (i) => `-${norm([...(i.tags ?? []), i.title ?? '', path.basename(i.file ?? '')].join(' '))}-`;
/** recordings that hurt in the ear: never chosen by themselves, only when a scene asks for them by name */
export const HARSH = /-(scrap(e|es|ed|er|ing)|piezo|scissors?|knife|knives|erasers?|erasing|scratch(es|ed|ing|y)?)-/;
/** short sharp mouth, bottle and bubble sounds */
export const POPPY = /-(pops?|popping|plops?|corks?|bottles?|pill|beer|bubblepop)-/;
/** REAL recordings (the person's sound packs, Freesound ...) for a list of tags, best tag first; synth sounds are left out. harsh: false = without the HARSH ones */
export function poolSfx(lib, tags, enough = 3, { harsh = true } = {}) {
  const asked = [].concat(tags), items = lib.items.filter((i) => i.type === 'audio' && (!i.byName || asked.includes(i.id)) && (i.tags ?? []).includes('sfx') && !['share-alike', 'blocked'].includes(i.risk) && !String(i.id).startsWith('sfx-synth-') && (harsh || !HARSH.test(wordsOf(i)))), out = [];
  for (const tag of [].concat(tags).map(norm)) { for (const i of items) if (!out.includes(i) && i.tags.some((t) => norm(t) === tag) && fs.existsSync(lib.filePath(i))) out.push(i); if (out.length >= enough) break; }   // that many to choose from are enough
  return out;
}
/** the recordings of the starter set that were chosen by hand for this kind of moment ("kinds" in library/starter/sounds.json) */
export const chosenSfx = (lib, kind) => lib.items.filter((i) => i.kinds?.includes(kind) && !['share-alike', 'blocked'].includes(i.risk) && fs.existsSync(lib.filePath(i)));
export function pickSfx(lib, tags, seed = 0) { const pool = poolSfx(lib, tags); return pool.length ? pool[Math.abs(Math.floor(seed)) % pool.length] : null; }

/** Where a recording really starts (many begin with silence), how loud it is and how long: {on, peak, hit, loud, rms, dur}; hit = the peak of the first 6 s that play. Kept in media/sfx/marks.json. */
export function soundMarks(lib, item) {
  const file = lib.filePath(item), at = path.join(lib.root, 'media/sfx/marks.json'), key = `${item.id}:${fs.statSync(file).size}:3`;
  let all = lib._marks; if (!all) { try { all = JSON.parse(fs.readFileSync(at, 'utf8')); } catch { all = {}; } lib._marks = all; }
  if (all[key]) return all[key];
  const R = 22050, r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '2', '-ar', String(R), '-t', '20', '-f', 's16le', '-'], { maxBuffer: 1 << 26 }), n = Math.floor((r.stdout?.length ?? 0) / 4);
  let peak = 0, sum = 0; const v = (i) => Math.max(Math.abs(r.stdout.readInt16LE(i * 4)), Math.abs(r.stdout.readInt16LE(i * 4 + 2))) / 32768, sq = (i) => (r.stdout.readInt16LE(i * 4) ** 2 + r.stdout.readInt16LE(i * 4 + 2) ** 2) / 2 / 32768 ** 2; for (let i = 0; i < n; i++) { const x = v(i); if (x > peak) peak = x; sum += sq(i); }
  let on = 0; while (on < n && v(on) < peak * 0.12) on++;
  // how loud its loudest 0.2 s are, and the first 6 s after its beginning (levels are set with these)
  const w = Math.round(R * 0.2), q = Math.min(n, on + R * 6); let loud = 0, e = 0, hit = 0; for (let i = on; i < q; i++) { const x = v(i); if (x > hit) hit = x; e += sq(i); if (i - on >= w) e -= sq(i - w); if (e > loud) loud = e; }
  all[key] = { loud: +Math.sqrt(loud / w).toFixed(4), on: +Math.max(0, on / R - 0.02).toFixed(3), peak: +peak.toFixed(4), hit: +hit.toFixed(4), rms: +Math.sqrt(sum / Math.max(1, n)).toFixed(4), dur: +(n / R).toFixed(2) };
  try { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, JSON.stringify(all)); } catch { /* only a cache */ }
  return all[key];
}

/** whoosh size from how far the camera moves (zoom delta in levels + pan distance in degrees). */
export function whooshFor(move) {
  const m = Math.abs(move.dzoom ?? 0) + (move.dist ?? 0) / 20;
  return m > 3 ? 'whoosh_l' : m > 1 ? 'whoosh_m' : 'whoosh_s';
}

/** a cue may also name a folder of the sound packs ("drill", "door_slam"); returns what is wrong with a name, '' = fine */
export const checkSound = (lib, name) => (KIND[name] || KIND[ALIAS[name]] || String(name).startsWith('vehicle:') || poolSfx(lib, [name], 1).length ? '' : `sound "${name}" is not known. Use one of: ${Object.keys(KIND).join(', ')}, or the name of a folder of your sound packs`);
const ALIAS = { whoosh: 'move:m', swoosh: 'move:s', impact: 'hit', click: 'key', wind: 'bed:wind', sea: 'bed:sea', underwater: 'bed:under', city: 'bed:city', engine: 'bed:engine', line: 'draw', text: 'textpop' };
/** effects while somebody speaks: this far (dB) under the voice; and between the sentences */
export const SFX_UNDER_VOICE = [5, 8], SFX_FREE = 2.5, SAME_FILE_S = 5;
/** one pop per so many seconds, whatever it stands for; the ones too many become soft air or water */
export const POP_GAP = 1.1;
/** highest peak (dBFS) of a sound on a label or pin, and of any other effect; a quiet recording is never made more than SFX_BOOST times louder */
export const LABEL_PEAK_DB = -19, SFX_PEAK_DB = -9, SFX_BOOST = 2;
const LABEL = /^(pop|pin|textpop|key)$/, POP_KIND = /^(pop|pin)$/, amp = (db) => 10 ** (db / 20);
const kindOf = (lib, e) => { const n = e.kind.startsWith('vehicle:') ? vehicleSound(e.kind.slice(8)) : KIND[e.kind] ? e.kind : ALIAS[e.kind] ?? e.kind; return KIND[n] ? [n, KIND[n]] : n && poolSfx(lib, [n], 1).length ? [n, { tags: [n], synth: null, vol: 0.5, gap: 0.05, max: 6 }] : [n, null]; };
const clampN = (x, a, b) => Math.max(a, Math.min(b, x));
/**
 * events: [{t, kind, gain?, dur?, own?}], kinds in sounds.mjs, "vehicle:<name>" or a folder of the sound packs. Returns audio entries (role sfx).
 * What is chosen by hand in the starter set comes first, then the sound packs; a stand-in made in code only for a kind without any recording.
 * The same file never comes twice within SAME_FILE_S, a kind never faster than its gap. Recordings first, the synth pack when nothing fits.
 * Pops keep POP_GAP between them, peaks and boosts stay under LABEL_PEAK_DB, SFX_PEAK_DB and SFX_BOOST.
 * voiceDb = how loud the speech is (dB, mean of the spoken parts), speech = [{start, end}]: effects then sit 5 to 8 dB under the voice.
 */
export function sfxEntries(lib, events, { volume = 1, lead = 0.04, seed = 0, end = Infinity, voiceDb = -20, speech = [], enough = 8 } = {}) {
  const last = {}, out = [], pools = {}, at = {}, spare = () => (pools['*'] ??= chosenSfx(lib, 'soft').length ? chosenSfx(lib, 'soft') : ['whoosh_s', 'whoosh_m', 'splash', 'tick'].flatMap((n) => [n, `${n}_2`, `${n}_3`]).map((n) => lib.get(`sfx-synth-${n}`)).filter((i) => i && fs.existsSync(lib.filePath(i))));
  const synthOf = (k) => (k.synth ? [k.synth, `${k.synth}_2`, `${k.synth}_3`].map((n) => lib.get(`sfx-synth-${n}`)).filter((i) => i && fs.existsSync(lib.filePath(i))) : []);
  const asked = events.filter((e) => e.own && POP_KIND.test(kindOf(lib, e)[0])).map((e) => e.t); let lastPop = -99;
  joinBeds([...events]).sort((a, b) => a.t - b.t || (b.own ? 1 : 0) - (a.own ? 1 : 0)).forEach((e, no) => {
    const tooSoon = !e.own && (e.t - lastPop < POP_GAP || asked.some((t) => Math.abs(t - e.t) < POP_GAP)); let [name, k] = kindOf(lib, e);
    if (tooSoon && POP_KIND.test(name)) [name, k] = ['soft', KIND.soft];
    if (!k || e.t >= end - 0.05 || (!e.own && e.t - (last[name] ?? -99) < k.gap)) return;
    const calm = (list) => (tooSoon ? list.filter((i) => !POPPY.test(wordsOf(i))) : list), real = calm(pools[`${name}${e.own ? '!' : ''}`] ??= ((c) => (k.asked && poolSfx(lib, k.tags, enough).some((i) => !i.starter) ? poolSfx(lib, k.tags, enough).filter((i) => !i.starter) : c.length ? c : poolSfx(lib, k.tags, k.enough ?? enough, { harsh: !!e.own })))(chosenSfx(lib, name))), short = (i) => k.asked && soundMarks(lib, i).dur < 1, free = (list) => list.filter((i) => short(i) || e.t - (at[i.id] ?? -99) >= SAME_FILE_S);
    // the one that was not heard for the longest time; the seed and the moment choose among those never heard
    const pick = (list) => { const f = free(list); if (!f.length) return null; const old = Math.min(...f.map((i) => at[i.id] ?? -99)), c = f.filter((i) => (at[i.id] ?? -99) === old); return c[(seed + no) % c.length]; };
    const item = k.bed ? pick(real) ?? real[0] ?? synthOf(k)[0] : pick(real) ?? (real.some((i) => i.starter) ? null : pick(synthOf(k))) ?? (k.synth && (k.max ?? 3) <= 1.2 ? pick(spare()) : null) ?? (e.own ? real[0] ?? synthOf(k)[0] : null);
    if (!item) return;
    last[name] = e.t; at[item.id] = e.t + (k.bed ? e.dur ?? 4 : 0);
    const pop = !k.bed && (POP_KIND.test(name) || POPPY.test(wordsOf(item))); if (pop) lastPop = e.t;
    const m = soundMarks(lib, item), start = Math.max(0, e.t - (k.bed ? 0 : lead)), entry = { file: lib.filePath(item), role: 'sfx', start: +start.toFixed(3), volume: 1, id: item.id, kind: name, ...(pop ? { pop: true } : {}), ...(e.pan !== undefined ? { pan: e.pan, far: e.far } : {}), ...(e.curve ? { curve: e.curve } : {}) };
    if (k.bed) { const d = Math.min(e.dur ?? 4, end - start); if (d < 0.6) return; Object.assign(entry, { duration: +d.toFixed(3), fadeIn: 0.4, fadeOut: 0.6, bed: true, ...(m.dur < d + 0.1 ? { loop: true } : {}) }); }
    else if (short(item) && e.dur > m.dur) { const d = Math.min(e.dur, end - start); Object.assign(entry, { duration: +d.toFixed(3), loop: true, fadeOut: +Math.min(0.3, d * 0.2).toFixed(3) }); }
    else { const d = Math.min(e.dur ?? k.max ?? 3, m.dur - m.on); if (m.on > 0.03) entry.offset = m.on; if (d < m.dur - m.on - 0.05) Object.assign(entry, { duration: +d.toFixed(3), fadeOut: +(name === 'riser' ? 0.08 : Math.min(0.5, d * 0.4)).toFixed(3) }); }
    // level: the loudest 0.2 s of the recording against the voice. The kind and the gain move it inside the allowed range.
    const len = entry.duration ?? m.dur, talk = speech.some((s) => s.start < start + Math.min(len, 1) && s.end > start), shade = 20 * Math.log10(Math.max(0.05, (k.vol / 0.5) * (e.gain ?? 1)));
    const under = k.bed ? clampN(17 - 20 * Math.log10(k.vol / 0.25), 14, 22) - (speech.length ? 0 : 5) : talk ? clampN(6.5 - shade, ...SFX_UNDER_VOICE) : clampN(SFX_FREE - shade, -1, 8);
    entry.volume = +Math.min(volume * 10 ** ((voiceDb - under) / 20) / Math.max(0.002, k.bed ? m.rms : m.loud), amp(pop || LABEL.test(name) ? LABEL_PEAK_DB : SFX_PEAK_DB) / Math.max(0.001, k.bed ? m.peak : m.hit), SFX_BOOST).toFixed(3);
    out.push(entry);
  });
  return out;
}
/** the same background in scenes that follow each other is one long sound */
function joinBeds(ev) {
  const beds = ev.filter((e) => e.kind.startsWith('bed:')).sort((a, b) => a.t - b.t), out = ev.filter((e) => !e.kind.startsWith('bed:')), open = {};
  for (const b of beds) { const p = open[b.kind]; if (p && b.t <= p.t + p.dur + 0.3) { if (p.curve || b.curve) p.curve = [...(p.curve ?? [[p.t, 1], [+(b.t - 0.3).toFixed(2), 1]]), ...(b.curve ?? [[b.t, 1]])]; p.dur = Math.max(p.dur, b.t + (b.dur ?? 4) - p.t); } else out.push(open[b.kind] = { ...b, dur: b.dur ?? 4 }); }
  return out;
}
/** mean loudness (dB) of the spoken parts of a voice file */
export function voiceLevel(file, speech, volume = 1) {
  const R = 8000, b = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(R), '-f', 's16le', '-'], { maxBuffer: 1 << 29 }).stdout ?? Buffer.alloc(0), n = b.length >> 1; let e = 0, c = 0;
  for (const s of speech.length ? speech : [{ start: 0, end: n / R }]) for (let i = Math.max(0, Math.round(s.start * R)), z = Math.min(n, Math.round(s.end * R)); i < z; i++) { const v = b.readInt16LE(i * 2) / 32768; e += v * v; c++; }
  return c && e ? 10 * Math.log10(e / c) + 20 * Math.log10(volume) : -20;
}
export const DENSITIES = ['low', 'normal', 'high'];
/** kinds that stay with "density": "low" */
const MAIN = /^(cut|move:[ml]|hit|boom|sub|tail|riser|thud|stamp|ding|bed:.*|vehicle:.*|thunder|splash|horn|plane|helicopter|train|rumble)$/;
/**
 * How many sounds a video gets. low: cuts, big moves and hits. normal: every visible action. high: also every caption phrase, big moments in
 * layers (riser, whoosh, hit + sub, tail), and soft details until there are 2 per second and no hole over 1.2 s.
 * phrases = when each caption appears, words = when words start (details land on them), big = seconds of the big moments.
 */
export function planSfx(events, { density = 'normal', total, phrases = [], words = [], big = [] } = {}) {
  let ev = bursts(events); if (density === 'low') return ev.filter((e) => e.own || MAIN.test(e.kind));
  const moments = [...ev.filter((e) => /^(hit|boom)$/.test(e.kind)).map((e) => e.t), ...big].sort((a, b) => a - b).filter((t, i, l) => !i || t - l[i - 1] > 0.05), kept = [];
  for (const t of moments) if (t < total - 0.3 && (!kept.length || t - kept.at(-1) >= (density === 'high' ? 4 : 8))) kept.push(t);
  for (const t of kept) {
    if (t > 1.3) ev.push({ t: t - 1.3, kind: 'riser', dur: 1.3 }); if (t > 0.35) ev.push({ t: t - 0.35, kind: 'move:m', gain: 1.1 });
    if (!ev.some((e) => /^(hit|boom)$/.test(e.kind) && Math.abs(e.t - t) < 0.1)) ev.push({ t, kind: 'hit' }); ev.push({ t: t + 0.01, kind: 'sub' }, { t: t + 0.12, kind: 'tail' });
  }
  if (density !== 'high') return ev;
  const near = (t, d) => ev.some((e) => !e.kind.startsWith('bed:') && Math.abs(e.t - t) < d);
  for (const t of phrases) if (!near(t, 0.12)) ev.push({ t, kind: 'textpop' });
  // soft details in the largest holes, on the beginning of a word when there is one
  for (let guard = 0; guard < total * 4; guard++) {
    const ts = [0, ...ev.filter((e) => !e.kind.startsWith('bed:') && e.t >= 0 && e.t < total).map((e) => e.t).sort((a, b) => a - b), total]; let hole = 0, k = 0; for (let i = 1; i < ts.length; i++) if (ts[i] - ts[i - 1] > hole) { hole = ts[i] - ts[i - 1]; k = i; }
    if (hole <= 0.35 || (hole <= 1 && ts.length - 2 >= total * 2.3)) break;
    const mid = (ts[k] + ts[k - 1]) / 2, w = words.filter((t) => Math.abs(t - mid) < hole / 4).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0]; ev.push({ t: w ?? mid, kind: 'detail', gain: 0.8 });
  }
  return ev;
}
/** letters that type themselves: one recording of typing instead of thirty clicks */
function bursts(events) {
  const type = events.filter((e) => e.kind === 'type').sort((a, b) => a.t - b.t), rest = events.filter((e) => e.kind !== 'type'), runs = [];
  for (const e of type) { const r = runs.at(-1); if (r && e.t - r.at(-1).t < 0.3) r.push(e); else runs.push([e]); }
  return [...rest, ...runs.flatMap((r) => (r.length < 4 && !r[0].dur ? r : [{ t: r[0].t, kind: 'typing', dur: Math.max(0.5, r.at(-1).t - r[0].t + (r.at(-1).dur ?? 0.1)) }]))];
}
/** { count, perSecond, pops, popsClose, holes: [[from, to]], repeats } of finished entries, for the checks */
export function sfxStats(entries, total) {
  const fx = entries.filter((e) => e.role === 'sfx'), beds = fx.filter((e) => e.bed || e.kind?.startsWith?.('bed:')), hits = fx.filter((e) => !beds.includes(e)).sort((a, b) => a.start - b.start), holes = [], repeats = [], last = {};
  const covered = (a, z) => beds.some((b) => b.start <= a + 0.45 && b.start + (b.duration ?? 0) >= z - 0.65); let cur = 0;
  for (const h of [...hits, { start: total }]) { if (h.start - cur > 1.2 && !covered(cur, h.start)) holes.push([+cur.toFixed(2), +h.start.toFixed(2)]); cur = Math.max(cur, h.start + Math.min(h.duration ?? 0.3, 3)); }
  for (const h of hits) { if (h.start - (last[h.file] ?? -99) < SAME_FILE_S - 0.1) repeats.push(`${h.id ?? h.file} at ${h.start.toFixed(1)} s`); last[h.file] = h.start; }
  const pops = hits.filter((h) => h.pop ?? POP_KIND.test(h.kind ?? '')), popsClose = pops.filter((h, i) => i && h.start - pops[i - 1].start < POP_GAP - 0.05).map((h) => +h.start.toFixed(1));
  return { count: hits.length, perSecond: +(hits.length / Math.max(0.1, total)).toFixed(2), pops: pops.length, popsClose, holes, repeats };
}

/** cut-aways: [background, opening sound] */
const CUT_SOUND = { mountain: ['bed:wind', 'rumble'], lake: ['bed:under', 'splash'], trench: ['bed:under', 'splash'], volcano: ['bed:lava', 'rumble'], iceberg: ['bed:ice', 'splash'], tunnel: ['bed:cave', 'train'], layers: ['bed:lava', 'rumble'], dam: ['bed:water', 'splash'], fence: ['bed:wind', 'thud'], island: ['bed:sea', 'splash'] };
/** 3D shots: [background, sound of the model (again every `every` seconds), every] */
const SHOT_SOUND = { plane: ['bed:engine', 'plane', 5], helicopter: ['bed:heli', null, 5], ship: ['bed:sea', 'horn', 9], train: ['bed:wind', 'train', 5], trucks: ['bed:wind', 'truck', 4], submarine: ['bed:under', 'submarine', 3.5], caravan: ['bed:desert', 'camel', 4], soldiers: ['bed:wind', 'march', 5], walk: ['bed:wind', 'steps', 3.5], talk: ['bed:wind', null, 9], person: ['bed:wind', null, 9], explosion: ['bed:wind', null, 9], storm: ['bed:sea', 'thunder', 3.5], scan: ['bed:space', 'scan', 2.6], size: ['bed:sea', null, 9] };
const PLACE_SOUND = { arctic: 'bed:ice', desert: 'bed:desert', sea: 'bed:sea', city: 'bed:city', mountain: 'bed:wind', island: 'bed:sea', land: 'bed:wind' };
const num = (v) => (typeof v === 'number' ? v : null);
/** Sound events for one scene's visual (times are scene-local; add sceneStart). */
export function sceneEvents(visual, sceneStart = 0) {
  const ev = [], spec = visual?.spec ?? {};
  const at = (t, kind, gain) => { if (Number.isFinite(t)) ev.push({ t: sceneStart + t, kind, ...(gain ? { gain } : {}) }); };
  if (visual?.type === 'geo') {
    const cam = spec.camera ?? [];
    for (let i = 1; i < cam.length; i++) {
      const p = cam[i - 1], k = cam[i];
      const dzoom = Math.abs((k.zoom ?? 0) - (p.zoom ?? 0));
      const dist = Array.isArray(k.center) && Array.isArray(p.center) ? Math.hypot(k.center[0] - p.center[0], k.center[1] - p.center[1]) : 10;
      const size = whooshFor({ dzoom, dist }).slice(-1); // s|m|l
      const start = k.ease === 'kick' ? Math.max(0, k.t - (k.dur ?? 1.6) * 0.95) : p.t;
      if (dzoom > 0.3 || dist > 2) { at(start, `move:${size}`); if (size === 'l') ev.at(-1).land = sceneStart + k.t; }
    }
    for (const c of spec.countries ?? []) at(c.t ?? 0, 'ding');
    for (const p of spec.pins ?? []) at(p.t, 'pin');
    for (const r of spec.routes ?? []) at(r.t, 'move:s');
    for (const l of spec.labels ?? []) at(l.t, 'key');
    for (const g of spec.glowLines ?? []) { at(g.t, 'draw'); if (g.morph) at(g.morph.t, 'move:m'); }
    for (const pr of spec.props ?? []) at(pr.t, pr.kind === 'burst' ? 'boom' : vehicleSound(pr.kind) ?? 'pop');
    for (const d of spec.decals ?? []) at(d.t, 'pop');
    for (const tn of spec.tints ?? []) at(tn.t ?? 0, 'ding');
    for (const a of spec.areas ?? []) at(a.t ?? 0, 'move:s', 0.8);
    for (const sp of spec.sprites ?? []) if (!sp.path) at(sp.t ?? 0, 'pop', 0.9);
    for (const sp of spec.sprites ?? []) if (sp.path && sp.t !== undefined) at(sp.t, 'move:s', 0.7);
    for (const c of spec.callouts ?? []) { at(c.t ?? 0, 'card'); const n = (c.title ?? '').length + (c.value ?? '').length; const cps = c.typeCps ?? 24; for (let i = 0; i < Math.min(n, 40); i += 3) at((c.t ?? 0) + 0.15 + i / cps, 'type', 0.7); }
    for (const m of spec.models ?? []) at(m.t ?? 0, vehicleSound(m.kind ?? m.name ?? m.src ?? m.model) ?? 'pop', 0.8);
    for (const ins of spec.inserts ?? []) at(ins.t ?? 0, 'move:m', 0.8);
  } else if (visual?.type === 'blender' || visual?.type === '3d') {
    // camera moves between keys (map zoom/pitch change, orbit radius change, map -> orbit switch) and objects entering
    const cam = Array.isArray(spec.camera) ? spec.camera : spec.camera?.keys ?? [];
    const zoomOf = (k) => k.map ? k.map.zoom ?? 0 : k.orbit ? 20 - Math.log2(Math.max(1, k.orbit.radius ?? 100)) : null;
    for (let i = 1; i < cam.length; i++) {
      const p = cam[i - 1], k = cam[i], zp = zoomOf(p), zk = zoomOf(k);
      const dz = zp !== null && zk !== null ? Math.abs(zk - zp) : 1, dpitch = Math.abs((k.map?.pitch ?? 0) - (p.map?.pitch ?? 0)), sw = !!p.map !== !!k.map;
      const size = dz > 2.5 || sw ? 'l' : dz > 1 || dpitch > 20 ? 'm' : 's';
      if (dz > 0.3 || dpitch > 10 || sw) at(p.t ?? 0, `move:${size}`, 0.8);
    }
    const until = num(visual.dur) ?? num(spec.duration) ?? 6;
    for (const o of spec.objects ?? []) {
      if (o.kind === 'cut') {   // a cut-away: its own background, one opening sound, a key click for every word
        const [bed, hit] = CUT_SOUND[o.model] ?? []; if (bed) ev.push({ t: sceneStart, kind: bed, dur: until }); if (hit) at(0.15, hit, 0.7);
        for (const p of [...Object.values(o.parts ?? {}), ...(o.marks ?? [])]) at(num(p?.t) ?? NaN, 'key');
        if (num(o.reveal) !== null) { at(o.reveal, 'eraser', 1); at(o.reveal + (num(o.revealTime) ?? 1.2), 'ding', 0.8); }   // the dirt goes, the ice is there
        if (Array.isArray(o.count) && (o.ruler ?? true)) { const [a, b] = o.count; at(a, 'ruler'); for (let i = 1; i < 10; i++) at(a + (b - a) * (i / 10), 'tick'); at(b, 'number'); }
        continue;
      }
      if (o.kind === 'shot') {
        const [bed, own, every] = SHOT_SOUND[o.model] ?? []; if (bed) ev.push({ t: sceneStart, kind: bed, dur: until }); if (o.model === 'storm') ev.push({ t: sceneStart, kind: 'bed:rain', dur: until });
        if (o.model === 'helicopter' && PLACE_SOUND[o.place]) ev.push({ t: sceneStart, kind: PLACE_SOUND[o.place], dur: until, gain: 0.6 });
        if (o.model === 'build') {   // every action has its own sound
          const b = o.build ?? {}; ev.push({ t: sceneStart, kind: PLACE_SOUND[b.place] ?? 'bed:wind', dur: until }); if ((o.cast ?? []).some((c) => /heli/i.test(c.word))) ev.push({ t: sceneStart, kind: 'bed:heli', dur: until, gain: 0.55 });
          for (const q of b.things ?? []) { for (const s of q.path) { if (s.do === 'land') at(s.t1, 'hit', 0.7); else if (s.do === 'move' && !q.flies) at(s.t0, 'move:m', 0.6); } for (const [t, on] of q.show) if (t >= 0) at(t, on ? 'pop' : 'move:s', 0.8); if (q.dissolve) { at(q.dissolve[0], 'eraser', 1); at(q.dissolve[1], 'ding', 0.7); } for (const s of q.scans) at(s.t0, 'scan', 0.9); for (const d of q.drills) at(d.t0, 'rumble', 0.7); }
          if (b.cut) at(b.cut.t0, 'move:l', 1);
        }
        if (o.model === 'size') { const T = until * (o.to ? 0.42 : 0.62), run = (a, b) => { at(a, 'ruler'); for (let i = 1; i < 6; i++) at(a + (b - a) * (i / 6), 'tick'); at(b, 'number'); }; run(0.25, 0.25 + T * 0.4); run(0.25 + T * 0.45, 0.25 + T * 0.8); if (o.title) at(0.12, 'key'); if (o.to) { at(until * 0.46, 'move:m', 0.9); run(until * 0.56, until * 0.86); at(until * 0.88, 'ding', 0.8); } }
        if (own) for (let t = 0.1; t < until - 1; t += every) at(t, own, 0.8); if (o.model === 'explosion') { const t = num(o.at) ?? Math.min(1, until * 0.2); at(t, 'boom', 1); at(t + 1.2, 'rumble', 0.6); }
        continue;
      }
      if (o.onWater) at(Math.max(0.05, o.t ?? 0), 'splash', 0.5);
      else if ((o.t ?? 0) > 0.05 && o.kind !== 'place') at(o.t, 'pop', 0.8);
    }
  } else if (visual?.type === 'infographic' || visual?.type === 'title') {
    for (const it of spec.items ?? [{ t: 0 }]) at(it.t ?? 0, it.kind === 'counter' ? 'number' : 'pop');
  }
  return ev;
}
