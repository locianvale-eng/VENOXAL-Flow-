/**
 * Map element "person": a real person out of ready pictures who stands at a place or walks from one to another. The feet stay where they
 * are on the ground because the step is driven by the way walked over the map, not by time, also while the camera moves.
 */
import { blob, wayOf, type ElementEnv, type MapElement } from './mapElements';
import { puff } from './alive';
import { drawPerson } from '../readyPeoplePictures';
import { camOf, FALL, landed, partsAt, sideOf, stepOf, turning, type PersonAct, type PersonSheet, type Who } from './readyPeople';
import type { Box } from './kit';
import type { LL, MapView } from './mapView';

const STEP = 1 / 30, /** metres of a grown-up: children stay smaller beside them */ ADULT = 1.821;
/** first: true = the person is there from the very first picture, without coming in */
const startOf = (e: MapElement): number => e.t ?? (e.first ? 0 : 0.4);
export interface Walk { /** camera height of the pictures */ cam: number; from: number; to: number; where: (t: number) => LL; acts: PersonAct[]; /** metres walked up to picture i of the way */ gone: number[]; /** side seen at picture i */ deg: number[]; /** how the person stands when not walking */ rest: (t: number) => number }
/** everything about a person on a map that does not change from picture to picture. px = pixels of a metre */
export function planWalk(sheet: PersonSheet, e: MapElement, P: LL[], view: (t: number) => MapView, end: number, px: number): Walk {
  const t0 = startOf(e), said = (e.acts ?? []) as PersonAct[], go = P.length > 1 ? wayOf(P) : null, first = said.length ? Math.min(...said.map((a) => a.t)) : Infinity, room = Math.max(0.8, Math.min(first - 0.15, end - 1) - t0), high = (v: MapView) => (v.kind === 'flat' ? 90 - (Math.asin(v.sinP) * 180) / Math.PI : 90);
  const cam = camOf(sheet, high(view(Math.min(end, t0 + Math.min(room, 1.5))))), seen = (v: MapView, a: LL, b: LL) => { const p = v.at(a), q = v.at(b); return p && q ? stepOf(q[0] - p[0], q[1] - p[1], cam, px) : { metres: 0, deg: NaN }; };
  let dur = 0, far = 0; if (go) { const v = view(t0 + room * 0.6); for (let i = 0; i < 40; i++) far += seen(v, go(i / 40), go((i + 1) / 40)).metres; dur = e.dur ?? Math.min(room, Math.max(1, far / (e.action === 'run' ? 3.6 : 1.5))); }
  const to = t0 + dur, where = (t: number): LL => (go ? go(Math.max(0, Math.min(1, (t - t0) / dur))) : P[0]), move = e.action === 'run' || (go && e.action !== 'walk' && far / dur > 2.6) ? 'run' : 'walk', gone = [0], deg: number[] = [];
  if (go) for (let i = 0, n = Math.ceil(dur / STEP); i < n; i++) { const a = t0 + i * STEP, s = seen(view(a), where(a), where(Math.min(to, a + STEP))); gone.push(gone[i] + s.metres); deg.push(Number.isFinite(s.deg) && s.metres > 1e-4 ? s.deg : deg[i - 1] ?? 0); }
  const acts = landed(go ? [{ t: t0, do: move }, ...(said.some((a) => a.t <= to + 0.05) ? [] : [{ t: to, do: 'idle' }]), ...said.map((a) => ({ ...a, t: Math.max(a.t, to) }))] : [...(first <= t0 ? [] : [{ t: t0, do: e.action ?? 'idle' }]), ...said.map((a) => ({ ...a, t: Math.max(a.t, t0) }))]);
  const rest = (t: number) => (e.heading === undefined ? (go && deg.length ? Math.max(-30, Math.min(30, ((((deg.at(-1)! % 360) + 540) % 360) - 180))) : 12) : 180 - (e.heading - (view(t).kind === 'flat' ? view(t).cam.bearing : 0)));
  return { cam, from: t0, to, where, acts, gone, deg, rest };
}
/** metres walked up to second t, and the side the person is seen from */
export function walkAt(w: Walk, t: number): { metres: number; deg: number } {
  const x = Math.max(0, Math.min(w.gone.length - 1, (t - w.from) / STEP)), i = Math.min(w.gone.length - 2, Math.floor(x + 1e-6)); if (i < 0) return { metres: 0, deg: w.rest(t) };
  const metres = w.gone[i] + (w.gone[i + 1] - w.gone[i]) * (x - i); if (t >= w.to) return { metres, deg: turning(w.deg.at(-1)!, w.rest(t), t - w.to) };
  let c = 0, s = 0; for (let k = Math.max(0, i - 4); k <= Math.min(w.deg.length - 1, i + 4); k++) { c += Math.cos((w.deg[k] * Math.PI) / 180); s += Math.sin((w.deg[k] * Math.PI) / 180); } return { metres, deg: (Math.atan2(s, c) * 180) / Math.PI };
}
const plans = new WeakMap<object, { key: string; w: Walk }>();
export function personElement(ctx: CanvasRenderingContext2D, e: MapElement, env: ElementEnv): { box: Box; x: number; y: number; a: number } | null {
  const who = e.who as Who | undefined, t0 = startOf(e), t = env.t, size = typeof e.size === 'number' ? e.size : 1; if (!who || t < t0 || (e.until !== undefined && t > e.until + 0.35)) return null;
  const px = (300 * env.u * size) / ADULT, view = env.viewAt ?? (() => env.v), key = `${env.v.W}x${env.v.H}`; let p = plans.get(e);
  if (p?.key !== key) { const many = (x: unknown): (string | LL)[] => (x === undefined ? [] : Array.isArray(x) && typeof x[0] !== 'number' ? x : [x as LL]); plans.set(e, (p = { key, w: planWalk(who.sheet, e, (e.at ? [e.at] : [e.from, ...many(e.via), e.to]).map((q) => env.point(q)), view, env.dur, px) })); }
  const { w } = p, at = w.where(t), q = env.v.at(at); if (!q || q[0] < -env.v.W * 0.3 || q[0] > env.v.W * 1.3) return null; const x = q[0], y = q[1] - env.lift(at), a = (e.first ? 1 : Math.min(1, (t - t0) / 0.25)) * (e.until !== undefined ? 1 - Math.max(0, Math.min(1, (t - e.until) / 0.35)) : 1);
  const now = w.acts.filter((b) => b.t <= t + 1e-6).at(-1), fell = now?.do === 'fall' ? t - now.t : 9, high = who.sheet.tall - ADULT + 1.8, lift = fell < FALL ? (y + px * 2) * (1 - (fell / FALL) ** 2) : 0, down = w.acts.find((b) => b.do === 'fall'), pose = (s: number) => { const k = walkAt(w, s); return { parts: partsAt(who.sheet, w.acts, s, (b, c) => walkAt(w, c).metres - walkAt(w, b).metres), side: sideOf(who.sheet, k.deg), cam: w.cam }; }, n = pose(t);
  ctx.save(); ctx.globalAlpha = down && now?.do === 'fall' ? 1 : a; if (lift) { const k = Math.min(1, fell / FALL); blob(ctx, x, y, px * 0.42, px * 0.42 * Math.sin((w.cam * Math.PI) / 180), 0.5 * k * k); }
  const box = drawPerson(ctx, who, n.parts, { x, y, px, side: n.side, cam: w.cam, lift, shadow: e.shadow === false ? 0 : typeof e.shadow === 'number' ? e.shadow : 1 }, pose(t + STEP)); ctx.restore();
  if (down && t > down.t + FALL) puff(ctx, x, y, px * 0.9, t - down.t - FALL, false, 3);
  return box ? { box: { x: x - px * 0.45, y: y - lift - px * high, w: px * 0.9, h: px * high }, x, y, a } : { box: { x: x - px * 0.45, y: y - px * high, w: px * 0.9, h: px * high }, x, y, a };
}
