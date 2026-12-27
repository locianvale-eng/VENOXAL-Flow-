// The rules of the automatic look check (scripts/look.mjs). Input: what is where (from the renderer) and small frames (from the video).
// Every rule gives [{ kind, t, until, text, box?, level }]: level "bad" = fix it, "note" = look at it. Boxes are fractions of the frame.
import { stickerHits } from './placeCheck.mjs';
import { SHORTS_ZONES } from './safezone.mjs';

const area = (b) => b.w * b.h, over = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const join = (a, b) => { const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); return { ...a, x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }; }, short = (s) => (s.length > 34 ? `${s.slice(0, 32)}...` : s);

/** words and letters drawn one by one -> whole lines; the same text drawn twice (glow, highlight) counts once */
export function textLines(texts) {
  const out = [];
  for (const x of texts) {
    const same = out.find((o) => over(o, x) > 0.7 * Math.min(area(o), area(x)) && (o.text.includes(x.text.trim()) || x.text.includes(o.text)) && Math.abs(o.size - x.size) < 0.25 * o.size); if (same) { same.a = Math.max(same.a, x.a); continue; }
    const row = out.find((o) => o.caption === x.caption && Math.abs(o.size - x.size) < 0.15 * o.size && Math.abs(o.base - (x.y + x.h)) < 0.45 * x.size && x.x - (o.x + o.w) < x.size * 1.1 && x.x > o.x + o.w - x.size * 0.35);
    if (row) { const gap = x.x - (row.x + row.w) > x.size * 0.25; Object.assign(row, join(row, x), { text: row.text + (gap ? ' ' : '') + x.text, a: Math.max(row.a, x.a) }); } else out.push({ ...x, text: x.text.trim(), base: x.y + x.h });
  }
  return out;
}

/** things seen in several samples in a row become one finding; shorter than `least` seconds is let go */
export function gather(hits, step, least) {
  const open = new Map(), out = [];
  for (const h of [...hits].sort((a, b) => a.t - b.t)) { const o = open.get(h.key); if (o && h.t - o.until <= step * 1.6) o.until = h.t; else { const n = { ...h, until: h.t }; open.set(h.key, n); out.push(n); } }
  return out.filter((o) => o.until - o.t + step >= least - 1e-6).map(({ key, ...o }) => o);
}

