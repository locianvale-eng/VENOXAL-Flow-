/**
 * Clip-level effects for imported video / images (and any visual clip):
 *  - cam:   keyframed zoom / pan / rotate (Ken Burns) with ease curves incl. "kick"
 *  - remap: piecewise-linear source-time map = speed ramps, freeze frames, reverse (all deterministic)
 */
import type { TimelineClip } from '../types/studio';

export type Ease = 'linear' | 'in' | 'out' | 'inOut' | 'kick';
export interface CamKey { t: number; zoom?: number; x?: number; y?: number; rot?: number; ease?: Ease }
export interface RemapPoint { t: number; src: number }
export interface ClipFxFields { cam?: CamKey[]; remap?: RemapPoint[] }

export function easeFn(e: Ease | undefined, p: number): number {
  const x = Math.max(0, Math.min(1, p));
  switch (e) {
    case 'in': return x * x * x;
    case 'out': return 1 - (1 - x) ** 3;
    case 'inOut': return x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2;
    case 'kick': return 1 - (1 - x) ** 5;        // fast start, long settle
    default: return x;
  }
}

/** camera transform at clip-relative time: zoom (1 = fit), x/y in % of the frame, rot in degrees. The ease of the key being approached shapes the segment. */
export function evalCam(keys: CamKey[] | undefined, rel: number): { zoom: number; x: number; y: number; rot: number } {
  if (!keys?.length) return { zoom: 1, x: 0, y: 0, rot: 0 };
  const ks = [...keys].sort((a, b) => a.t - b.t);
  const val = (k: CamKey) => ({ zoom: k.zoom ?? 1, x: k.x ?? 0, y: k.y ?? 0, rot: k.rot ?? 0 });
  if (rel <= ks[0].t) return val(ks[0]);
  for (let i = 1; i < ks.length; i++) {
    if (rel <= ks[i].t) {
      const a = val(ks[i - 1]), b = val(ks[i]), p = easeFn(ks[i].ease, (rel - ks[i - 1].t) / Math.max(1e-6, ks[i].t - ks[i - 1].t));
      // zoom interpolates in log space so a push-in feels constant-speed
      return { zoom: Math.exp(Math.log(a.zoom) + (Math.log(b.zoom) - Math.log(a.zoom)) * p), x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p, rot: a.rot + (b.rot - a.rot) * p };
    }
  }
  return val(ks[ks.length - 1]);
}

/** source time (seconds into the media) for a clip at clip-relative time `rel` */
export function remapTime(points: RemapPoint[], rel: number): number {
  const ps = [...points].sort((a, b) => a.t - b.t);
  if (rel <= ps[0].t) return ps[0].src;
  for (let i = 1; i < ps.length; i++) {
    if (rel <= ps[i].t) { const a = ps[i - 1], b = ps[i], p = (rel - a.t) / Math.max(1e-9, b.t - a.t); return a.src + (b.src - a.src) * p; }
  }
  return ps[ps.length - 1].src;
}

/** build a remap from speed keys [{t, speed}] (clip-relative seconds, linear between keys) by integrating speed */
export function remapFromSpeed(speedKeys: { t: number; speed: number }[], duration: number, offset = 0, step = 1 / 60): RemapPoint[] {
  const ks = [...speedKeys].sort((a, b) => a.t - b.t), sp = (t: number) => {
    if (t <= ks[0].t) return ks[0].speed; if (t >= ks.at(-1)!.t) return ks.at(-1)!.speed;
    for (let i = 1; i < ks.length; i++) if (t <= ks[i].t) { const a = ks[i - 1], b = ks[i], p = (t - a.t) / (b.t - a.t); return a.speed + (b.speed - a.speed) * p; }
    return 1;
  };
  const out: RemapPoint[] = [{ t: 0, src: offset }]; let src = offset;
  for (let t = step; t < duration + step; t += step) { src += sp(t - step / 2) * step; out.push({ t: Math.min(t, duration), src }); }
  return out;
}

export function clipSourceTime(clip: TimelineClip & ClipFxFields, rel: number, fallback: (clip: TimelineClip) => number): number {
  return clip.remap?.length ? remapTime(clip.remap, rel) : fallback(clip);
}

/** screen-space motion (px) of the camera between two times — drives motion-blur sub-frame count */
export function camMotionPx(clip: ClipFxFields, rel: number, dt: number, w: number, h: number): number {
  if (!clip.cam?.length) return 0;
  const a = evalCam(clip.cam, rel), b = evalCam(clip.cam, rel + dt);
  const dz = Math.abs(Math.log(b.zoom / a.zoom)) * Math.max(w, h) * 0.5, dp = Math.hypot((b.x - a.x) * w / 100, (b.y - a.y) * h / 100), dr = Math.abs(b.rot - a.rot) * Math.PI / 180 * Math.max(w, h) * 0.5;
  return dz + dp + dr;
}
