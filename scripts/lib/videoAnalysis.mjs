// Measures how a finished video is made: shots, pace, movement, captions, colours, sound. No AI and no internet:
// ffmpeg decodes the file once to small pictures, the numbers are worked out here frame by frame (memory stays flat for long videos).
import { spawn } from 'node:child_process';

export const THUMB = 96;   // width of the pictures the numbers come from
const med = (xs) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const r = (x, d = 2) => +x.toFixed(d);

/** calls onFrame(rgb, index) for `fps` small pictures a second */
export function readFrames(file, { fps, width = THUMB, height, from = 0, seconds }, onFrame) {
  return new Promise((res, rej) => {
    const p = spawn('ffmpeg', ['-v', 'error', ...(from ? ['-ss', String(from)] : []), '-i', file, ...(seconds ? ['-t', String(seconds)] : []), '-an', '-sn', '-vf', `fps=${fps},scale=${width}:${height}:flags=area`, '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], { stdio: ['ignore', 'pipe', 'pipe'] });
    const size = width * height * 3, buf = Buffer.alloc(size); let have = 0, n = 0, err = '';
    p.stdout.on('data', (d) => { let i = 0; while (i < d.length) { const k = Math.min(size - have, d.length - i); d.copy(buf, have, i, i + k); have += k; i += k; if (have === size) { onFrame(buf, n++); have = 0; } } });
    p.stderr.on('data', (d) => (err += d)); p.on('error', rej); p.on('close', (c) => (n ? res(n) : rej(new Error(err.trim() || `ffmpeg stopped (${c})`))));
  });
}
/** mono sound at `rate` samples a second */
export function readSound(file, rate = 16000) {
  return new Promise((res, rej) => {
    const p = spawn('ffmpeg', ['-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', String(rate), '-f', 'f32le', '-'], { stdio: ['ignore', 'pipe', 'ignore'] }), parts = [];
    p.stdout.on('data', (d) => parts.push(d)); p.on('error', rej); p.on('close', () => { const b = Buffer.concat(parts); res(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~3)))); });
  });
}

/** Collects numbers per frame: feed it pictures in order, then finish(). */
export class FrameMeter {
  constructor(width, height, fps) {
    Object.assign(this, { width, height, fps, n: 0, diff: [], hist: [], light: [], sat: [], prevL: null, prevH: null, pal: new Map(), mix: [], past: [], span: Math.max(1, Math.round(fps * 0.2)) });
    this.rowEdge = new Float64Array(height); this.rowChange = new Float64Array(height); this.prevEdge = null; this.bandChange = [];
  }
  add(rgb) {
    const { width: w, height: h } = this, L = new Uint8Array(w * h), H = new Float32Array(64); let light = 0, sat = 0;
    for (let i = 0, j = 0; i < L.length; i++, j += 3) {
      const a = rgb[j], b = rgb[j + 1], c = rgb[j + 2], mx = Math.max(a, b, c), mn = Math.min(a, b, c);
      L[i] = (a * 77 + b * 150 + c * 29) >> 8; light += L[i]; sat += mx ? (mx - mn) / mx : 0; H[((a >> 6) << 4) | ((b >> 6) << 2) | (c >> 6)]++;
    }
    if (this.n % Math.max(1, Math.round(this.fps / 2)) === 0) for (let j = 0; j < rgb.length; j += 21) { const k = ((rgb[j] >> 5) << 6) | ((rgb[j + 1] >> 5) << 3) | (rgb[j + 2] >> 5), e = this.pal.get(k) ?? [0, 0, 0, 0]; e[0]++; e[1] += rgb[j]; e[2] += rgb[j + 1]; e[3] += rgb[j + 2]; this.pal.set(k, e); }
    // strong light/dark steps side by side: letters have many, pictures few. Kept per row, to find where captions sit
    const edge = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) { let e = 0, ch = 0; for (let x = 1; x < w; x++) { const i = y * w + x; if (Math.abs(L[i] - L[i - 1]) > 70) { edge[i] = 1; e++; } if (this.prevEdge && edge[i] !== this.prevEdge[i]) ch++; } this.rowEdge[y] += e; this.rowChange[y] += ch; }
    let d = 0, hd = 0;
    if (this.prevL) { for (let i = 0; i < L.length; i++) d += Math.abs(L[i] - this.prevL[i]); d /= L.length; for (let i = 0; i < 64; i++) hd += Math.abs(H[i] - this.prevH[i]); hd /= 2 * L.length; }
    // a blend: the picture in the middle is the average of the ones 0.2 s before and after it. A camera move or a hard cut is not.
    const past = this.past, sp = this.span; past.push(L); if (past.length > 2 * sp + 1) past.shift();
    if (past.length === 2 * sp + 1) { const a = past[0], m = past[sp]; let far = 0, off = 0; for (let i = 0; i < L.length; i++) { far += Math.abs(L[i] - a[i]); off += Math.abs(m[i] - (L[i] + a[i]) / 2); } this.mix[this.n - sp] = [far / L.length, far ? off / far : 1]; }
    this.diff.push(d); this.hist.push(hd); this.light.push(light / L.length / 255); this.sat.push(sat / L.length); this.prevL = L; this.prevH = H; this.prevEdge = edge; this.n++;
  }
  palette(k = 5) {
    const out = [];
    for (const [n, a, b, c] of [...this.pal.values()].sort((x, y) => y[0] - x[0])) { const q = [a / n, b / n, c / n]; if (out.every((o) => Math.hypot(o[0] - q[0], o[1] - q[1], o[2] - q[2]) > 48)) out.push(q); if (out.length === k) break; }
    return out.map((q) => '#' + q.map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''));
  }
}

