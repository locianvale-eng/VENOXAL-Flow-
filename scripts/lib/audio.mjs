// Builds the ffmpeg audio graph: voice + music (auto-ducked under voice) + sfx, loudness-normalised.
// Entry: { file, start=0, volume=1, role: 'voice'|'music'|'sfx', offset=0, duration?, fadeIn?, fadeOut?, loop? }
// Project audio-track clips whose asset has a file are included automatically (role music, or sfx if short).
import { spawnSync } from 'node:child_process';
import { earOf, smoothChain } from './smooth.mjs';

/** how loud a recording is in each `step` seconds of a window, 0..1 (for lips that follow the voice) */
export function loudness(file, start, dur, step = 0.08) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(start), '-t', String(dur), '-i', file, '-ac', '1', '-ar', '16000', '-f', 's16le', '-'], { maxBuffer: 1 << 28 }); if (r.status !== 0) return null;
  const n = Math.round(step * 16000), len = r.stdout.length >> 1, out = [];
  for (let i = 0; i < len; i += n) { let e = 0; const m = Math.min(n, len - i); for (let j = 0; j < m; j++) e += r.stdout.readInt16LE((i + j) * 2) ** 2; out.push(Math.sqrt(e / m)); }
  const top = [...out].sort((a, b) => a - b)[Math.floor(out.length * 0.95)] || 1; return out.map((v) => Math.min(1, v / top));
}
export function collectAudio(job) {
  const list = [...(job.audio ?? [])].map((a) => ({ role: 'music', ...a }));
  for (const t of job.project.tracks ?? []) {
    if (t.type !== 'audio' || t.muted || t.visible === false) continue;
    for (const c of t.clips ?? []) {
      const a = c.assetId ? job.assets?.[c.assetId] : undefined;
      if (!a?.src || c.muted || !/\.(mp3|wav|ogg|oga|opus|m4a|aac|flac|webm)$/i.test(a.src)) continue;
      list.push({ file: a.src, start: c.startTime, offset: c.mediaOffset || 0, duration: c.duration, volume: c.volume ?? 1, fadeIn: c.fadeIn, fadeOut: c.fadeOut, role: c.duration < 6 ? 'sfx' : 'music' });
    }
  }
  return list;
}

/** short holes in a sound: dips = [{ from, to, gain, edge? }] in seconds of the video. The gain at time t (soft edges of `edge`, else `DIP_EDGE` s) */
export const DIP_EDGE = 0.06;
const edgeOf = (d) => d.edge ?? DIP_EDGE;
/** holes that lie on each other never add up to a drop-out: together no deeper than this, or than the deepest of them */
export const DIP_FLOOR = 0.35;
const floorOf = (dips) => (dips.length > 1 ? Math.min(DIP_FLOOR, ...dips.map((d) => d.gain)) : 0);
export const dipGain = (dips, t) => Math.max(floorOf(dips ?? []), (dips ?? []).reduce((g, d) => g * (1 - (1 - d.gain) * Math.max(0, Math.min(1, (t - d.from) / edgeOf(d) + 1, (d.to - t) / edgeOf(d) + 1))), 1));
const dipFilter = (dips) => `asetnsamples=n=256,volume='max(${floorOf(dips).toFixed(3)},${dips.map((d) => `(1-${(1 - d.gain).toFixed(3)}*max(0,min(1,min((t-${d.from.toFixed(3)})/${edgeOf(d)}+1,(${d.to.toFixed(3)}-t)/${edgeOf(d)}+1))))`).join('*')})':eval=frame`;

export const TARGET_LUFS = -14;
/** a video in which nobody speaks: full loudness would be the music alone, right in the ear */
export const TARGET_MUSIC_ONLY = -17;
export const targetFor = (entries) => (entries.some((e) => e.role === 'music') && !entries.some((e) => e.role === 'voice') ? TARGET_MUSIC_ONLY : TARGET_LUFS);
/** music sits this many dB (loudness) under the voice while someone speaks; story `music.level` overrides it, but never nearer than MUSIC_RANGE[0]: louder music hurts and covers the words */
export const MUSIC_UNDER_VOICE_DB = 17, MUSIC_RANGE = [13, 22];
/** a track that builds comes closer to the voice towards the end: never nearer than this. And the lift a soft beginning may get for it */
export const MUSIC_NEAREST_DB = 11, MUSIC_START_LIFT_DB = 3;
/** a phone speaker plays about 300 Hz to 8 kHz: music further than this under the voice in that band cannot be heard on a phone */
export const PHONE_LIMIT_DB = 20, PHONE = 'highpass=f=300,highpass=f=300,lowpass=f=8000,lowpass=f=8000';
/** and rises by this much in the pauses and after the last word */
export const MUSIC_LIFT_DB = 4;
/** how hard the voice pushes the music down: gentle, so nobody hears it pump */
export const DUCK_RATIO = 4;
/**
 * Quiet passages come up by 2.5x at most and slowly, so a real recording keeps its own build; then the lowest notes, the
 * voice's range and the top get a little less, so the words stay free.
 */
