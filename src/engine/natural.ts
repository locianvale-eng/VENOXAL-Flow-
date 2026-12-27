/**
 * Natural motion, story or scene field "natural": true. Three rules measured on 88 map Shorts (docs/tools-geo.md):
 *  1. a camera move takes as long as its size asks for: 0.5 s + 0.35 s for every doubling of the zoom,
 *  2. never faster than 4.2 doublings a second,
 *  3. things that belong together come 90 to 220 ms apart, unevenly, and never the same entrance three times in a row.
 * Pure functions, no browser code. Without the field nothing changes, so old story files give the same picture.
 */
import { isCurve } from './curves';
import { rnd, type CamKey } from './mapCamera';
import type { KickWindow } from './kick';

/** highest speed of the camera: doublings of the zoom per second */
export const TOP_SPEED = 4.2;
/** how much faster than its average speed a kick is at its peak */
export const PEAK = 1.86;
type Look = Pick<CamKey, 'center' | 'zoom' | 'pitch' | 'bearing'>;

/** how much of the rise between far places is still needed: a move that changes the height a lot has the overview by itself, and a rise on top would only make it late */
export const riseLeft = (dz: number): number => { const x = Math.max(0, Math.min(1, (Math.abs(dz) - 2) / 3)); return 1 - x * x * (3 - 2 * x); };
/** size of a camera move in doublings: the zoom, the rise between far places, and a part for the way and the turn */
export function moveSize(a: Look, b: Look): { size: number; zoom: number } {
  const za = a.zoom ?? 3, zb = b.zoom ?? 3, dLon = Math.abs(((b.center[0] - a.center[0] + 540) % 360 + 360) % 360 - 180), far = Math.hypot(dLon, b.center[1] - a.center[1]), px = (far * 256 * 2 ** Math.min(za, zb)) / 360, dz = Math.abs(zb - za), rise = riseLeft(dz) * Math.min(2.2, Math.log2(Math.max(1, px / 900))), turn = Math.abs((((b.bearing ?? 0) - (a.bearing ?? 0) + 540) % 360) - 180) / 60 + Math.abs((b.pitch ?? 0) - (a.pitch ?? 0)) / 60;
  return { size: dz + 2 * rise + Math.min(1.5, px / 1500) + 0.5 * turn, zoom: dz + Math.PI * 0.9 * rise };
}
/** seconds a move of this size takes */
export const zoomSeconds = (size: number, zoom = size): number => Math.max(0.5 + 0.35 * size, (zoom * PEAK) / TOP_SPEED);
export const secondsFor = (a: Look, b: Look): number => { const m = moveSize(a, b); return zoomSeconds(m.size, m.zoom); };

/** gives the camera keys of a scene without the kick rhythm their natural length: same arrival when there is room, else a later one */
export function naturalKeys<T extends CamKey>(keys: T[], end: number): T[] {
  const out = keys.map((k) => ({ ...k }));
  for (let i = 1; i < out.length; i++) {
    const a = out[i - 1], b = out[i]; if (b.through || b.ease === 'linear') continue; const need = secondsFor(a, b), stop = out[i + 1] ? Math.max(b.t, out[i + 1].t - 0.6) : Math.max(b.t, end - 0.15);
    if (b.t - a.t < need) b.t = +Math.min(stop, a.t + need).toFixed(3);
    if (!isCurve(b.ease)) b.ease = 'kick'; b.dur = +Math.min(need, b.t - a.t).toFixed(3); if (i === 1 && a.t <= 0 && b.t - b.dur < 0.7) b.t = b.dur;   // the camera moves from the first picture on
  }
  return out;
}
/** the same for the kick rhythm: every move to a camera key gets its own length */
export function naturalWindows(keys: CamKey[], wins: KickWindow[], end: number, o: { flight?: (n: number) => { size: number; zoom: number }; /** keys that end a thing the camera follows */ fixed?: (k: CamKey) => boolean } = {}): KickWindow[] {
  return wins.map((w) => {
    if (w.key <= 0 || o.fixed?.(keys[w.key])) return w; const m = o.flight ? o.flight(w.key) : moveSize(keys[w.key - 1], keys[w.key]), need = zoomSeconds(m.size, m.zoom), next = wins.find((x) => x.key > w.key), room = (next ? next.from : end - 0.1) - w.from;
    if (o.flight && keys[w.key].onWord) { const i = wins.indexOf(w), free = i ? wins[i - 1].to : 0, a = +Math.max(free, Math.min(w.from, w.to - need)).toFixed(3); return { ...w, from: a, len: +Math.max(0.6, w.to - a).toFixed(3) }; }   // has to be there on its word
    const word = !!o.flight && keys[w.key].dur !== undefined, slow = +Math.max(0.6, Math.min(need, Math.max(room, w.to - w.from))).toFixed(3); let from = word ? w.from : Math.max(w.from, w.to - slow), len = slow;
    if (!word && w.key === 1 && keys[0].t <= 0 && (from < 2 || o.flight)) { len = +Math.max(slow, Math.min(slow * 1.35, w.to)).toFixed(3); from = 0; }   // the camera moves from the first picture on
    return { ...w, from, to: from + len, len };
  });
}