/** frames: [{ t, texts, models }], step = seconds between them, skip(t) = a transition is running */
export function placementProblems(frames, { step, portrait = true, skip = () => false, seconds = Infinity }) {
  const hits = [], seen = new Map();
  for (const f of frames) {
    if (skip(f.t)) continue; const L = textLines(f.texts), M = f.models.filter((m) => m.a > 0.5 && m.x + m.w > 0 && m.x < 1 && m.y + m.h > 0 && m.y < 1);
    const add = (kind, key, text, box, level = 'bad') => hits.push({ kind, key: `${kind}|${key}`, t: f.t, text, box, level });
    L.forEach((a, i) => {
      if (a.a < 0.6) return; const was = seen.get(a.text), still = was && f.t - was.t <= step * 1.6 && Math.abs(was.x - a.x) < 0.012; seen.set(a.text, { t: f.t, x: a.x });
      for (const b of L.slice(i + 1)) if (b.a >= 0.6 && over(a, b) > 0.16 * Math.min(area(a), area(b))) add('overlap', [a.text, b.text].join('|'), `"${short(a.text)}" and "${short(b.text)}" lie on each other`, join(a, b));
      const inFrame = over(a, { x: 0, y: 0, w: 1, h: 1 }) / Math.max(1e-9, area(a)); if (still && inFrame > 0.1 && inFrame < 0.93) add('cut off', a.text, `"${short(a.text)}" runs out of the picture`, a);
      if (a.caption && portrait) { const z = SHORTS_ZONES.find((q) => over(a, q) > 0.05 * area(a)); if (z) add('caption zone', z.name, `the captions reach into the ${z.name} of YouTube Shorts`, a); }
      for (const m of M) { const core = { x: m.x + m.w * 0.18, y: m.y + m.h * 0.18, w: m.w * 0.64, h: m.h * 0.64 }; if (over(a, core) > 0.12 * Math.min(area(a), area(core))) add('text on model', `${a.text}|${m.name}`, `"${short(a.text)}" lies on the ${m.name}`, join(a, m)); }
    });
    for (const x of stickerHits(f.stickers, L.filter((q) => q.caption && q.a >= 0.6))) add(x.kind, x.key, x.text, x.box);
    for (const m of M) if ((m.needs === 'sea' && m.on === 'land') || (m.needs === 'land' && m.on === 'sea')) add('wrong ground', m.name, `the ${m.name} moves over ${m.on === 'sea' ? 'water' : 'land'}`, m);
    // flags: never on each other, never under a name that is not their own, never cut by the edge
    const all = (f.flags ?? []).filter((q) => q.a > 0.5), F = all.filter((q) => q.kind !== 'area'), solid = F.filter((q) => q.kind !== 'fill'), caps = L.filter((x) => x.caption && x.a >= 0.6);
    // a country that is spoken about, or its flag, must not lie behind the captions: measured on the middle part of its shape
    for (const a of all) { if (a.kind !== 'fill' && !(a.kind === 'area' && a.said)) continue; const core = { x: a.x + a.w * 0.2, y: a.y + a.h * 0.2, w: a.w * 0.6, h: a.h * 0.6 }, hidden = caps.reduce((s, x) => s + over(core, x), 0) / Math.max(1e-9, area(core)); if (hidden > 0.25 && a.h < 0.5) add('under captions', a.name, `${a.kind === 'fill' ? 'the flag of ' : ''}${a.name} lies behind the captions${a.said ? ' while it is spoken about' : ''}`, a, a.said ? 'bad' : 'note'); }
    solid.forEach((a, i) => { for (const b of solid.slice(i + 1)) if (over(a, b) > 0.08 * Math.min(area(a), area(b))) add('flags overlap', `${a.name}|${b.name}`, `the flags of ${a.name} and ${b.name} lie on each other`, join(a, b));
      for (const x of L) if (x.a >= 0.6 && over(a, x) > 0.15 * Math.min(area(a), area(x))) add('flags overlap', `${a.name}|${x.text}`, `"${short(x.text)}" lies on the flag of ${a.name}`, join(a, x)); });
    for (const a of F) { const w = seen.get(`flag ${a.name}`), still = w && f.t - w.t <= step * 1.6 && Math.abs(w.x - a.x) < 0.012 && Math.abs(w.y - a.y) < 0.012; seen.set(`flag ${a.name}`, { t: f.t, x: a.x, y: a.y }); const part = over(a, { x: 0, y: 0, w: 1, h: 1 }) / Math.max(1e-9, area(a)); if (still && part > 0.05 && part < (a.kind === 'fill' ? 0.6 : 0.93)) add('cut off', `flag ${a.name}`, `the flag of ${a.name} is cut off by the edge of the picture`, a, a.kind === 'fill' ? 'note' : 'bad'); }
    M.forEach((a, i) => { for (const b of M.slice(i + 1)) if (over(a, b) > 0.45 * Math.min(area(a), area(b))) add('overlap', `${a.name}|${b.name}`, `the ${a.name} and the ${b.name} lie on each other`, join(a, b), 'note'); });
  }
  return gather(hits, step, Math.min(0.4, seconds));
}

/** texts that are gone before they can be read: 0.35 s + 0.25 s for every word, counted while the text stands there fully. Captions follow the voice and do not count.
 *  end = last second of the video; ambient(text) = small names of the map that nobody has to read */
