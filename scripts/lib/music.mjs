// Music from the library: moods in plain words, where a track's intro, build and drop are, and two or three tracks in one video.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

/** plain word -> folder names of music packs, best first */
export const MOODS = {
  epic: ['dramatic-orchestral', 'epic', 'cinematic', 'action-intense'], dramatic: ['dramatic-orchestral', 'cinematic', 'epic', 'tension-dark'], cinematic: ['cinematic', 'dramatic-orchestral', 'epic'],
  tense: ['tension-dark', 'suspense', 'dark', 'dramatic-orchestral'], dark: ['tension-dark', 'dark', 'dramatic-orchestral'], mysterious: ['mysterious', 'mystery', 'tension-dark', 'ambient-peaceful'], suspense: ['suspense', 'tension-dark', 'dramatic-orchestral'],
  action: ['action-intense', 'action', 'dramatic-orchestral'], war: ['military-march', 'action-intense', 'dramatic-orchestral'], march: ['military-march', 'dramatic-orchestral'], calm: ['ambient-peaceful', 'calm', 'peaceful'], sad: ['sad', 'emotional', 'ambient-peaceful'],
  happy: ['bright-happy', 'happy', 'fun'], playful: ['bright-happy', 'playful', 'funny', 'fun'], modern: ['electronic-modern', 'electronic', 'technology'], medieval: ['world-celtic-medieval', 'medieval', 'dramatic-orchestral'],
  asia: ['world-asia'], india: ['world-india'], africa: ['world-latin-africa'], latin: ['world-latin-africa'], 'middle east': ['world-middle-east'],
};
const norm = (t) => String(t).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-');
const tracks = (lib) => lib.items.filter((i) => i.type === 'audio' && (i.tags ?? []).includes('music') && !['share-alike', 'blocked'].includes(i.risk) && fs.existsSync(lib.filePath(i)));
export const moodsOf = (lib) => [...new Set(tracks(lib).flatMap((i) => i.tags).filter((t) => t !== 'music').map(norm))];
export function moodPool(lib, mood) {
  const all = tracks(lib), has = (m) => all.filter((i) => i.tags.some((t) => norm(t) === m) || norm(path.dirname(i.file)).endsWith(`-${m}`));
  for (const m of [norm(mood), ...(MOODS[String(mood).toLowerCase().trim()] ?? [])]) { const p = has(m); if (p.length) return p; }
  return [];
}

/** heard on a phone (300-4000 Hz) and building over time: higher is better for a story */
export const storyScore = (k) => Math.max(-20, k.mid ?? 0) + Math.min(6, Math.max(0, k.rise ?? 0)) + (k.drop !== null ? Math.min(4, k.lift / 2) : 0);

/** {intro, build, drop, lift, dur, mid, rise}: seconds. drop = the strongest lasting step up in loudness (null when there is none), lift = its size in dB. */
export function musicMarks(lib, item) {
  const file = lib.filePath(item), at = path.join(lib.root, 'media/music/marks.json'), key = `${item.id}:${fs.statSync(file).size}:2`;
  let all = {}; try { all = JSON.parse(fs.readFileSync(at, 'utf8')); } catch { /* first time */ }
  if (all[key]) return all[key];
  const R = 8000, r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(R), '-t', '420', '-f', 's16le', '-'], { maxBuffer: 1 << 28 });
  all[key] = marksOf(r.stdout ?? Buffer.alloc(0), R);
  try { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, JSON.stringify(all)); } catch { /* only a cache */ }
  return all[key];
}
export function marksOf(pcm, R) {
  const H = 0.25, w = Math.round(R * H), n = Math.floor(pcm.length / 2 / w), e = [], db = (p) => 10 * Math.log10(p + 1e-9);
  for (let i = 0; i < n; i++) { let s = 0; for (let k = i * w; k < (i + 1) * w; k++) { const v = pcm.readInt16LE(k * 2) / 32768; s += v * v; } e.push(s / w); }
  const mean = (a, b) => { a = Math.max(0, a); b = Math.min(n, b); let s = 0; for (let i = a; i < b; i++) s += e[i]; return s / Math.max(1, b - a); }, med = db([...e].sort((a, b) => a - b)[Math.floor(n / 2)] ?? 0), dur = +(n * H).toFixed(2);
  // mid: share of the energy between 300 Hz and 4 kHz (dB, 0 = all of it): what a phone speaker can play. rise: how much louder the second half of the first minute is
  let y1 = 0, y2 = 0, x1 = 0, x2 = 0, all = 0, mid = 0; const k = Math.exp(-2 * Math.PI * 300 / R); for (let i = 0; i < n * w; i++) { const x = pcm.readInt16LE(i * 2) / 32768, a = k * (y1 + x - x1); x1 = x; y1 = a; const b = k * (y2 + a - x2); x2 = a; y2 = b; all += x * x; mid += b * b; }
  const minute = Math.min(n, Math.round(60 / H)), rise = db(mean(minute / 2 | 0, minute)) - db(mean(0, minute / 2 | 0));
  let intro = 0; while (intro < n - 1 && db(mean(intro, intro + 4)) < med - 8) intro++;
  let best = 0, drop = null; for (let i = Math.round(4 / H); i < n - Math.round(6 / H); i++) { const lift = db(mean(i, i + 20)) - db(mean(i - 14, i)); if (lift > best && db(mean(i, i + 20)) > med - 3) { best = lift; drop = i; } }
  if (best < 3) drop = null;
  if (drop !== null) { let j = drop; for (let i = drop - 3; i <= drop + 3; i++) if (i > 0 && e[i] / (e[i - 1] + 1e-9) > e[j] / (e[j - 1] + 1e-9)) j = i; drop = j; }
  return { intro: +(intro * H).toFixed(2), build: drop === null ? null : +Math.max(intro * H, drop * H - 6).toFixed(2), drop: drop === null ? null : +(drop * H).toFixed(2), lift: +best.toFixed(1), dur, mid: +(db(mid) - db(all)).toFixed(1), rise: +rise.toFixed(1) };
}