const LEVEL = 'dynaudnorm=f=1000:g=15:m=2.5:p=0.9:t=0.0005,highpass=f=45,equalizer=f=120:t=q:w=0.8:g=-2,equalizer=f=2800:t=q:w=0.9:g=-4,treble=f=9000:g=-2';
/** all effects together go through this: less sting between 3 and 10 kHz, peaks held. Only here, so a premixed file (mixdown.mjs) gets it once */
export const SFX_BUS = 'equalizer=f=3600:t=q:w=0.8:g=-4,treble=f=7000:g=-3,acompressor=threshold=0.1:ratio=3:attack=2:release=90:makeup=1';
const clampN = (x, a, b) => Math.max(a, Math.min(b, x));
/** wanted distance voice - music (dB) under speech. A `volume` other than the default 0.25 nudges it inside MUSIC_RANGE. */
export function musicLevelFor(e) {
  if (Number.isFinite(e.level)) return Math.max(MUSIC_RANGE[0], e.level);
  return clampN(MUSIC_UNDER_VOICE_DB - 20 * Math.log10(Math.max(0.01, e.volume ?? 0.25) / 0.25), ...MUSIC_RANGE);
}
/**
 * stem = only the voice or only the (ducked) music, for measuring; its holes only with dips: true.
 * `levels` = { voice, music: {<entry index>: LUFS} } measured by buildAudioTwoPass. With them the music level is exact
 * (see MUSIC_UNDER_VOICE_DB); without them the entry volumes are used as given.
 */
export function buildAudio(entries, duration, { loudnorm = true, gainDb = null, print = false, levels = null, loop = false, stem = null, dips = !stem } = {}) {
  if (!entries.length) return null;
  const inArgs = [], chains = [], byRole = { voice: [], music: [], sfx: [] };
  entries.forEach((e, i) => {
    if (e.loop) inArgs.push('-stream_loop', '-1');
    inArgs.push('-i', e.file);
    const idx = i + 1; // input 0 is the video pipe
    const dur = Math.min(e.duration ?? Infinity, Math.max(0.1, duration - (e.start ?? 0)));
    const f = [`atrim=start=${e.offset ?? 0}${Number.isFinite(dur) ? `:duration=${dur}` : ''}`, 'asetpts=PTS-STARTPTS', ...(e.role === 'music' && levels?.music?.[i] != null ? [LEVEL, ...smoothChain(levels.ear?.[i], `s${i}`)] : []), `volume=${musicGain(e, i, levels) ?? e.volume ?? 1}`];
    if (e.fadeIn && !loop) f.push(`afade=t=in:d=${e.fadeIn}`);
    const fo = loop ? 0 : e.fadeOut === false ? 0 : e.fadeOut ?? (e.role === 'music' ? 1.5 : 0);
    if (fo && Number.isFinite(dur)) f.push(`afade=t=out:st=${Math.max(0, dur - fo)}:d=${fo}`);
    const ms = Math.round((e.start ?? 0) * 1000);
    f.push(`adelay=${ms}|${ms}`);
    if (e.dips?.length && dips) f.push(dipFilter(e.dips));   // not while the levels are measured: a hole must not make the rest louder
    chains.push(`[${idx}:a]${f.join(',')}[a${i}]`);
    (byRole[e.role] ?? byRole.music).push(`[a${i}]`);
  });
  const mix = (labels, out) => {
    if (labels.length === 1) { chains.push(`${labels[0]}anull[${out}]`); } else chains.push(`${labels.join('')}amix=inputs=${labels.length}:normalize=0:duration=longest[${out}]`);
  };
  const final = [];
  if (byRole.voice.length) mix(byRole.voice, 'voice');
  if (byRole.music.length) mix(byRole.music, 'music');
  if (byRole.sfx.length) { mix(byRole.sfx, 'sfxraw'); chains.push(stem ? '[sfxraw]anullsink' : `[sfxraw]${SFX_BUS}[sfx]`); }
  if (byRole.voice.length && byRole.music.length) {
    // the control copy is padded to the full length: sidechaincompress ends with its shortest input, so without the pad
    // the music would be cut off after the last word
    const thr = levels?.voice != null ? clampN(10 ** ((levels.voice - MUSIC_LIFT_DB * DUCK_RATIO / (DUCK_RATIO - 1)) / 20), 0.001, 1) : 0.03;
    chains.push('[voice]asplit=2[v1][v2]', `[v2]apad=whole_dur=${duration}[sc]`);
    chains.push(`[music][sc]sidechaincompress=threshold=${thr.toFixed(5)}:ratio=${DUCK_RATIO}:attack=120:release=900:knee=6:makeup=1:detection=rms[ducked]`);
    if (stem === 'music') { chains.push('[v1]anullsink'); final.push('[ducked]'); }
    else if (stem === 'voice') { chains.push('[ducked]anullsink'); final.push('[v1]'); }
    else final.push('[v1]', '[ducked]');
  } else {
    if (byRole.voice.length) final.push('[voice]');
    if (byRole.music.length) final.push('[music]');
  }
  if (byRole.sfx.length && !stem) final.push('[sfx]');
  chains.push(`${final.join('')}amix=inputs=${final.length}:normalize=0:duration=longest,apad=whole_dur=${duration},atrim=0:${duration}${loudnorm ? ',' + loudnormFilter(gainDb, print, targetFor(entries)) : ''}[aout]`);
  return { inArgs, filter: chains.join(';'), map: '[aout]' };
}