export function readingProblems(frames, { step, level = 'note', skip = () => false, end = Infinity, ambient = () => false }) {
  const open = new Map(), runs = [], words = (s) => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length, key = (s) => s.replace(/\d+(?:[.,]\d+)*/g, '#');
  for (const f of frames) for (const x of textLines(f.texts.filter((q) => !q.caption))) {
    if (x.a < 0.75 || !words(x.text) || x.x + x.w < 0.02 || x.x > 0.98 || x.y > 0.98 || x.y + x.h < 0.02) continue; const k = key(x.text), o = open.get(k);
    if (o && f.t - o.until <= step * 1.6) { o.until = f.t; o.text = x.text; o.size = Math.max(o.size, x.size); } else { const r = { text: x.text, t: f.t, until: f.t, size: x.size, box: x }; open.set(k, r); runs.push(r); }
  }
  return runs.flatMap((r) => { const have = r.until - r.t + step, need = 0.35 + 0.25 * words(r.text); if (have >= need - step || r.until >= end - step || skip(r.t) || ambient(r.text)) return []; const fit = Math.max(0, Math.floor((have - 0.35) / 0.25)); return [{ kind: 'too short to read', t: r.t, until: r.until, text: `"${short(r.text)}" stands ${have.toFixed(1)} s, ${need.toFixed(1)} s are needed: ${fit ? `at most ${fit} word${fit > 1 ? 's' : ''}` : 'leave it out'}, or show it longer`, box: r.box, level }]; });
}

/** places somebody says that are nowhere to be seen: words [{ text, t }], frames as above, known(name) -> { name, main }, inSpec(name, t) */
export function unseenPlaces(words, frames, known, inSpec = () => false, hold = 4) {
  const out = [], done = new Set(), bare = (s) => s.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '').replace(/['’]s$/, ''), norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  for (let i = 0; i < words.length; i++) for (let n = Math.min(3, words.length - i); n > 0; n--) {
    const part = words.slice(i, i + n); if (!/^\p{Lu}/u.test(bare(part[0].text)) || !/^\p{Lu}/u.test(bare(part.at(-1).text)) || part.slice(0, -1).some((w) => /[.,!?;:]$/.test(w.text))) continue;
    const name = part.map((w) => bare(w.text)).join(' '), p = known(name), first = i === 0 || /[.!?]$/.test(words[i - 1].text); if (!p || (first && n === 1 && !p.main)) continue;
    const t = part[0].t, names = [name, p.name].map(norm); if (!done.has(names[1])) {
      const near = frames.filter((f) => f.t >= t - 2 && f.t <= t + hold), shown = near.some((f) => f.texts.some((x) => !x.caption && x.a > 0.3 && names.some((q) => norm(x.text).includes(q)))) || near.some((f) => names.some((q) => norm(textLines(f.texts.filter((x) => !x.caption)).map((x) => x.text).join(' ')).includes(q)));
      done.add(names[1]); if (!shown && !inSpec(names, t)) out.push({ kind: 'place not shown', t, until: t, text: `"${name}" is spoken, but its name is not on the picture`, level: 'note' });
    }
    i += n - 1; break;
  }
  return out;
}