/**
 * parts: [{mood | library | file, at?, drop?, volume?, start? ...}] -> audio entries. `at`: where the track begins (its scene), `drop`: the
 * moment the track's drop should fall on. timeOf turns a scene number, {word} or {t} into seconds. Neighbours are cross-faded.
 */
const noMood = (lib, mood) => `music: no library track for mood "${mood}". Moods in the library: ${moodsOf(lib).join(', ') || 'none (import a music pack: node scripts/library.mjs import-zip pack.zip)'}. Plain words that work too: ${Object.keys(MOODS).join(', ')}`;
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
        const lead = target - a, fit = pool.map((t) => ({ t, k: musicMarks(lib, t) })).filter((x) => x.k.drop !== null && x.k.drop >= Math.min(lead, 0.5) && x.k.dur - x.k.drop >= Math.min(need - lead, 20)).sort((p, q) => Math.min(9, q.k.lift) - Math.min(9, p.k.lift));
        if (fit.length) item = fit[seed % Math.min(3, fit.length)].t;
      }
      if (!item) {   // long enough first (no loop seam); of those the ones a phone can play and that build up. The story decides between the best three.
        const long = pool.filter((t) => (t.duration ?? 0) >= need), c = (long.length ? long : pool).map((t) => ({ t, s: storyScore(musicMarks(lib, t)) + (long.length ? 0 : (t.duration ?? 0) / 10) })).sort((p, q) => q.s - p.s || String(p.t.id).localeCompare(q.t.id)), best = c.filter((x) => x.s >= c[0].s - 3).slice(0, 3); item = best[seed % best.length].t;
      }
    }
    if (from !== undefined && !(from >= 0 && from < (item?.duration ?? Infinity) - 1)) fail(`music: "from" is the second of the track to begin at; ${item?.id ?? 'this track'} is ${item?.duration ?? '?'} s long, so ${JSON.stringify(from)} does not fit`);
    if (item) taken.add(item.id);
    let start = a, offset = rest.offset ?? 0;
    if (target !== null && item && rest.offset === undefined) { const k = musicMarks(lib, item); if (k.drop !== null) { offset = k.drop - (target - a); if (offset < 0) { start = a - offset; offset = 0; if (start > a + 4) { start = a; note = ' (its drop comes too early for that moment)'; } } if (!note) note = `, drop on ${target.toFixed(1)} s`; } else note = ' (this track has no drop)'; }
    const length = item?.duration ?? null, loop = rest.loop ?? (length !== null ? length - offset < z - start - 0.5 : true), part = parts.length > 1;
    if (item) log(`music${part ? ` ${i + 1}` : ''}: ${mood ? `mood "${mood}" -> ` : ''}${item.id} (${length ?? '?'} s${from ? `, from ${from} s` : ''}${loop ? ', looped' : ', trimmed'}${note})`);
    out.push({ role: 'music', volume: 0.25, fadeIn: i ? X : 0.5, fadeOut: next !== undefined ? X : 1.5, ...rest, start: +start.toFixed(3), loop, ...(offset ? { offset: +offset.toFixed(3) } : {}), ...(part ? { duration: +(z - start).toFixed(3) } : {}), ...(item ? { id: item.id, file: lib.filePath(item) } : { file: path.resolve(m.file) }) });
  });
  return out;
}
