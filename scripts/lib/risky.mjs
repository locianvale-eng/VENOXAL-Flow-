// Picks the frames of a finished video that are most likely to be wrong: fast moves, cuts, the first frame of each label, labels near the edge.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { FrameMeter, findCuts, readFrames } from './videoAnalysis.mjs';

const GX = 6, GY = 10;
/** per frame: how much the whole picture changes (typical cell) and how much the one cell that changes most */
class ChangeMeter {
  constructor(w, h) { Object.assign(this, { w, h, all: [], one: [], last: null }); }
  add(rgb) {
    const { w, h } = this, g = new Uint8Array(w * h); for (let i = 0, j = 0; i < g.length; i++, j += 3) g[i] = (rgb[j] * 77 + rgb[j + 1] * 150 + rgb[j + 2] * 29) >> 8;
    if (this.last) { const s = new Float32Array(GX * GY), n = new Float32Array(GX * GY); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = Math.floor((y / h) * GY) * GX + Math.floor((x / w) * GX), i = y * w + x; s[c] += Math.abs(g[i] - this.last[i]); n[c]++; } const v = [...s].map((a, i) => a / n[i]).sort((a, b) => a - b); this.all.push(v[v.length >> 1]); this.one.push(v.at(-1)); } else { this.all.push(0); this.one.push(0); }
    this.last = g;
  }
}
/** highest values first, at least `gap` frames apart */
export function peaks(v, gap, least, max) { const out = []; for (const i of v.map((x, i) => [x, i]).filter(([x]) => x > least).sort((a, b) => b[0] - a[0]).map(([, i]) => i)) { if (out.length >= max) break; if (out.every((j) => Math.abs(i - j) >= gap)) out.push(i); } return out; }

/** `frames` = what look() saw (texts with boxes), or [] when there is no job: then sudden small changes stand for new labels */
export function riskyMoments({ cuts, all, one, fps, duration, frames = [], max = 30 }) {
  const out = [], add = (t, why, weight, box) => { t = Math.min(duration - 1 / fps, Math.max(0, t)); if (!out.some((o) => Math.abs(o.t - t) < 0.4 / fps && o.why === why)) out.push({ t: +t.toFixed(3), why, weight, ...(box ? { box } : {}) }); };
  add(0, 'first frame', 6); add(duration - 1 / fps, 'last frame', 6);
  const near = (i) => cuts.some((c) => Math.abs(c * fps - i) < 3), calm = all.map((x, i) => (near(i) ? 0 : x)), typical = [...calm].sort((a, b) => a - b)[Math.floor(calm.length * 0.6)] ?? 0;
  for (const i of peaks(calm, Math.round(fps * 0.6), Math.max(2.5, typical * 1.6), 10)) add(i / fps, 'fast move', 5 + Math.min(3, calm[i] / 12));
  for (const c of cuts) { add(c - 1 / fps, 'before cut', 3); add(c, 'after cut', 4.5); }
  if (frames.length) {
    const seen = new Map();
    for (const f of frames) for (const x of f.texts ?? []) { if (x.caption || !x.text?.trim()) continue; const k = x.text.trim(), o = { x: x.x, y: x.y, w: x.w, h: x.h }; if (!seen.has(k)) { seen.set(k, { at: f.t }); if (f.t > 0.05) add(f.t, 'new label', 4, o); } const s = seen.get(k), edge = Math.min(x.x, x.y, 1 - x.x - x.w, 1 - x.y - x.h); if (edge < 0.04 && !(s.edge <= edge)) { s.edge = edge; s.edgeAt = f.t; s.box = o; } }
    for (const s of seen.values()) if (s.edge !== undefined) add(s.edgeAt, 'label near edge', 5.5 - s.edge * 20, s.box);
  } else { const sudden = one.map((x, i) => (near(i) || all[i] > 3 ? 0 : x)); for (const i of peaks(sudden, Math.round(fps * 0.5), 12, 10)) add(i / fps, 'something new', 4); }
  // too many: the heaviest, but never two of the same kind right beside each other
  const keep = []; for (const m of out.sort((a, b) => b.weight - a.weight)) { if (keep.length >= max) break; if (keep.some((k) => k.why === m.why && Math.abs(k.t - m.t) < 0.25)) continue; keep.push(m); }
  return keep.sort((a, b) => a.t - b.t);
}