/** small RGB frames of the whole video, one after the other: still pictures, nearly empty ones, flicker */
export class PictureMeter {
  constructor(w, h, fps, band = null) { Object.assign(this, { w, h, fps, band, n: 0, last: [], diff: [], fill: [], flick: [] }); this.GX = 6; this.GY = 10; }
  add(rgb) {
    const { w, h, GX, GY } = this, L = new Uint8Array(w * h), cell = new Float32Array(GX * GY), cn = new Float32Array(GX * GY); for (let i = 0, j = 0; i < L.length; i++, j += 3) L[i] = (rgb[j] * 77 + rgb[j + 1] * 150 + rgb[j + 2] * 29) >> 8;
    const prev = this.last.at(-1), skipY = (y) => this.band && y / h > this.band[0] && y / h < this.band[1]; let d = 0, n = 0, edge = 0, sum = 0, sq = 0;
    for (let y = 0; y < h; y++) { const s = skipY(y); for (let x = 0; x < w; x++) { const i = y * w + x, c = Math.floor((y / h) * GY) * GX + Math.floor((x / w) * GX); cell[c] += L[i]; cn[c]++; if (s) continue; n++; sum += L[i]; sq += L[i] * L[i]; if (prev) d += Math.abs(L[i] - prev.L[i]); if (x && Math.abs(L[i] - L[i - 1]) > 9) edge++; } }
    for (let i = 0; i < cell.length; i++) cell[i] /= cn[i] || 1; const mean = sum / n;
    this.diff.push(prev ? d / n : 9); this.fill.push({ edge: edge / n, sd: Math.sqrt(Math.max(0, sq / n - mean * mean)) });
    const a = this.last.at(-2); if (a) { let k = 0; for (let i = 0; i < cell.length; i++) if (Math.abs(prev.cell[i] - a.cell[i]) > 12 && Math.abs(prev.cell[i] - cell[i]) > 12 && Math.abs(cell[i] - a.cell[i]) < 5 && (prev.cell[i] - a.cell[i]) * (prev.cell[i] - cell[i]) > 0) k++; this.flick.push(k / cell.length); } else this.flick.push(0);   // about the frame before this one
    this.last.push({ L, cell }); if (this.last.length > 2) this.last.shift(); this.n++;
  }
  /** sceneAt(t) -> { moving: true for maps, 3D and clips, where a still camera is a mistake } */
  problems(sceneAt = () => ({ moving: true })) {
    const { fps } = this, out = [], runs = (test, least, make) => { let from = -1; for (let i = 0; i <= this.n; i++) { const on = i < this.n && test(i); if (on && from < 0) from = i; if (!on && from >= 0) { if ((i - from) / fps >= least) out.push(make(from / fps, (i - 1) / fps)); from = -1; } } };
    const same = (i) => { const a = sceneAt(i / fps), b = sceneAt((i - 1) / fps); return a?.id === b?.id; };
    runs((i) => i > 0 && this.diff[i] < 0.05 && same(i) && sceneAt(i / fps)?.moving, 1, (t, until) => ({ kind: 'frozen', t, until, text: `nothing moves for ${(until - t).toFixed(1)} s`, level: 'bad' }));
    runs((i) => i > 0 && this.diff[i] < 0.05 && same(i) && !sceneAt(i / fps)?.moving, 2.5, (t, until) => ({ kind: 'frozen', t, until, text: `nothing moves for ${(until - t).toFixed(1)} s`, level: 'note' }));
    runs((i) => this.fill[i].edge < 0.006 && this.fill[i].sd < 14, 0.7, (t, until) => ({ kind: 'nearly empty', t, until, text: `almost nothing to see for ${(until - t).toFixed(1)} s`, level: 'bad' }));
    const fl = this.flick.flatMap((k, i) => (k > 0.12 ? [{ key: 'f', kind: 'flicker', t: (i - 1) / fps, text: 'the picture jumps for one frame', level: 'bad' }] : [])); out.push(...gather(fl, 0.5, 0));
    return out;
  }
}

/** how sharp a grey picture is: 0 = blurred blob, about 1 = full detail. Flat areas and `skip` boxes (text, models) do not count. null = nothing to measure */
export function sharpness(g, w, h, skip = [], B = 24) {
  const v = [];
  for (let by = 0; by + B <= h; by += B) for (let bx = 0; bx + B <= w; bx += B) {
    const box = { x: bx / w, y: by / h, w: B / w, h: B / h }; if (skip.some((s) => over(s, box) > 0)) continue; let s1 = 0, s4 = 0, sum = 0, sq = 0;
    for (let y = by; y < by + B - 4; y++) for (let x = bx; x < bx + B - 4; x++) { const i = y * w + x, a = g[i]; s1 += Math.abs(a - g[i + 1]) + Math.abs(a - g[i + w]); s4 += Math.abs(a - g[i + 4]) + Math.abs(a - g[i + 4 * w]); sum += a; sq += a * a; }
    const n = (B - 4) ** 2, m = sum / n; if (Math.sqrt(Math.max(0, sq / n - m * m)) < 5) continue; v.push(s1 / Math.max(1, s4));
  }
  if (v.length < 8) return null; v.sort((a, b) => a - b); return v[Math.floor(v.length * 0.6)];   // blurred = the steps grow evenly with the distance (about 0.27)
}