/** loudness (LUFS) of the music before the last gain when nobody speaks; the effects are set against it */
const MUSIC_ALONE = -26;
/** linear gain that puts a music entry MUSIC_LIFT_DB above its under-speech level (the ducker takes the lift away again) */
function musicGain(e, i, levels) {
  const m = levels?.music?.[i];
  if (e.role !== 'music' || m == null) return null;
  if (levels.voice == null) return (10 ** ((MUSIC_ALONE - m + clampN(20 * Math.log10(Math.max(0.01, e.volume ?? 0.25) / 0.25), -6, 6)) / 20)).toFixed(5);   // nobody speaks: every track equally loud
  return (10 ** ((levels.voice - musicLevelFor(e) + MUSIC_LIFT_DB - m + (levels.trim?.[i] ?? 0)) / 20)).toFixed(5);
}

/** integrated loudness (LUFS) of one stem as it is used in the mix, null when silent */
function stemLoudness(e, duration, run, pre = '') {
  const dur = Math.min(e.duration ?? Infinity, Math.max(0.1, duration - (e.start ?? 0)));
  const out = run(['-y', '-hide_banner', '-nostats', ...(e.loop ? ['-stream_loop', '-1'] : []), '-ss', String(e.offset ?? 0), '-t', String(dur), '-i', e.file, '-vn', '-af', `${pre}ebur128`, '-f', 'null', '-']);
  const v = Number(/I:\s+(-?[\d.]+) LUFS/.exec(String(out).slice(String(out).lastIndexOf('Summary:')))?.[1]);
  return Number.isFinite(v) && v > -65 ? v : null;
}
export function measureLevels(entries, duration, run) {
  const voices = entries.filter((e) => e.role === 'voice'), music = {};
  if (!entries.some((e) => e.role === 'music')) return null;
  const lv = voices.map((e) => { const l = stemLoudness(e, duration, run); return l == null ? null : l + 20 * Math.log10(Math.max(0.001, e.volume ?? 1)); }).filter((x) => x != null);
  // how sharp and how uneven every track is; smooth.mjs takes away what is too much, a gentle track stays as it is
  const ear = {}; entries.forEach((e, i) => { if (e.role !== 'music') return; const d = Math.min(e.duration ?? Infinity, Math.max(0.1, duration - (e.start ?? 0))), k = earOf(e.file, { offset: e.offset ?? 0, duration: d, loop: !!e.loop, pre: LEVEL }); if (k) { ear[i] = k; music[i] = stemLoudness(e, duration, run, `${LEVEL},`) ?? undefined; } });
  const levels = { voice: lv.length ? Math.max(...lv) : null, music, ear, trim: {} }; if (!lv.length) return levels;
  // loudness of the whole track says little about the part under the words: listen to the real mix and correct it
  const speech = spokenSpans(entries, duration, run);
  entries.forEach((e, i) => {   // every track for itself, where it plays alone
    if (e.role !== 'music' || music[i] == null) return;
    const a = (e.start ?? 0) + (e.start ? 1.3 : 0), z = Math.min(duration, (e.start ?? 0) + (e.duration ?? Infinity)) - (e.duration ? 1.3 : 0), own = speech.map((s) => ({ start: Math.max(a, s.start), end: Math.min(z, s.end) })).filter((s) => s.end - s.start > 0.3); if (!own.length) return;
    for (let k = 0; k < 4; k++) { const m = musicUnderSpeech(entries, duration, own, run, levels); if (!m) break; const d = m.music <= -90 ? 12 : m.under - musicLevelFor(e); if (Math.abs(d) < 0.6) break; levels.trim[i] = clampN((levels.trim[i] ?? 0) + d, -15, 24); }
    // mostly low notes: a phone plays little of it, so it may come closer to the voice (never nearer than the allowed range)
    if (!Number.isFinite(e.level)) { const p = musicUnderSpeech(entries, duration, own, run, levels, { phone: true }); if (p && p.phoneUnder > PHONE_LIMIT_DB - 2) levels.trim[i] = (levels.trim[i] ?? 0) + Math.min(p.phoneUnder - PHONE_LIMIT_DB + 2, Math.max(0, musicLevelFor(e) - MUSIC_RANGE[0])); }
  });
  // the story begins with the wanted distance and the track grows from there, but never comes closer than MUSIC_NEAREST_DB
  const tracks = Object.keys(music).map(Number), firm = tracks.find((i) => Number.isFinite(entries[i].level)), near = Math.min(MUSIC_NEAREST_DB, firm === undefined ? Infinity : entries[firm].level), want = tracks.length ? musicLevelFor(entries[tracks[0]]) : MUSIC_UNDER_VOICE_DB;
  const parts = musicByParts(entries, duration, speech, levels).filter((p) => p.under !== null); if (!parts.length) return levels;
  const least = Math.min(...parts.map((p) => p.under)), far = parts[0].from === 0 && firm === undefined ? parts[0].under - want : 0, by = least < near ? least - near : clampN(Math.min(far, least - near - 0.5), 0, MUSIC_START_LIFT_DB);
  if (Math.abs(by) > 0.3) for (const i of tracks) levels.trim[i] = (levels.trim[i] ?? 0) + by;
  return levels;
}
/** one stem of the mix as mono samples (-1 to 1), RATE_STEM a second */
const RATE_STEM = 8000;
export function stemSamples(entries, duration, levels, stem, dips = true) {
  const a = buildAudio(entries, duration, { loudnorm: false, levels, stem, dips }), r = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `color=c=black:s=16x16:d=${duration}`, ...a.inArgs, '-filter_complex', a.filter, '-map', a.map, '-ac', '1', '-ar', String(RATE_STEM), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 }), b = r.stdout ?? Buffer.alloc(0);
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~3)));
}
const dbOf = (x, spans) => { let s = 0, n = 0; for (const [a, z] of spans) for (let i = Math.max(0, Math.round(a * RATE_STEM)), e = Math.min(x.length, Math.round(z * RATE_STEM)); i < e; i++) { s += x[i] * x[i]; n++; } return n && s ? 10 * Math.log10(s / n) : -91; };
/** how far (dB) the music is under the voice in `n` equal parts of the video, only where somebody speaks: [{ from, to, under }], under = null without speech or music there */
export function musicByParts(entries, duration, speech, levels, n = 5) {
  const v = stemSamples(entries, duration, levels, 'voice'), m = stemSamples(entries, duration, levels, 'music');
  return Array.from({ length: n }, (_, k) => {
    const from = (duration * k) / n, to = (duration * (k + 1)) / n, spans = speech.map((s) => [Math.max(from, s.start), Math.min(to, s.end)]).filter(([a, z]) => z - a > 0.1), music = dbOf(m, spans);
    return { from: +from.toFixed(1), to: +to.toFixed(1), under: spans.reduce((s, [a, z]) => s + z - a, 0) < 0.3 || music < -75 ? null : +(dbOf(v, spans) - music).toFixed(1) };
  });
}
/** places where the music of the finished mix drops by more than `limit` dB against the seconds around it: [{ at, dur, depth }]. Its beginning, its end and the change to the next track do not count */
export function musicHoles(entries, duration, levels, limit = 10) {
  const x = stemSamples(entries, duration, levels, 'music'), H = 0.05, w = Math.round(RATE_STEM * H), n = Math.floor(x.length / w), e = Array.from({ length: n }, (_, i) => { let s = 0; for (let k = i * w; k < (i + 1) * w; k++) s += x[k] * x[k]; return s / w; });
  const lev = e.map((_, i) => { const p = e.slice(Math.max(0, i - 2), i + 3); return 10 * Math.log10(p.reduce((a, b) => a + b, 0) / p.length + 1e-9); }), edges = entries.filter((q) => q.role === 'music').flatMap((q) => [q.start ?? 0, Math.min(duration, (q.start ?? 0) + (q.duration ?? Infinity))]), out = [];
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) * H; if (edges.some((z) => Math.abs(z - t) < 2)) continue; const around = lev.slice(Math.max(0, i - 60), i + 61).sort((a, b) => a - b), depth = around[Math.floor(around.length / 2)] - lev[i]; if (depth <= limit) continue;
    const l = out.at(-1); if (l && t - l.end < 0.25) { l.end = t; l.depth = Math.max(l.depth, depth); } else out.push({ at: t, end: t, depth });
  }
  return out.filter((h) => h.end - h.at >= 0.09).map((h) => ({ at: +h.at.toFixed(1), dur: +(h.end - h.at + H).toFixed(2), depth: +h.depth.toFixed(1) }));
}
/** when somebody speaks, from the voice as it is in the mix */
function spokenSpans(entries, duration, run) {
  const a = buildAudio(entries.filter((e) => e.role === 'voice'), duration, { loudnorm: false });
  const out = String(run(['-y', '-hide_banner', '-nostats', '-f', 'lavfi', '-i', `color=c=black:s=16x16:d=${duration}`, ...a.inArgs, '-filter_complex', `${a.filter};[aout]silencedetect=n=-35dB:d=0.25[z]`, '-map', '[z]', '-f', 'null', '-']));
  const from = [...out.matchAll(/silence_start: (-?[\d.]+)/g)].map((m) => Math.max(0, +m[1])), to = [...out.matchAll(/silence_end: ([\d.]+)/g)].map((m) => +m[1]), spans = []; let cur = 0;
  from.forEach((s, i) => { if (s - cur > 0.2) spans.push({ start: cur, end: s }); cur = to[i] ?? duration; }); if (duration - cur > 0.2) spans.push({ start: cur, end: duration }); return spans;
}