/** the job beside the video, if there is one (make.mjs writes out/job.json) */
export const jobBeside = (video) => [video.replace(/\.\w+$/, '.job.json'), video.replace(/\.\w+$/, '.j.json'), path.join(path.dirname(video), 'job.json')].find((f) => fs.existsSync(f));

export async function risky(video, { job, out, max = 30 } = {}) {
  const v = JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,avg_frame_rate,duration:format=duration', '-of', 'json', video], { encoding: 'utf8' }).stdout), s = v.streams?.[0]; if (!s) throw new Error(`${video} has no pictures.`);
  const [a, b] = s.avg_frame_rate.split('/').map(Number), fps = a / (b || 1) || 30, duration = Number(s.duration ?? v.format.duration), w = 96, h = Math.max(2, Math.round((w * s.height) / s.width / 2) * 2), fm = new FrameMeter(w, h, fps), cm = new ChangeMeter(w, h);
  await readFrames(video, { fps: s.avg_frame_rate, width: w, height: h }, (f) => { fm.add(f); cm.add(f); });
  let frames = [];
  if (job && Math.abs(job.project.duration - duration) < 1) { const { openJob } = await import('./renderer.mjs'), J = await openJob(job, { scale: 0.25 }), step = duration > 180 ? 0.4 : 0.1; try { const times = Array.from({ length: Math.floor((duration - 0.02) / step) + 1 }, (_, k) => +(k * step).toFixed(3)); for (let k = 0; k < times.length; k += 20) frames.push(...(await J.page.evaluate((t) => window.venoxal.look(t), times.slice(k, k + 20)))); } finally { await J.close(); } }
  const list = riskyMoments({ cuts: findCuts(fm.diff, fm.hist, fps, { mix: fm.mix }), all: cm.all, one: cm.one, fps, duration, frames, max });
  if (out) contactSheet(video, list, out, s.width, s.height);
  return list;
}
const clock = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;
export function contactSheet(video, list, out, w, h) {
  const tall = h > w, W = tall ? 270 : 480, H = Math.round((W * h) / w / 2) * 2, cols = Math.min(tall ? 8 : 5, list.length), dir = fs.mkdtempSync(path.join(path.dirname(path.resolve(out)), '.risky-')), files = [];
  try {
    list.forEach((m, n) => { const f = path.join(dir, `${n}.png`), b = m.box, box = b ? `,drawbox=x=${Math.max(0, Math.round(b.x * W) - 4)}:y=${Math.max(0, Math.round(b.y * H) - 4)}:w=${Math.round(b.w * W) + 8}:h=${Math.round(b.h * H) + 8}:color=red:t=2` : ''; spawnSync('ffmpeg', ['-y', '-v', 'error', '-ss', Math.max(0, m.t - 0.002).toFixed(3), '-i', video, '-frames:v', '1', '-vf', `scale=${W}:${H}${box},pad=${W + 6}:${H + 30}:3:27:black,drawtext=text='${n + 1}  ${clock(m.t).replace(':', '\\:')}  ${m.why}':x=5:y=6:fontsize=16:fontcolor=white`, f]); if (fs.existsSync(f)) files.push(f); });
    const lay = files.map((_, n) => `${(n % cols) * (W + 6)}_${Math.floor(n / cols) * (H + 30)}`).join('|');
    if (files.length === 1) fs.copyFileSync(files[0], out); else if (files.length) spawnSync('ffmpeg', ['-y', '-v', 'error', ...files.flatMap((f) => ['-i', f]), '-filter_complex', `xstack=inputs=${files.length}:layout=${lay}:fill=black`, '-frames:v', '1', '-q:v', '3', out]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
