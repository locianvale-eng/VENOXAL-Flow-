// Music from the library: moods in plain words, where a track's intro, build and drop are, and two or three tracks in one video.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pieceNamed } from './musicCredit.mjs';
import { STING_LIMIT, earOf } from './smooth.mjs';

/** plain word -> folder names of music packs, best first */
export const MOODS = {
  epic: ['dramatic-orchestral', 'epic', 'cinematic', 'action-intense'], dramatic: ['dramatic-orchestral', 'cinematic', 'epic', 'tension-dark'], cinematic: ['cinematic', 'dramatic-orchestral', 'epic'],
  adventure: ['adventure', 'uplifting', 'epic', 'dramatic-orchestral', 'cinematic'], mystery: ['mystery', 'mysterious', 'suspense', 'tension-dark'],
  tense: ['tension-dark', 'suspense', 'dark', 'dramatic-orchestral'], dark: ['tension-dark', 'dark', 'dramatic-orchestral'], mysterious: ['mysterious', 'mystery', 'tension-dark', 'ambient-peaceful'], horror: ['horror', 'tension-dark'], electronic: ['electronic', 'electronic-modern', 'technology'], suspense: ['suspense', 'tension-dark', 'dramatic-orchestral'],
  action: ['action-intense', 'action', 'dramatic-orchestral'], war: ['military-march', 'action-intense', 'dramatic-orchestral'], march: ['military-march', 'dramatic-orchestral'], calm: ['ambient-peaceful', 'calm', 'peaceful'], sad: ['sad', 'emotional', 'ambient-peaceful'],
  happy: ['bright-happy', 'happy', 'fun'], playful: ['bright-happy', 'playful', 'funny', 'fun'], modern: ['electronic-modern', 'electronic', 'technology'], medieval: ['world-celtic-medieval', 'medieval', 'dramatic-orchestral'],
  asia: ['world-asia'], india: ['world-india'], africa: ['world-latin-africa'], latin: ['world-latin-africa'], 'middle east': ['world-middle-east'],
};
const norm = (t) => String(t).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-');
const tracks = (lib) => lib.items.filter((i) => i.type === 'audio' && !i.byName && (i.tags ?? []).includes('music') && !['share-alike', 'blocked'].includes(i.risk) && fs.existsSync(lib.filePath(i)));
export const moodsOf = (lib) => [...new Set(tracks(lib).flatMap((i) => i.tags).filter((t) => t !== 'music').map(norm))];
/** moods that sound like film music: real instruments, never a synth, electronic or horror track */
export const FILM = ['cinematic', 'adventure', 'mystery', 'epic'];
/** so many tracks to choose from are wanted for a mood; fewer in its first folder: the next ones are added */
export const PER_MOOD = 5;
const REAL = new Set('strings string-section pizzicato-strings violin viola cello double-bass woodwinds woodwind winds flute alto-flute bass-flute piccolo oboe clarinet bass-clarinet bassoon contrabassoon english-horn brass low-brass trumpet trombone tuba cimbasso horn french-horn piano harp marimba orchestra full-orchestra orchestral dramatic-orchestral timpani'.split(' '));
const MACHINE = /^(synth(s|esizers?)?|electronica?|electronic-modern|electro|edm|techno|trance|dubstep|chiptune|8-bit|technology)$/, FEAR = /^(horror|scary|creepy|horror-stinger)$/;
const one = (t) => { const n = norm(t); return [n, n.replace(/s$/, ''), n.replace(/es$/, '')].find((x) => REAL.has(x)) ?? n; };
/** what the tags (and, for a piece of the Incompetech list, its entry there) say about a track: { real: number of real instruments, machine, fear, words } */
export function traits(item) {
  const known = /macleod|incompetech/i.test(`${item.creator ?? ''} ${item.attribution ?? ''} ${item.source ?? ''} ${item.source_url ?? ''}`) ? pieceNamed(item.title ?? '') : null, words = new Set([...(item.tags ?? []), ...(known ? [...known.feel.split(','), ...known.instruments.split(','), known.kind, ...pieceMoods(known)] : [])].filter(Boolean).map(norm)), real = new Set([...words].map(one).filter((t) => REAL.has(t)));
  return { words, real: real.size, machine: [...words].some((t) => MACHINE.test(t)), fear: [...words].some((t) => FEAR.test(t)) };
}
/** moods of a piece of the Incompetech list, from its feel and instruments */
export function pieceMoods({ feel = '', instruments = '', kind = '' }) {
  const f = (r) => r.test(feel), real = new Set(instruments.split(',').map(one).filter((t) => REAL.has(t))).size, light = f(/Humorous|Bouncy|Grooving/), out = [];
  if (kind || !real || /synth|electronic/i.test(instruments)) return out;
  if (f(/Epic/) && !light) out.push('epic'); if (f(/Action|Driving|Epic/) && f(/Epic|Uplifting|Bright/) && !light && !f(/Unnerving|Eerie|Somber|Aggressive/)) out.push('adventure');
  if (f(/Mysterious|Mystical/) && !light && !f(/Unnerving/)) out.push('mystery'); if (real >= 2 && f(/Epic|Dark|Somber|Suspenseful|Intense|Uplifting|Driving|Action|Mysterious/) && !light && !f(/Unnerving/)) out.push('cinematic');
  return out;
}
/** tracks for a mood, the best folder first. For the FILM moods only tracks without synths and without horror, real instruments first */
export function moodPool(lib, mood) {
  const name = String(mood).toLowerCase().trim(), film = FILM.includes(name), wants = [norm(mood), ...(MOODS[name] ?? [])], asked = wants.some((m) => MACHINE.test(m)) || norm(mood) === 'horror', out = [];
  const all = tracks(lib).map((i) => ({ i, k: traits(i) })), fine = ({ k }) => asked || !(k.machine || k.fear), has = (m) => all.filter(({ i, k }) => k.words.has(m) || norm(path.dirname(i.file)).endsWith(`-${m}`));
  for (const m of wants) { const p = has(m), good = p.filter(fine); out.push(...(film || good.length ? good : p).filter((x) => !out.includes(x))); if (out.length >= (film ? PER_MOOD : 1)) break; }   // another mood than FILM: a synth track rather than silence
  return (film ? out.sort((a, b) => (b.k.real > 0) - (a.k.real > 0)) : out).map((x) => x.i);
}

