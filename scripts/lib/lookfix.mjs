// Captions that lie on a text, a model or a spoken place are moved before the render (scripts/fixlook.mjs), so that nobody has to
// look, change the story and render again. Input: what is where (window.venoxal.look). All boxes are fractions of the frame.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { placementProblems, textLines } from './look.mjs';
import { SAFE_Y, SHORTS_ZONES } from './safezone.mjs';

const over = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const area = (b) => Math.max(1e-9, b.w * b.h), inner = (b, k) => ({ x: b.x + b.w * k, y: b.y + b.h * k, w: b.w * (1 - 2 * k), h: b.h * (1 - 2 * k) });
/** furthest a caption is moved (fraction of the height), and the steps tried on the way */
const FAR = 0.16, STEP = 0.005;

export const isCaption = (c) => !!c.textStyle?.words?.length;
export const captionClips = (job) => job.project.tracks.filter((t) => t.type === 'text' && t.visible !== false).flatMap((t) => t.clips).filter(isCaption);
const sceneClips = (job) => job.project.tracks.filter((t) => t.type === 'video').flatMap((t) => t.clips).sort((a, b) => a.startTime - b.startTime);
/** a transition is running: things lie on each other on purpose */
export const inTransition = (job) => { const v = sceneClips(job); return (t) => v.some((c, n) => n && t > c.startTime - 0.12 && t < c.startTime + (c.trans && c.trans.type !== 'none' ? c.trans.dur ?? 0.6 : 0) + 0.12); };
/** seconds between two looks */
export const lookStep = (dur) => (dur > 180 ? 0.4 : 0.2);
export const lookTimes = (dur, step = lookStep(dur)) => Array.from({ length: Math.floor((dur - 0.02) / step) + 1 }, (_, k) => +(k * step).toFixed(3));

/** changes when anything in the pictures changes (sound does not count): then the notes of an earlier look are of no use */
export function pictureKey(job, root) {
  let built = ''; try { built = fs.readdirSync(path.join(root, 'dist/assets')).sort().join(); } catch { /* not built yet */ }
  return crypto.createHash('sha1').update(JSON.stringify([job.project, job.assets ?? {}, built])).digest('hex').slice(0, 16);
}

/** how much a caption line is in the way when it is moved by dy: 0 = free */
function cost(line, dy, f, others, portrait) {
  const a = { ...line, y: line.y + dy }; let c = 0;
  if (a.y < SAFE_Y[0] || a.y + a.h > (portrait ? SAFE_Y[1] : 0.97)) c += 4;
  if (portrait) for (const z of SHORTS_ZONES) if (over(a, z) > 0.05 * area(a)) c += 2;
  const pad = { x: a.x, y: a.y - 0.006, w: a.w, h: a.h + 0.012 };   // a little air above and below
  for (const b of others) if (over(pad, b) > 0.02 * Math.min(area(a), area(b))) c += 1 + over(pad, b) / Math.min(area(a), area(b));
  for (const m of f.models) if (m.a > 0.5) { const core = inner(m, 0.18); if (over(a, core) > 0.12 * Math.min(area(a), area(core))) c += 1; }
  for (const q of f.flags ?? []) { if (q.a <= 0.5 || q.h >= 0.5 || (q.kind === 'area' && !q.said)) continue; const core = inner(q, 0.2); if (over(core, a) > 0.2 * area(core)) c += 1; }
  return c;
}

/** the move (fraction of the height, 0 = stays) that keeps the captions of these frames clear; the smallest one that is best */
export function bestShift(frames, { portrait = true } = {}) {
  const seen = frames.map((f) => { const L = textLines(f.texts); return { f, caps: L.filter((x) => x.caption && x.a >= 0.6), others: L.filter((x) => !x.caption && x.a >= 0.6) }; }).filter((x) => x.caps.length);
  const total = (dy) => seen.reduce((s, x) => s + x.caps.reduce((n, c) => n + cost(c, dy, x.f, x.others, portrait), 0), 0), now = total(0); let best = { dy: 0, c: now };
  for (let k = 1; k * STEP <= FAR + 1e-9; k++) for (const dy of [-k * STEP, k * STEP]) { const c = total(dy); if (c < best.c - 1e-6) best = { dy: +dy.toFixed(4), c }; }
  return best.c < now * 0.5 ? best.dy : 0;   // moved only when that really helps
}

const TOUCHES = new Set(['overlap', 'text on model', 'under captions', 'caption zone']);
/** the findings that a moved caption can solve: at that second a caption is on the picture and is one of the two */
export const captionProblems = (list, frames) => list.filter((p) => TOUCHES.has(p.kind) && p.level === 'bad' && (p.kind === 'under captions' || p.kind === 'caption zone' || textLines(frames.find((f) => f.t >= p.t - 1e-6)?.texts ?? []).some((l) => l.caption && p.text.includes(`"${l.text.length > 34 ? `${l.text.slice(0, 32)}...` : l.text}"`))));

/**
 * look(times) -> frames. Moves the captions of every scene that needs it (one height per scene, so they do not jump), looks at these
 * scenes again and takes back what did not help. Changes `job`. Returns the frames as they are now and what was done.
 */
export async function fixLook(job, look, { portrait = true } = {}) {
  const dur = job.project.duration, step = lookStep(dur), skip = inTransition(job), times = lookTimes(dur, step), frames = await look(times);
  const judge = (fr) => placementProblems(fr, { step, portrait, skip }), first = judge(frames), scenes = sceneClips(job), caps = captionClips(job), moved = [];
  // a caption belongs to the scene in which it starts
  const from = scenes.map((s, i) => (i ? s.startTime : -Infinity)), sceneOf = (t) => from.findLastIndex((x) => t >= x - 0.02);
  for (let i = 0; i < scenes.length; i++) {
    const mine = caps.filter((c) => sceneOf(c.startTime) === i); if (!mine.length) continue;
    const a = Math.min(...mine.map((c) => c.startTime)), b = Math.max(...mine.map((c) => c.startTime + c.duration)), at = times.flatMap((t, k) => (t >= a - 1e-6 && t < b ? [k] : [])), part = at.map((k) => frames[k]);
    const before = captionProblems(judge(part), part); if (!before.length) continue;
    const dy = bestShift(part.filter((f) => !skip(f.t)), { portrait }); if (!dy) continue;
    const old = mine.map((c) => c.textStyle.y); mine.forEach((c) => { c.textStyle.y = +((c.textStyle.y ?? 50) + dy * 100).toFixed(2); });
    const again = await look(at.map((k) => times[k]));
    if (judge(again).filter((p) => p.level === 'bad').length < judge(part).filter((p) => p.level === 'bad').length) { at.forEach((k, n) => { frames[k] = again[n]; }); moved.push({ scene: i + 1, from: +a.toFixed(2), to: +b.toFixed(2), dy, fixed: before.length }); }
    else { mine.forEach((c, n) => { c.textStyle.y = old[n]; }); }
  }
  const left = judge(frames).filter((p) => p.level === 'bad');
  return { frames, step, moved, found: first.filter((p) => p.level === 'bad').length, left };
}