/** never quite still: 1.5 to 2.5 % size a second and half a degree, in slow waves that do not turn round together. Starts at zero, so joined scenes fit */
export function breathing(t: number, seed: number): { z: number; x: number; y: number; b: number; p: number } {
  const w = (T: number, k: number) => { const f = rnd(seed, k) * 0.6; return Math.sin((2 * Math.PI * t) / T + f) - Math.sin(f); }; return { z: 0.055 * w(13, 81), x: 0.007 * w(9, 82), y: 0.004 * (Math.cos((2 * Math.PI * t) / 10) - 1), b: 0.9 * (Math.cos((2 * Math.PI * t) / 11 + 0.4) - Math.cos(0.4)), p: 0 };
}
/** seconds between things that belong together */
export const gapOf = (seed: number, i: number) => 0.155 * (0.75 + 0.5 * rnd(seed, 300 + i));
/** closer than this is "at the same instant" */
export const TOGETHER = 0.09;
interface Timed { t?: number }
/** things of a map scene that come at the same instant are moved apart; what has its own place in time stays. Returns how many were moved */
export function stagger(spec: any, seed = spec?.seed ?? 0): number {
  if (spec?.scene !== 'map') return 0;
  const all: { x: Timed; t: number; n: number }[] = []; let n = 0;
  const add = (list: Timed[] | undefined, dflt: number) => (list ?? []).forEach((x) => { if (typeof (x.t ?? 0) === 'number') all.push({ x, t: x.t ?? dflt, n: n++ }); });
  add(spec.highlights, 0); add(spec.pins, 0.4); add((spec.elements ?? []).filter((e: any) => !['year', 'countdown', 'photos', 'drain', 'sun', 'flood', 'flows', 'block'].includes(e.type)), 0.4);
  all.sort((a, b) => a.t - b.t || a.n - b.n); let last = -1, moved = 0;
  all.forEach((a, i) => { let t = a.t; if (t - last < TOGETHER) { t = last + gapOf(seed, i); a.x.t = +t.toFixed(3); moved++; const u = (a.x as any).until; if (typeof u === 'number' && u < t + 0.4) (a.x as any).until = +(t + 0.4).toFixed(3); } last = t; });
  return moved;
}
/** entrances of coloured countries: never the same one more than twice in a row */
const WAYS = ['trace2', 'grow', 'wipe'] as const;
export function variedEntrances(spec: any, seed = spec?.seed ?? 0): void {
  if (spec?.scene !== 'map') return; let n = Math.floor(rnd(seed, 77) * 3);
  for (const h of spec.highlights ?? []) if (h.enter === undefined && h.look !== 'flag' && h.look !== 'lift') h.enter = h.look === 'outline' ? 'trace2' : WAYS[n++ % 3];
}
/** all rules for one scene spec with its final times */
export function naturalSpec(spec: any): any { if (spec?.natural) { stagger(spec); variedEntrances(spec); } return spec; }