/** heard on a phone (300-4000 Hz), building over time and not shrill (sting, see smooth.mjs): higher is better for a story */
export const storyScore = (k) => Math.max(-20, k.mid ?? 0) + Math.min(6, Math.max(0, k.rise ?? 0)) + (k.drop !== null ? Math.min(4, k.lift / 2) : 0) - ((k.low ?? 0) > LOW_LIMIT ? 8 : 0) - Math.min(8, Math.max(0, (k.sting ?? STING_LIMIT) - STING_LIMIT));
/** how good a track's drop is for a big moment: a clear step up, not a shrill one */
const dropScore = (k) => Math.min(9, k.lift) - Math.min(6, Math.max(0, (k.sting ?? STING_LIMIT) - STING_LIMIT) / 2);
/** more than this share of the energy below 150 Hz: a phone cannot play the track */
export const LOW_LIMIT = 0.7;
export const lowWarning = (name, low) => (low > LOW_LIMIT ? `music "${name}": ${Math.round(low * 100)} % of its energy is below 150 Hz, a phone cannot play that. Choose a track with strings, piano or woodwinds` : '');

/** {intro, build, drop, lift, dur, mid, rise, low, sting}: seconds. sting = how shrill (dB, smooth.mjs). low = share of the energy below 150 Hz (0 to 1). drop = the strongest lasting step up in loudness (null when there is none), lift = its size in dB. */
export function musicMarks(lib, item) {
  const file = lib.filePath(item), at = path.join(lib.root, 'media/music/marks.json'), key = `${item.id}:${fs.statSync(file).size}:4`;
  let all = {}; try { all = JSON.parse(fs.readFileSync(at, 'utf8')); } catch { /* first time */ }
  if (all[key]) return all[key];
  const R = 8000, r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(R), '-t', '420', '-f', 's16le', '-'], { maxBuffer: 1 << 28 });
  all[key] = { ...marksOf(r.stdout ?? Buffer.alloc(0), R), sting: earOf(file, { offset: 5, duration: 90 })?.sting ?? null };
  try { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, JSON.stringify(all)); } catch { /* only a cache */ }
  return all[key];
}
export function marksOf(pcm, R) {
  const H = 0.25, w = Math.round(R * H), n = Math.floor(pcm.length / 2 / w), e = [], db = (p) => 10 * Math.log10(p + 1e-9);
  for (let i = 0; i < n; i++) { let s = 0; for (let k = i * w; k < (i + 1) * w; k++) { const v = pcm.readInt16LE(k * 2) / 32768; s += v * v; } e.push(s / w); }
  const mean = (a, b) => { a = Math.max(0, a); b = Math.min(n, b); let s = 0; for (let i = a; i < b; i++) s += e[i]; return s / Math.max(1, b - a); }, med = db([...e].sort((a, b) => a - b)[Math.floor(n / 2)] ?? 0), dur = +(n * H).toFixed(2);
  // mid: share of the energy between 300 Hz and 4 kHz (dB, 0 = all of it): what a phone speaker can play. rise: how much louder the second half of the first minute is
  let y1 = 0, y2 = 0, x1 = 0, x2 = 0, all = 0, mid = 0; const k = Math.exp(-2 * Math.PI * 300 / R); for (let i = 0; i < n * w; i++) { const x = pcm.readInt16LE(i * 2) / 32768, a = k * (y1 + x - x1); x1 = x; y1 = a; const b = k * (y2 + a - x2); x2 = a; y2 = b; all += x * x; mid += b * b; }
  const low = lowShare(pcm, R), minute = Math.min(n, Math.round(60 / H)), rise = db(mean(minute / 2 | 0, minute)) - db(mean(0, minute / 2 | 0));
  let intro = 0; while (intro < n - 1 && db(mean(intro, intro + 4)) < med - 8) intro++;
  let best = 0, drop = null; for (let i = Math.round(4 / H); i < n - Math.round(6 / H); i++) { const lift = db(mean(i, i + 20)) - db(mean(i - 14, i)); if (lift > best && db(mean(i, i + 20)) > med - 3) { best = lift; drop = i; } }
  if (best < 3) drop = null;
  if (drop !== null) { let j = drop; for (let i = drop - 3; i <= drop + 3; i++) if (i > 0 && e[i] / (e[i - 1] + 1e-9) > e[j] / (e[j - 1] + 1e-9)) j = i; drop = j; }
  return { intro: +(intro * H).toFixed(2), build: drop === null ? null : +Math.max(intro * H, drop * H - 6).toFixed(2), drop: drop === null ? null : +(drop * H).toFixed(2), lift: +best.toFixed(1), dur, mid: +(db(mid) - db(all)).toFixed(1), rise: +rise.toFixed(1), low };
}
/** share of the energy below 150 Hz, 0 to 1 (24 dB per octave) */
export function lowShare(pcm, R) {
  const w = (2 * Math.PI * 150) / R, c = Math.cos(w), al = Math.sin(w) / Math.SQRT2, a0 = 1 + al, b1 = (1 - c) / a0, b0 = b1 / 2, a1 = (-2 * c) / a0, a2 = (1 - al) / a0, z = [0, 0, 0, 0]; let all = 0, low = 0;
  for (let i = 0; i < pcm.length >> 1; i++) { const x = pcm.readInt16LE(i * 2) / 32768; let y = x; for (const k of [0, 2]) { const v = y, o = b0 * v + z[k]; z[k] = b1 * v - a1 * o + z[k + 1]; z[k + 1] = b0 * v - a2 * o; y = o; } all += x * x; low += y * y; }
  return all > 0 ? +Math.min(1, low / all).toFixed(3) : 0;
}
/** the same for a file, or a part of it */
export function lowShareOf(file, from = 0, dur = 420) { const r = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(from), '-t', String(dur), '-i', file, '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], { maxBuffer: 1 << 28 }); return lowShare(r.stdout ?? Buffer.alloc(0), 8000); }

/**
 * parts: [{mood | library | file, at?, drop?, volume?, start? ...}] -> audio entries. `at`: where the track begins (its scene), `drop`: the
 * moment the track's drop should fall on. timeOf turns a scene number, {word} or {t} into seconds. Neighbours are cross-faded.
 */
const noMood = (lib, mood) => `music: no library track for mood "${mood}"${FILM.includes(String(mood).toLowerCase().trim()) ? ` with real instruments (synth, electronic and horror tracks are not taken). Get five: node scripts/library.mjs incompetech --mood ${String(mood).toLowerCase().trim()}` : ''}. Moods in the library: ${moodsOf(lib).join(', ') || 'none (import a music pack: node scripts/library.mjs import-zip pack.zip)'}. Plain words that work too: ${Object.keys(MOODS).join(', ')}`;
/** story.music -> list of parts. "auto" = something that fits most stories, or silence when the library has no music */
export const musicParts = (music) => [].concat(music).map((m) => (m === 'auto' || m === true ? { auto: true, mood: 'cinematic' } : typeof m === 'string' ? { mood: m } : m));
/** a wrong mood or item is reported before the long work starts ('' = fine) */
export const checkMusic = (lib, music) => musicParts(music).map((m) => (m.library ? (lib.get(m.library) ? '' : `music: library item "${m.library}" not found`) : m.file || m.auto || moodPool(lib, m.mood).length ? '' : noMood(lib, m.mood))).filter(Boolean).join('\n');
export function planMusic({ lib, parts, total, timeOf, seed = 0, log = () => {}, fail = (m) => { throw new Error(m); } }) {
  const X = 1.2, out = [], taken = new Set(), begin = parts.map((m, i) => (m.at !== undefined ? timeOf(m.at) : i ? null : m.start ?? 0));
  parts.forEach((m, i) => { if (begin[i] === null) fail(`music ${i + 1}: say where it begins, for example "at": 4 (scene number) or {"word": "1917"}`); if (i && begin[i] <= begin[i - 1] + 2) fail(`music ${i + 1}: it must begin at least 2 s after the one before (it begins at ${begin[i].toFixed(1)} s)`); });
  parts.forEach((m, i) => {
    const { at, drop, mood, library, auto, start: _s, from, big: _b, fit: _f, breath: _h, ...rest0 } = m, rest = from === undefined ? rest0 : { ...rest0, offset: from }, next = begin[i + 1], a = i ? Math.max(0, begin[i] - X / 2) : begin[i], z = next !== undefined ? Math.min(total, next + X / 2) : total, need = z - a, target = drop !== undefined ? timeOf(drop === true ? (at ?? 1) : drop) : null;
    let item = library ? lib.get(library) : null, note = ''; if (library && !item) fail(`music: library item "${library}" not found`);
    if (!item && !m.file) {
      const pool = moodPool(lib, mood).filter((t) => !taken.has(t.id));
      if (!pool.length) { if (auto) return; fail(noMood(lib, mood)); }
      if (target !== null) {   // the track whose drop fits best: loud step up, enough music before it and after it
        const lead = target - a, fit = pool.map((t) => ({ t, k: musicMarks(lib, t) })).filter((x) => x.k.drop !== null && x.k.drop >= Math.min(lead, 0.5) && x.k.dur - x.k.drop >= Math.min(need - lead, 20)).sort((p, q) => dropScore(q.k) - dropScore(p.k));
        if (fit.length) item = fit[seed % Math.min(3, fit.length)].t;
      }
      if (!item) {   // long enough first (no loop seam); of those the ones a phone can play and that build up. The story decides between the best three.
        const long = pool.filter((t) => (t.duration ?? 0) >= need), c = (long.length ? long : pool).map((t) => ({ t, s: storyScore(musicMarks(lib, t)) + (FILM.includes(String(mood).toLowerCase().trim()) ? Math.min(4, traits(t).real * 2) : 0) + (long.length ? 0 : (t.duration ?? 0) / 10) })).sort((p, q) => q.s - p.s || String(p.t.id).localeCompare(q.t.id)), best = c.filter((x) => x.s >= c[0].s - 3).slice(0, 3); item = best[seed % best.length].t;
      }
    }
    if (from !== undefined && !(from >= 0 && from < (item?.duration ?? Infinity) - 1)) fail(`music: "from" is the second of the track to begin at; ${item?.id ?? 'this track'} is ${item?.duration ?? '?'} s long, so ${JSON.stringify(from)} does not fit`);
    if (item) taken.add(item.id);
    let start = a, offset = rest.offset ?? 0;
    if (target !== null && item && rest.offset === undefined) { const k = musicMarks(lib, item); if (k.drop !== null) { offset = k.drop - (target - a); if (offset < 0) { start = a - offset; offset = 0; if (start > a + 4) { start = a; note = ' (its drop comes too early for that moment)'; } } if (!note) note = `, drop on ${target.toFixed(1)} s`; } else note = ' (this track has no drop)'; }
    const length = item?.duration ?? null, loop = rest.loop ?? (length !== null ? length - offset < z - start - 0.5 : true), part = parts.length > 1;
    if (item) log(`music${part ? ` ${i + 1}` : ''}: ${mood ? `mood "${mood}" -> ` : ''}${item.id} (${length ?? '?'} s${from ? `, from ${from} s` : ''}${loop ? ', looped' : ', trimmed'}${note})`);
    { const f = item ? lib.filePath(item) : path.resolve(m.file), w = item ? lowWarning(item.id, musicMarks(lib, item).low) : fs.existsSync(f) ? lowWarning(path.basename(f), lowShareOf(f)) : ''; if (w) log(`WARNING ${w}`); }
    out.push({ role: 'music', volume: 0.25, fadeIn: i ? X : 0.5, fadeOut: next !== undefined ? X : 1.5, ...rest, start: +start.toFixed(3), loop, ...(offset ? { offset: +offset.toFixed(3) } : {}), ...(part ? { duration: +(z - start).toFixed(3) } : {}), ...(item ? { id: item.id, file: lib.filePath(item) } : { file: path.resolve(m.file) }) });
  });
  return out;
}