function loudnormFilter(gainDb, print, target = TARGET_LUFS) {
  const meas = `loudnorm=I=${target}:TP=-1.5:LRA=11:print_format=json`;
  if (gainDb === null) return print ? meas : `loudnorm=I=${target}:TP=-1.5:LRA=11`;
  // exact gain + true-peak limiter (sfx peaks get tamed, speech reaches the target); `print` appends a meter to verify
  // true-peak safe: limit at 4x oversampling to -2.5 dBFS (AAC encoding was measured to add up to 1.1 dB of overshoot), then back to 48 kHz
  const chain = `volume=${gainDb.toFixed(2)}dB,aresample=192000,alimiter=limit=0.75:attack=2:release=80:level=false,aresample=48000`;
  return print ? `${chain},${meas}` : chain;
}

/** How loud the (ducked) music is under speech and in the pauses, from the real mix graph. null without voice + music. */
export function musicUnderSpeech(entries, duration, speech, run, levels = undefined, { phone = false } = {}) {
  if (!entries.some((e) => e.role === 'voice') || !entries.some((e) => e.role === 'music')) return null;
  levels ??= measureLevels(entries, duration, run); if (levels?.voice == null) return null;
  const longest = Math.max(...speech.map((s) => s.end - s.start)), inSpeech = speech.filter((s) => s.end - s.start >= Math.min(0.8, longest)).map((s) => [s.start + Math.min(0.3, (s.end - s.start) / 3), s.end]);
  const quiet = []; let cur = 0; for (const s of [...speech, { start: duration, end: duration }]) { if (s.start - cur > 1.5) quiet.push([cur + 1.2, s.start]); cur = s.end; }
  const level = (stem, spans, pre = '') => {
    if (!spans.length) return null;
    const a = buildAudio(entries, duration, { loudnorm: false, levels, stem }), n = spans.length;
    // cut with atrim, not aselect: aselect keeps everything in the ffmpeg 8.0.1 of Ubuntu 26.04, and the music came out 10 dB too quiet
    const cut = `[aout]${pre}asplit=${n}${spans.map((_, k) => `[c${k}]`).join('')};${spans.map(([x, y], k) => `[c${k}]atrim=${x.toFixed(2)}:${y.toFixed(2)},asetpts=PTS-STARTPTS[d${k}]`).join(';')};${spans.map((_, k) => `[d${k}]`).join('')}concat=n=${n}:v=0:a=1,volumedetect[z]`;
    const out = run(['-y', '-hide_banner', '-nostats', '-f', 'lavfi', '-i', `color=c=black:s=16x16:d=${duration}`, ...a.inArgs, '-filter_complex', `${a.filter};${cut}`, '-map', '[z]', '-f', 'null', '-']);
    const v = Number(/mean_volume: (-?[\d.]+|-inf) dB/.exec(out)?.[1]); return Number.isFinite(v) ? v : -91;
  };
  const voice = level('voice', inSpeech), music = level('music', inSpeech), pause = level('music', quiet);
  return { voice, music, ...(phone ? { phoneUnder: +(level('voice', inSpeech, `${PHONE},`) - level('music', inSpeech, `${PHONE},`)).toFixed(1) } : {}), under: +(voice - music).toFixed(1), pauseLift: pause == null ? null : +(pause - music).toFixed(1) };
}