/**
 * Times (s) where a new shot starts. A cut is a picture change that stands out from the changes around it, so fast camera
 * moves do not count. Dissolves and fades come from `mix` (see FrameMeter.add).
 */
export function findCuts(diff, hist, fps, { minShot = 0.25, mix = [] } = {}) {
  const cuts = [], win = Math.max(2, Math.round(fps * 0.5));
  for (let i = 1; i < diff.length; i++) {
    const near = []; for (let k = Math.max(1, i - win); k <= Math.min(diff.length - 1, i + win); k++) if (k !== i) near.push(diff[k]);
    const base = med(near), peak = diff[i] >= (diff[i - 1] ?? 0) && diff[i] >= (diff[i + 1] ?? 0);
    if (!peak || diff[i] < 9 || diff[i] < base * 3 + 4 || (hist[i] < 0.12 && diff[i] < 30)) continue;
    const t = i / fps; if (cuts.length && t - cuts.at(-1) < minShot) continue; cuts.push(r(t));
  }
  // a blend shows as a short dip: only in its middle is the picture the average of both sides (0 = exactly, 0.5 = not at all)
  const sp = Math.max(1, Math.round(fps * 0.2)), at = (i) => mix[i] ?? [0, 1], soft = [];
  for (let i = 0; i < mix.length; i++) {
    const [far, off] = at(i), strong = far > 10 && off < 0.22, dip = far > 4.5 && off < 0.28 && at(i - sp)[1] > 0.38 && at(i + sp)[1] > 0.38;
    if ((strong || dip) && i / fps > 0.4) soft.push([i, off]);
  }
  for (let i = 0; i < soft.length;) {
    let j = i, best = i; while (j < soft.length && (j === i || soft[j][0] - soft[j - 1][0] <= 2)) { if (soft[j][1] < soft[best][1]) best = j; j++; }
    const t = r(soft[best][0] / fps), known = cuts.some((c) => Math.abs(c - t) <= 0.6); i = j;
    if (!known) cuts.push(t);
  }
  return cuts.sort((x, y) => x - y);
}

