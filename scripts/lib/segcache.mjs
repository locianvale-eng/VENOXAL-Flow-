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

const fileSig = (f) => { try { const s = fs.statSync(f); return `${f}:${s.size}:${Math.round(s.mtimeMs)}`; } catch { return f; } };
function builtSig() {
  const d = path.join(root, 'dist/assets');
  try { return fs.readdirSync(d).sort().join(','); } catch { return ''; }
}

/** hash of everything that can influence frames in [a,b): clips overlapping the range, their assets, project-level settings, renderer build */
export function segmentHash(job, a, b, extra = {}) {
  const p = job.project, { tracks, duration: _d, segments: _s, ...globals } = p;
  const eps = 1e-6, clipsSig = [], used = new Set();
  for (const t of tracks) {
    const { clips, ...meta } = t;
    const hit = clips.filter((c) => c.startTime < b - eps && c.startTime + c.duration > a + eps);
    if (t.type === 'camera') clipsSig.push([meta, t.cameraNodes]);
    else if (hit.length) clipsSig.push([meta, hit]);
    for (const c of hit) if (c.assetId) used.add(c.assetId);
  }
  const assets = [...used].sort().map((id) => {
    const as = job.assets?.[id] ?? {}; const files = [as.src, ...(as.spec?.sprites ?? []).map((s) => s.src ?? s.file), ...(as.spec?.inserts ?? []).map((s) => s.src), ...(as.spec?.models ?? []).map((s) => s.file), ...(as.kind === 'procedural-scene' ? [...JSON.stringify(as.spec ?? {}).matchAll(/"image":"([^"]+)"/g)].map((m) => m[1]).filter((f) => fs.existsSync(f)) : [])].filter((f) => f && !/^https?:/.test(f)).map(fileSig);
    return [id, as, files];
  });
  return sha(stable({ globals, clipsSig, assets, build: builtSig(), extra }));
}
