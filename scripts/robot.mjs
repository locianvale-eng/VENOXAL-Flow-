#!/usr/bin/env node
// Which scenes will look like a robot made them? Said before the render, in seconds, so nothing has to be rendered twice:
//   node scripts/robot.mjs job.json [--json]        (story.json works too: the job is made first)
// make.mjs runs it by itself after the story step. "robotCheck": false in the story switches it off.
import './lib/brief.mjs';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tsImport } from 'tsx/esm/api';
import { placeProblems } from './lib/placeCheck.mjs';
import { spokenWords } from './lib/spoken.mjs';
import { answers, arrivals, judge, report } from './lib/robot.mjs';

const root = path.resolve(import.meta.dirname, '..');
/** every scene of the main track with its camera (rows: zoom and pixels per second, 30 times a second) and what comes into it; also used by empty.mjs */
export async function sceneRows(job) {
  const { planMap, readMapsWith, cameraAtKeys } = await tsImport('../src/engine/robotPlan.ts', import.meta.url);
  readMapsWith(async (rel) => JSON.parse(fs.readFileSync(path.join(root, 'public/maps', rel), 'utf8')));
  const shape = job.project?.exportSettings?.aspectRatio, W = shape === '16:9' ? 1920 : 1080, H = shape === '16:9' || shape === '1:1' ? 1080 : 1920, step = 1 / 30, clips = job.project.tracks.flatMap((t) => (t.id === 'track_video_main' ? t.clips : [])), out = []; let last = null;
  for (const [i, c] of clips.entries()) {
    const spec = job.assets?.[c.assetId]?.spec, about = job.scenes?.[i] ?? {}, s = { n: about.n ?? i + 1, use: about.use ?? about.type ?? 'scene', start: c.startTime, dur: c.duration }; let cam = null;
    if (spec?.scene === 'map') { s.joined = !!(spec.after || spec.from); const p = await planMap(spec, W, H, c.duration, spec.after && last ? { cam: last } : null); cam = p.cam; Object.assign(s, { spec, view: p.view, W, H }); s.arrivals = arrivals(spec); s.styles = (spec.styles ?? []).map((x) => x.t); s.extra = [...answers(spec), ...(spec.values ? [spec.values.t ?? 0.4] : []), ...(spec.ride ? [spec.ride.t ?? 0.8, (spec.ride.t ?? 0.8) + (spec.ride.dur ?? c.duration * 0.6)] : []), ...(spec.routes ?? []).flatMap((r) => [(r.t ?? 0.6) + (r.dur ?? 2.6)])]; }
    else if (spec?.camera?.length && Array.isArray(spec.camera[0]?.center) && spec.basemap) { s.joined = !!spec.after; cam = (t) => cameraAtKeys(spec.camera, t); s.arrivals = []; s.quiet = false; }
    if (cam) { s.rows = []; let a = cam(0); for (let t = step; t <= c.duration + 1e-6; t += step) { const b = cam(t), z = Math.min(a.zoom, b.zoom), k = (256 * 2 ** z) / 360, dx = (((b.lon - a.lon + 540) % 360) - 180) * k, dy = ((b.lat - a.lat) * k) / Math.max(0.05, Math.cos((a.lat * Math.PI) / 180)); s.rows.push({ t: +t.toFixed(3), zoom: b.zoom, px: (Math.hypot(dx, dy) + Math.abs(b.zoom - a.zoom) * 270 + (Math.abs(b.bearing - a.bearing) + Math.abs(b.pitch - a.pitch)) * 6) / step }); a = b; } last = cam(c.duration); } else last = null;
    out.push(s);
  }
  return out;
}
/** a spoken name -> its place with outline, or null; small towns that are also ordinary words do not count */
async function placeFinder() {
  const { resolvePlace, framePoints } = await tsImport('../src/engine/robotPlan.ts', import.meta.url), memo = new Map();
  return (n) => { if (!memo.has(n)) { let r = null; if (n.length > 3 || n === n.toUpperCase()) try { const o = resolvePlace(n, 'point'), q = ['city', 'point', 'state'].includes(o.kind) ? o : resolvePlace(n, 'area'), area = q.kind !== 'city' && q.kind !== 'state' && q.kind !== 'point' && (!!q.feature || !!q.span); if (q.kind !== 'city' || (q.pop ?? 0) >= 300000) { const points = area ? framePoints(q) : [q.lonLat]; r = { name: q.name, lonLat: q.lonLat, area, points }; } } catch { /* no place */ } memo.set(n, r); } return memo.get(n); };
}
export async function robotCheck(job) {
  const scenes = await sceneRows(job);
  for (const p of placeProblems(scenes, spokenWords(job), await placeFinder())) (scenes.find((s) => s.n === p.n).places ??= []).push({ t: +p.t.toFixed(1), says: p.says, fix: p.fix });
  return judge(scenes);
}
if (process.argv[1]?.endsWith('robot.mjs')) {
  let file = process.argv.slice(2).find((a) => !a.startsWith('--')); if (!file) { console.error('usage: node scripts/robot.mjs job.json|story.json [--json]'); process.exit(2); }
  let job = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!job.project) { const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'robot-')), 'job.json'), r = spawnSync(process.execPath, [path.join(root, 'scripts/story.mjs'), path.resolve(file), f, '--draft'], { encoding: 'utf8', cwd: root }); if (r.status !== 0) { console.error(r.stderr || r.stdout); process.exit(1); } job = JSON.parse(fs.readFileSync(f, 'utf8')); }
  const r = await robotCheck(job); console.log(process.argv.includes('--json') ? JSON.stringify(r) : report(r));
}