/** stretches (s) where the picture does not move at all */
export function findFrozen(diff, fps, minSec = 1) {
  const out = []; let from = -1;
  for (let i = 1; i <= diff.length; i++) { const still = i < diff.length && diff[i] < 0.12; if (still && from < 0) from = i - 1; if (!still && from >= 0) { if ((i - 1 - from) / fps >= minSec) out.push([r(from / fps), r((i - 1) / fps)]); from = -1; } }
  return out;
}

/** where burned-in captions most likely sit (percent from the top), or null. A guess from letter-like edges that keep changing. */
export function findCaptionBand(rowEdge, rowChange, frames, width) {
  const h = rowEdge.length, score = Array.from(rowEdge, (e, y) => (e / frames / width) * Math.min(1, rowChange[y] / Math.max(1, e) / 0.06));
  const size = Math.max(2, Math.round(h * 0.06)); let best = -1, top = 0;
  for (let y = Math.round(h * 0.08); y + size <= h * 0.95; y++) { const s = avg(score.slice(y, y + size)); if (s > best) { best = s; top = y; } }
  const rest = med(score); if (best < 0.02 || best < rest * 3 + 0.008) return null;
  let a = top, b = top + size; while (a > 0 && score[a - 1] > best * 0.45) a--; while (b < h && score[b] > best * 0.45) b++;
  return { top: r((a / h) * 100, 0), bottom: r((b / h) * 100, 0) };
}

/** loudness over time -> where it is loud, quiet or silent */
export function soundFacts(pcm, rate, duration) {
  const hop = Math.round(rate / 20), db = []; for (let i = 0; i + hop <= pcm.length; i += hop) { let s = 0; for (let k = i; k < i + hop; k++) s += pcm[k] * pcm[k]; db.push(10 * Math.log10(s / hop + 1e-10)); }
  const silent = []; let from = -1;
  for (let i = 0; i <= db.length; i++) { const q = i < db.length && db[i] < -45; if (q && from < 0) from = i; if (!q && from >= 0) { if ((i - from) / 20 >= 0.7) silent.push([r(from / 20), r(i / 20)]); from = -1; } }
  const hits = []; for (let i = 2; i < db.length; i++) if (db[i] > -38 && db[i] - Math.min(db[i - 1], db[i - 2]) > 9 && (!hits.length || i / 20 - hits.at(-1) > 0.15)) hits.push(r(i / 20));
  const n = Math.max(1, Math.min(60, Math.ceil(duration / 2))), curve = Array.from({ length: n }, (_, k) => { const s = db.slice(Math.floor((k * db.length) / n), Math.floor(((k + 1) * db.length) / n)); return s.length ? r(10 * Math.log10(avg(s.map((x) => 10 ** (x / 10)))), 0) : -99; });
  return { silent, hits, curve };
}

/** numbers about the shots between the cuts */
export function shotFacts(cuts, duration) {
  const starts = [0, ...cuts], len = starts.map((s, i) => r((starts[i + 1] ?? duration) - s));
  const step = duration > 120 ? 30 : duration > 40 ? 10 : 5, pace = Array.from({ length: Math.ceil(duration / step) }, (_, k) => cuts.filter((c) => c >= k * step && c < (k + 1) * step).length);
  return { shots: starts.length, average: r(avg(len)), median: r(med(len)), shortest: Math.min(...len), longest: Math.max(...len), cutsPerMinute: r((cuts.length / duration) * 60, 1), firstChange: cuts[0] ?? null, pace: { everySeconds: step, cuts: pace }, lengths: len };
}

