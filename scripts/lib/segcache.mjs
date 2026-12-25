// Scene cache: split a job into time segments (scene boundaries) and hash what each one depends on,
// so a re-render only rebuilds segments whose content changed.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { root } from './renderer.mjs';

const sha = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 16);
const stable = (v) => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x));

/** boundaries (seconds): project.segments if present (scene starts), else every `every` s */
export function segmentRanges(job, duration, every = 4) {
  let cuts = (job.project?.segments ?? []).filter((t) => t > 0.05 && t < duration - 0.05);
  if (!cuts.length) for (let t = every; t < duration - 0.5; t += every) cuts.push(+t.toFixed(3));
  cuts = [...new Set(cuts)].sort((a, b) => a - b);
  const pts = [0, ...cuts, duration], out = [];
  for (let i = 0; i < pts.length - 1; i++) out.push([pts[i], pts[i + 1]]);
  return out;
}

/** [fromFrame, toFrame] parts: the ranges in whole frames, long ones cut into pieces of about `maxSec` seconds that several browsers can share */
export function planParts(ranges, fps, total, maxSec = 5) {
  const out = [];
  ranges.forEach(([a, b], k) => {
    const from = Math.min(total, Math.round(a * fps)), to = k === ranges.length - 1 ? total : Math.min(total, Math.round(b * fps));
    const n = Math.max(1, Math.round((to - from) / (maxSec * fps)));
    for (let i = 0; i < n; i++) { const x = from + Math.round(((to - from) * i) / n), y = from + Math.round(((to - from) * (i + 1)) / n); if (y > x) out.push([x, y]); }
  });
  return out;
}

/** a short video has fewer parts than there are browsers to draw them: the longest parts are halved (never below `minSec` seconds) until every browser has one */
export function shareParts(parts, browsers, fps, minSec = 1) {
  const out = [...parts];
  while (out.length < browsers) { const n = Math.max(...out.map(([a, b]) => b - a)), i = out.findIndex(([a, b]) => b - a === n), [a, b] = out[i], m = a + Math.round(n / 2); if (n < 2 * minSec * fps) break; out.splice(i, 1, [a, m], [m, b]); }
  return out;
}

/** browsers to run at once: one per core, as long as each has about 1 GB (more for frames above 1080p) */
export const workerCount = (cores, freeBytes, pixels) => Math.max(1, Math.min(8, cores, Math.floor(freeBytes / ((0.7 + 0.3 * (pixels / 2073600)) * 1024 ** 3))));

const fileSig = (f) => { try { const s = fs.statSync(f); return `${f}:${s.size}:${Math.round(s.mtimeMs)}`; } catch { return f; } };
function builtSig() {
  const d = path.join(root, 'dist/assets');
  try { return fs.readdirSync(d).sort().join(','); } catch { return ''; }
}

/** hash of everything that can influence frames in [a,b): clips overlapping the range, their assets, project-level settings, renderer build */
export function segmentHash(job, a, b, extra = {}) {
  // what only the sound or the bookkeeping uses does not change a picture
  const p = job.project, { tracks, duration: _d, segments: _s, title: _t, updatedAt: _u, music: _m, sfxDensity: _x, plannedSilence: _q, ...globals } = p;
  if (globals.finish?.lut) globals.finish = { ...globals.finish, lut: fileSig(globals.finish.lut) };
  const eps = 1e-6, clipsSig = [], used = new Set();
  for (const t of tracks) {
    const { clips, ...meta } = t; if (t.type === 'audio') continue;
    const hit = clips.filter((c) => c.startTime < b - eps && c.startTime + c.duration > a + eps);
    if (t.type === 'camera') clipsSig.push([meta, t.cameraNodes]);
    else if (hit.length) clipsSig.push([meta, hit]);
    for (const c of hit) if (c.assetId) used.add(c.assetId);
  }
  const assets = [...used].sort().map((id) => {
    const as = job.assets?.[id] ?? {}; const files = [as.src, ...(as.spec?.sprites ?? []).map((s) => s.src ?? s.file), ...(as.spec?.inserts ?? []).map((s) => s.src), ...(as.spec?.models ?? []).map((s) => s.file), ...(as.kind === 'procedural-fx' ? (as.spec?.items ?? []).flatMap((s) => [s.src, s.files?.[0]]) : []), ...(as.kind === 'procedural-scene' ? [...JSON.stringify(as.spec ?? {}).matchAll(/"image":"([^"]+)"/g)].map((m) => m[1]).filter((f) => fs.existsSync(f)) : [])].filter((f) => f && !/^https?:/.test(f)).map(fileSig);
    return [id, as, files];
  });
  return sha(stable({ globals, clipsSig, assets, build: extra.anyBuild ? undefined : builtSig(), extra }));
}
/** the same job without its texts, and with nothing but its texts (render.mjs draws the two layers one after the other) */
export const withoutTexts = (job) => ({ ...job, project: { ...job.project, tracks: job.project.tracks.map((t) => (t.type === 'text' ? { ...t, clips: [] } : t)) } });
export const onlyTexts = (job) => ({ ...job, audio: [], assets: {}, project: { ...job.project, tracks: job.project.tracks.map((t) => (t.type === 'text' ? t : { ...t, clips: [] })) } });
