/**
 * One continuous flight through map scenes that follow each other. The next scene starts where the camera of the one before
 * stopped, and for a moment both are drawn with the same camera, so only colours, borders and names melt into each other.
 * Works for the ready-made maps (`map`) and the satellite engine (`geo`), in any order.
 */
import type { Cam } from './mapCamera';
import { speedAt, type Speed } from './living';
import { groundAt, mapView, type ViewKind } from './scenes/mapView';

/** a camera and the screen point it looks at */
export interface Pose { cam: Cam; /** a dive far away: a globe is drawn; this is the zoom of the flat map it stands for */ flatZoom?: number; kind: ViewKind; ox: number; oy: number; /** 0..1: how far the title of the scene before has gone, so two titles never lie on each other */ gone?: number; /** the camera a moment before and after: motion blur (smear.ts) */ near?: [Cam, Cam] }
export interface After { /** the scene before this one */ spec: any; /** its length in seconds */ dur: number }
interface Flyer {
  prepare(spec: any, W: number, H: number, dur: number): Promise<void>;
  /** camera of the scene at time t (after prepare) */ pose(spec: any, W: number, H: number, t: number): Pose | null;
  draw(ctx: CanvasRenderingContext2D, W: number, H: number, spec: any, t: number, pose: Pose): void;
}
const flyers: { map?: Flyer; geo?: Flyer } = {};
export const addFlyer = (kind: 'map' | 'geo', f: Flyer) => { flyers[kind] = f; };
const flyerOf = (spec: any) => (spec?.scene === 'map' ? flyers.map : spec?.basemap?.source ? flyers.geo : undefined);
/** seconds in which the old scene melts into the new one */
export const MELT = 0.6;

/** the same picture described by a camera that looks at another screen point */
export function recentre(p: Pose, W: number, H: number, ox: number, oy: number): Cam {
  if (Math.hypot(p.ox - ox, p.oy - oy) < 0.5 || p.kind === 'world') return p.cam;
  const v = mapView(p.kind, p.cam, W, H, { x: p.ox, y: p.oy, w: 0, h: 0 }), [lon, lat] = groundAt(v, ox, oy);
  return { ...p.cam, lon, lat, zoom: p.cam.zoom + (p.kind === 'flat' ? Math.log2(Math.max(0.2, 1 + ((oy - p.oy) / v.f) * v.tanP)) : 0) };
}
/** loads the scene before and says where its camera stopped, seen from the screen point (ox, oy) */
export async function startOf(after: After | undefined, W: number, H: number, ox: number, oy: number): Promise<{ cam: Cam; kind: ViewKind; /** how fast it still moved (living.ts) */ v?: Speed } | null> {
  const f = after && flyerOf(after.spec); if (!after || !f) return null;
  await f.prepare(after.spec, W, H, after.dur); const p = f.pose(after.spec, W, H, after.dur);
  return p && p.kind !== 'world' ? { cam: recentre(p, W, H, ox, oy), kind: p.kind, v: speedAt((t) => f.pose(after.spec, W, H, t)!.cam, after.dur) } : null;
}
/** draws the scene before with the camera of now; false = nothing to melt from */
export function drawBefore(ctx: CanvasRenderingContext2D, W: number, H: number, after: After | undefined, t: number, now: Pose): boolean {
  const f = after && flyerOf(after.spec); if (!after || !f) return false;
  f.draw(ctx, W, H, after.spec, after.dur + t, { ...now, gone: Math.min(1, t / 0.2) }); return true;
}