export function wordFacts(words, duration) {
  if (!words?.length) return null;
  const text = words.map((w) => (w.word ?? w.text).trim()), spoken = words.at(-1).end - words[0].start, gaps = words.slice(1).map((w, i) => w.start - words[i].end);
  const sentences = text.join(' ').split(/(?<=[.!?।])\s+/).filter(Boolean);
  return { words: words.length, perMinute: Math.round((words.length / Math.max(1, spoken)) * 60), startsAt: r(words[0].start), endsAt: r(words.at(-1).end), longestPause: r(Math.max(0, ...gaps)), sentences: sentences.length, wordsPerSentence: r(words.length / Math.max(1, sentences.length), 1),
    questions: sentences.filter((s) => /\?/.test(s)).length, hook: words.filter((w) => w.start < 3).map((w) => (w.word ?? w.text).trim()).join(' '), silentTail: r(Math.max(0, duration - words.at(-1).end)) };
}

/** plain-language remarks for a short or a long video. Rules of thumb, not promises about views. */
export function remarks(a) {
  const out = [], short = a.duration <= 180, s = a.shots;
  const add = (kind, text, at) => out.push({ kind, text, ...(at !== undefined ? { at } : {}) });
  const first = Math.min(s.firstChange ?? Infinity, a.motion.firstMove ?? Infinity);
  if (first > 2) add('fix', `Nothing new happens in the first ${Number.isFinite(first) ? first.toFixed(1) + ' s' : 'part'}: change the picture within 1.5 s.`, 0); else add('good', `The picture changes ${first.toFixed(1)} s in, a quick start.`);
  if (a.voice && a.voice.startsAt > 1) add('fix', `The voice starts late (${a.voice.startsAt} s).`, 0);
  if (short && s.median > 5 && a.motion.average < 2.5) add('fix', `Shots are long (typically ${s.median} s) and calm: add moves or cuts every 2-4 s.`);
  a.frozen.slice(0, 5).forEach(([x, y]) => add('fix', `The picture stands still for ${(y - x).toFixed(1)} s.`, x));
  a.sound?.silent.filter(([x, y]) => y - x >= 1 && y < a.duration - 0.3).slice(0, 5).forEach(([x, y]) => add('fix', `Silence for ${(y - x).toFixed(1)} s.`, x));
  if (!a.sound) add('fix', 'The video has no sound.');
  else if (a.sound.lufs !== null && Math.abs(a.sound.lufs + 14) > 2) add('fix', `Loudness is ${a.sound.lufs} LUFS; YouTube plays at about -14.`);
  if (a.voice && a.voice.perMinute < 125) add('fix', `Slow speech: ${a.voice.perMinute} words a minute (150-185 suits Shorts).`); else if (a.voice && a.voice.perMinute > 210) add('fix', `Very fast speech: ${a.voice.perMinute} words a minute.`);
  if (a.captions && short && a.vertical && a.captions.bottom > 82) add('fix', `Captions reach ${a.captions.bottom}% down, under the Shorts title and buttons (keep them above 80%).`);
  if (a.sound && a.sound.cutsWithSound !== null && a.shots.shots > 4) add(a.sound.cutsWithSound >= 40 ? 'good' : 'idea', `${a.sound.cutsWithSound}% of the cuts have a sound on them.`);
  if (a.light.average < 0.18) add('idea', 'The picture is dark overall; phones in daylight will show little.');
  return out;
}

/** measured style -> settings for the next story: a scene list with the same rhythm, to be filled with your own words and scenes */
export function rhythmPlan(a) {
  const len = a.shots.lengths, wpm = a.voice?.perMinute ?? 160, scenes = [], min = a.duration > 180 ? 5 : 1.6; let start = 0, d = 0;
  len.forEach((x, i) => { d += x; if (d >= min || i === len.length - 1) { scenes.push({ start: r(start), seconds: r(d), words: Math.max(0, Math.round((d * wpm) / 60)) }); start += d; d = 0; } });
  if (scenes.length > 1 && scenes.at(-1).seconds < min) { const z = scenes.pop(), y = scenes.at(-1); y.seconds = r(y.seconds + z.seconds); y.words += z.words; }
  return scenes;
}

export const vocabulary = { med, avg, r };
