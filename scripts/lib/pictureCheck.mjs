// Checks on the finished pictures shared by inspect.mjs and qa.mjs: repeated frames, flat patches, things cut off or on each other.
import { spawnSync } from 'node:child_process';
import { placementProblems } from './look.mjs';
import { readFrames } from './videoAnalysis.mjs';

const CX = 8, CY = 12;
/** how much every cell of the picture changed from frame to frame, reduced to the one cell that 80 % of the cells stay below: captions alone do not count */
export class RepeatMeter {
  constructor(w, h) { this.w = w; this.h = h; this.last = null; this.d = []; }
  add(rgb) {
    const { w, h } = this, g = new Uint8Array(w * h); for (let i = 0, j = 0; i < g.length; i++, j += 3) g[i] = (rgb[j] * 77 + rgb[j + 1] * 150 + rgb[j + 2] * 29) >> 8;
    if (this.last) { const s = new Float32Array(CX * CY), n = new Float32Array(CX * CY); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = Math.floor((y / h) * CY) * CX + Math.floor((x / w) * CX), i = y * w + x; s[c] += Math.abs(g[i] - this.last[i]); n[c]++; } const v = [...s].map((a, i) => a / n[i]).sort((a, b) => a - b); this.d.push(v[Math.floor(v.length * 0.8)]); } else this.d.push(NaN);
    this.last = g;
  }
}
/** d[n] = change into frame n. Frames that show the one before again while the picture around them moves. */
export function repeatedFrames(d, fps) {
  const R = Math.max(4, Math.round(fps * 0.25)), rep = [], moving = [];
  for (let n = 1; n < d.length; n++) { const top = Math.min(...[d.slice(Math.max(1, n - R), n), d.slice(n + 1, n + R + 1)].map((x) => x.filter(Number.isFinite).sort((a, b) => a - b)).filter((x) => x.length > 2).map((x) => x[Math.floor(x.length * 0.75)]));   // moving before AND after: a calm end of a scene next to a fast cut is no stutter
    if (!(top > 0.35 && top < Infinity)) continue; moving.push(n); if (d[n] < 0.15 * top) rep.push(n); }
  // one still moment (the end of a move) is no stutter: at least 3 repeats in a second, with moving frames between them
  const bad = rep.filter((n) => { const near = rep.filter((m) => Math.abs(m - n) <= fps / 2); return near.length >= 3 && near.filter((m) => rep.includes(m + 1)).length <= near.length * 0.7; }), spans = [];
  for (const n of bad) { const s = spans.at(-1); if (s && n - s[1] <= fps / 2) { s[1] = n; s[2]++; } else spans.push([n, n, 1]); }
  return { moving: moving.length, repeated: bad.length, spans: spans.map(([a, b, c]) => ({ from: +(a / fps).toFixed(2), to: +(b / fps).toFixed(2), repeated: c, of: b - a + 1 })) };
}
export async function stutter(video) {
  const p = JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=avg_frame_rate,width,height', '-of', 'json', video], { encoding: 'utf8' }).stdout).streams[0], [a, b] = p.avg_frame_rate.split('/').map(Number), fps = a / (b || 1), w = p.width > p.height ? 160 : 96, h = Math.round((w * p.height) / p.width / 2) * 2, m = new RepeatMeter(w, h);
  await readFrames(video, { fps: p.avg_frame_rate, width: w, height: h }, (f) => m.add(f)); const r = repeatedFrames(m.d, fps); r.fps = fps;
  r.errors = r.spans.filter((s) => s.repeated >= 3 && s.repeated / s.of >= 0.12).map((s) => `the picture stutters at ${s.from.toFixed(1)}-${s.to.toFixed(1)} s: ${s.repeated} of ${s.of} frames show the one before again${Math.abs(s.repeated / s.of - 0.2) < 0.03 && Math.abs(fps - 30) < 0.1 ? ' (a clip with 24 frames a second in a video with 30?)' : ''}`);
  return r;
}

/** gray picture w x h: number of cells without any detail next to detailed ones (0 = fine). Black space around a globe does not count. */
export function flatCells(g, w, h) {
  const flat = [], N = 8, cw = w / N, ch = h / N; let rich = 0;
  for (let cy = 0; cy < N; cy++) for (let cx = 0; cx < N; cx++) {
    let sm = 0, sq = 0, n = 0; for (let y = Math.floor(cy * ch); y < Math.floor((cy + 1) * ch); y++) for (let x = Math.floor(cx * cw); x < Math.floor((cx + 1) * cw); x++) { const p = g[y * w + x]; sm += p; sq += p * p; n++; }
    const m = sm / n, v = sq / n - m * m; if (v < 1.2) flat.push({ cx, cy, m }); else if (v > 40) rich++;
  }
  // seen from space: dark and empty in the corners. Every dark empty cell joined to a corner is sky, not a missing tile
  const dark = new Map(flat.filter((c) => c.m < 40).map((c) => [`${c.cx},${c.cy}`, c])), corners = [[0, 0], [N - 1, 0], [0, N - 1], [N - 1, N - 1]].filter(([x, y]) => dark.has(`${x},${y}`));
  if (corners.length >= 3) { const todo = [...corners]; while (todo.length) { const [x, y] = todo.pop(), k = `${x},${y}`; if (!dark.has(k)) continue; dark.get(k).sky = true; dark.delete(k); todo.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]); } }
  const left = flat.filter((c) => !c.sky).length; return left >= 6 && rich >= 12 ? left : 0;
}

/** flags or names on each other or cut off by the frame edge, straight from the renderer (twice a second, small pictures) */
export async function placesOnPicture(job) {
  const { openJob } = await import('./renderer.mjs'), J = await openJob(job, { scale: 0.25 }), dur = job.project.duration, step = dur > 180 ? 1 : 0.5, frames = [], portrait = J.info.height > J.info.width;
  try { const times = Array.from({ length: Math.floor((dur - 0.02) / step) + 1 }, (_, k) => +(k * step).toFixed(3)); for (let k = 0; k < times.length; k += 20) frames.push(...(await J.page.evaluate((t) => window.venoxal.look(t), times.slice(k, k + 20)))); } finally { await J.close(); }
  const vc = job.project.tracks.filter((t) => t.type === 'video').flatMap((t) => t.clips).sort((a, b) => a.startTime - b.startTime), skip = (t) => vc.some((c, n) => n && t > c.startTime - 0.12 && t < c.startTime + (c.trans && c.trans.type !== 'none' ? c.trans.dur ?? 0.6 : 0) + 0.12);
  return placementProblems(frames, { step, portrait, skip }).map((p) => ({ level: p.level, text: `${p.kind} at ${p.t.toFixed(1)}s: ${p.text}` }));
}
export const isDrawn = (job) => Object.values(job.assets ?? {}).some((a) => String(a.kind).startsWith('procedural'));