/** Loudness-matched mix: measure, apply gain+limiter, re-measure and correct once (limiter eats loudness). */
export function buildAudioTwoPass(entries, duration, run, { loop = false } = {}) {
  if (!entries.length) return null;
  const levels = measureLevels(entries, duration, run), target = targetFor(entries);
  const measure = (gainDb) => {
    const a = buildAudio(entries, duration, { print: true, gainDb, levels, loop });
    const out = run(['-y', '-hide_banner', '-nostats', '-f', 'lavfi', '-i', `color=c=black:s=16x16:d=${duration}`, ...a.inArgs, '-filter_complex', a.filter, '-map', a.map, '-f', 'null', '-']);
    const j = /\{[^{}]*"input_i"[^{}]*\}/.exec(out)?.[0];
    try { const v = Number(JSON.parse(j).input_i); return Number.isFinite(v) ? v : null; } catch { return null; }
  };
  const i0 = measure(null);
  if (i0 === null) return buildAudio(entries, duration, { levels, loop });          // silent / unmeasurable -> plain single pass
  let gain = target - i0;
  for (let k = 0; k < 4; k++) {            // limiter eats loudness: nudge until within 0.4 LU (or give up)
    const ik = measure(gain);
    if (ik === null || Math.abs(target - ik) < 0.4) break;
    gain += target - ik;
  }
  return buildAudio(entries, duration, { gainDb: Math.min(gain, 30), levels, loop });
}

/**
 * Seamless-loop audio: `mix` is the full-length mixed audio file (D s). Returns a wav of length D-L whose first L seconds
 * crossfade the end of the track (last L s) into its start, so playback wraps without a click.
 * Uses two separate inputs of the same file (an asplit+atrim+amix graph stalls in ffmpeg).
 */
export function loopAudioFile(mix, out, D, L, run) {
  const f = `[0:a]atrim=start=0:end=${D - L},asetpts=PTS-STARTPTS,volume='sin(min(1,t/${L})*PI/2)':eval=frame[a];` +
    `[1:a]atrim=start=${D - L}:end=${D},asetpts=PTS-STARTPTS,volume='cos(min(1,t/${L})*PI/2)':eval=frame[b];` +
    `[2:a]atrim=start=${L}:end=${D - L},asetpts=PTS-STARTPTS[body];` +
    `[a][b]amix=inputs=2:normalize=0:duration=longest[head];[head]atrim=0:${L}[h2];[h2][body]concat=n=2:v=0:a=1[o]`;
  run(['-y', '-loglevel', 'error', '-i', mix, '-i', mix, '-i', mix, '-filter_complex', f, '-map', '[o]', '-c:a', 'pcm_s16le', out]);
}
